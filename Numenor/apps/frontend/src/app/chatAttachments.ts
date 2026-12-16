// Files attached in the editor's AI chat & agent panel, turned in the browser into something every model can read
// (backend: routes/agent.js readAttachments):
//   pictures → a JPEG/PNG data URL, at most 1600 px on the long side
//   videos   → 6 still frames spread over the video, as pictures (models don't take video directly)
//   PDFs     → their text (first 40 pages)
//   tables, LaTeX, BibTeX, code, Markdown, JSON, … → their text
// Pictures need a model that can see (most remote models and the command-line tools; the local models can't).

export type ChatAttachment = {
  id: string;
  /** What the user attached (shown as a chip). */
  name: string;
  kind: 'image' | 'video' | 'pdf' | 'table' | 'text';
  /** What goes to the model: one entry per picture / text. */
  parts: { name: string; kind: 'image' | 'text'; data: string }[];
  /** Small preview for the chip (pictures and videos). */
  thumb?: string;
};

export const ATTACH_ACCEPT = 'image/*,video/*,.pdf,.csv,.tsv,.tex,.bib,.txt,.md,.json,.xml,.yaml,.yml,.py,.r,.m,.js,.ts,.sty,.cls,.log,.dat';

const TEXT_TYPES = /\.(csv|tsv|tex|bib|txt|md|json|xml|ya?ml|py|r|m|js|ts|sty|cls|log|dat|bbl)$/i;
const TABLE_TYPES = /\.(csv|tsv|dat)$/i;
const SHEET_TYPES = /\.(xlsx|xls|numbers|ods)$/i;
const MAX_TEXT = 120_000;
const MAX_FILE = 200 * 1024 * 1024;

export class AttachmentError extends Error {}

let counter = 0;
const nextId = () => `att-${Date.now().toString(36)}-${counter++}`;

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new AttachmentError('This picture can’t be opened.'));
    image.src = url;
  });
}

/** Draws `source` scaled to at most `max` px on its long side; JPEG unless it needs transparency. */
function toDataURL(source: CanvasImageSource, width: number, height: number, max: number, png = false) {
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new AttachmentError('The picture can’t be prepared in this browser.');
  if (!png) { context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); }
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.86);
}

async function readImage(file: File): Promise<ChatAttachment> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const png = /png|gif|webp/i.test(file.type) && file.size < 1.5 * 1024 * 1024;
    const data = toDataURL(image, image.naturalWidth, image.naturalHeight, 1600, png);
    return { id: nextId(), name: file.name, kind: 'image', parts: [{ name: file.name, kind: 'image', data }], thumb: toDataURL(image, image.naturalWidth, image.naturalHeight, 96) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function seek(video: HTMLVideoElement, time: number) {
  return new Promise<void>((resolve, reject) => {
    const done = () => { video.removeEventListener('seeked', done); video.removeEventListener('error', fail); resolve(); };
    const fail = () => { video.removeEventListener('seeked', done); video.removeEventListener('error', fail); reject(new AttachmentError('This video can’t be read.')); };
    video.addEventListener('seeked', done);
    video.addEventListener('error', fail);
    video.currentTime = time;
  });
}

async function readVideo(file: File): Promise<ChatAttachment> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new AttachmentError('This video format can’t be played here — try an MP4 or MOV file.'));
      video.src = url;
    });
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const count = duration > 2 ? 6 : 1;
    const parts: ChatAttachment['parts'] = [];
    let thumb = '';
    for (let index = 0; index < count; index++) {
      const time = count === 1 ? 0 : (duration * (index + 0.5)) / count;
      if (count > 1) await seek(video, time);
      const frame = toDataURL(video, video.videoWidth, video.videoHeight, 1024);
      if (!thumb) thumb = toDataURL(video, video.videoWidth, video.videoHeight, 96);
      parts.push({ name: `${file.name} — frame at ${time.toFixed(1)} s of ${duration.toFixed(1)} s`, kind: 'image', data: frame });
    }
    return { id: nextId(), name: file.name, kind: 'video', parts, thumb };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function readPdf(file: File): Promise<ChatAttachment> {
  const { getDocument } = await import('pdfjs-dist');
  const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const pages: string[] = [];
    let length = 0;
    const last = Math.min(pdf.numPages, 40);
    for (let number = 1; number <= last && length < MAX_TEXT; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const text = content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '')).join('').replace(/[ \t]+\n/g, '\n').trim();
      pages.push(`[Page ${number}]\n${text}`);
      length += text.length;
    }
    const body = pages.join('\n\n').slice(0, MAX_TEXT);
    if (!body.replace(/\[Page \d+\]/g, '').trim()) throw new AttachmentError('This PDF has no text to read (it may be scanned) — attach its pages as pictures instead.');
    const note = pdf.numPages > last ? `\n\n[Only the first ${last} of ${pdf.numPages} pages are included.]` : '';
    return { id: nextId(), name: file.name, kind: 'pdf', parts: [{ name: file.name, kind: 'text', data: body + note }] };
  } finally {
    void pdf.destroy();
  }
}

async function readText(file: File): Promise<ChatAttachment> {
  const text = await file.text();
  if (text.includes('\u0000')) throw new AttachmentError('This file isn’t text.');
  const data = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n\n[Cut short: the file is ${text.length} characters long.]` : text;
  return { id: nextId(), name: file.name, kind: TABLE_TYPES.test(file.name) ? 'table' : 'text', parts: [{ name: file.name, kind: 'text', data }] };
}

/** Reads one file for the chat; throws AttachmentError with a message for the user when it can't. */
export async function readAttachment(file: File): Promise<ChatAttachment> {
  if (file.size > MAX_FILE) throw new AttachmentError(`${file.name} is too large (more than 200 MB).`);
  if (file.type.startsWith('image/') && !/svg/.test(file.type)) return readImage(file);
  if (file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name)) return readVideo(file);
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return readPdf(file);
  if (SHEET_TYPES.test(file.name)) throw new AttachmentError(`${file.name}: save the spreadsheet as CSV first, then attach the CSV.`);
  if (file.type.startsWith('text/') || TEXT_TYPES.test(file.name) || /svg/.test(file.type) || file.size < 512 * 1024) {
    if (file.size > 20 * 1024 * 1024) throw new AttachmentError(`${file.name} is too large to read as text.`);
    return readText(file);
  }
  throw new AttachmentError(`${file.name}: this kind of file can’t be read by the AI.`);
}

export function attachmentParts(list: ChatAttachment[]) {
  return list.flatMap((item) => item.parts);
}

/** One line for the conversation history ("📎 a.png, data.csv"). */
export function attachmentSummary(list: ChatAttachment[]) {
  return list.length ? `📎 ${list.map((item) => item.name).join(', ')}` : '';
}
