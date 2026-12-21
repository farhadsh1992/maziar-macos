// Maziar: clean BibTeX in AI answers. Models often return an entry on one line, or with uneven spacing; this
// rewrites every entry it can parse as
//
//   @article{key,
//   <tab>author = {…},
//   <tab>title = {…},
//   }
//
// and puts entries that are loose in the text inside a ```bibtex block, so the chat shows them as written.
// An entry it can't parse (unbalanced braces) is left exactly as it was.

const SKIP_TYPES = new Set(['comment', 'preamble']);

/** Reads one entry starting at text[start] === '@'. Returns { end, formatted } or null. */
function parseEntry(text, start) {
  const head = /^@([A-Za-z]+)\s*([{(])/.exec(text.slice(start, start + 40));
  if (!head) return null;
  const type = head[1];
  if (SKIP_TYPES.has(type.toLowerCase())) return null;
  const open = head[2];
  const close = open === '{' ? '}' : ')';
  let i = start + head[0].length;
  // Body up to the matching close, splitting at top-level commas.
  const parts = [];
  let depth = 0;
  let quoted = false;
  let piece = '';
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) { piece += ch + text[i + 1]; i++; continue; }
    if (ch === '"' && depth === 0) quoted = !quoted;
    if (!quoted) {
      if (ch === '{') depth++;
      else if (ch === '}' && depth > 0) depth--;
      else if (ch === close && depth === 0) break;
      if (ch === ',' && depth === 0) { parts.push(piece); piece = ''; continue; }
    }
    piece += ch;
  }
  if (i >= text.length || quoted || depth !== 0) return null;
  parts.push(piece);
  const key = parts.shift().trim();
  if (!key || /[\s=]/.test(key)) return null;
  const fields = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    const eq = part.indexOf('=');
    if (eq < 1) return null;
    const name = part.slice(0, eq).trim();
    if (!/^[A-Za-z][\w:.+-]*$/.test(name)) return null;
    const value = part.slice(eq + 1).trim().replace(/\s*\n\s*/g, ' ');
    if (!value) return null;
    fields.push(`\t${name.toLowerCase()} = ${value},`);
  }
  if (!fields.length) return null;
  return { end: i + 1, formatted: [`@${type.toLowerCase()}{${key},`, ...fields, '}'].join('\n') };
}

/** Formats the entries in a piece of text; `wrap` puts each run of entries in a ```bibtex block. */
function formatRun(text, wrap) {
  let out = '';
  let pos = 0;
  let pending = []; // consecutive entries, joined into one block
  const flush = () => {
    if (!pending.length) return;
    const block = pending.join('\n\n');
    out += wrap ? `\n\`\`\`bibtex\n${block}\n\`\`\`\n` : block;
    pending = [];
  };
  const at = /@[A-Za-z]+\s*[{(]/g;
  let match;
  while ((match = at.exec(text))) {
    const entry = parseEntry(text, match.index);
    if (!entry) continue;
    const between = text.slice(pos, match.index);
    if (pending.length && !between.trim()) {
      // Only blank space since the last entry: keep them in the same block.
    } else {
      flush();
      out += wrap ? between.replace(/\n*$/, '') : between;
    }
    if (!pending.length && wrap && between.trim()) out += '\n';
    pending.push(entry.formatted);
    pos = entry.end;
    at.lastIndex = entry.end;
  }
  flush();
  if (!pos) return text; // nothing parsed: leave the text exactly as it was
  return out + (wrap ? text.slice(pos).replace(/^\n*/, '\n') : text.slice(pos));
}

export function formatBibtexInText(text) {
  if (typeof text !== 'string' || !/@[A-Za-z]+\s*[{(]/.test(text)) return text;
  // Split on code fences: inside one, only reformat (and only bibtex/latex/plain blocks); outside, also wrap.
  const fence = /^([ \t]*)(```+|~~~+)([^\n]*)\n([\s\S]*?)\n\1\2[ \t]*$/gm;
  let out = '';
  let pos = 0;
  let match;
  while ((match = fence.exec(text))) {
    out += formatRun(text.slice(pos, match.index), true);
    const lang = match[3].trim().toLowerCase();
    const body = ['', 'bib', 'bibtex', 'biblatex', 'latex', 'tex', 'text'].includes(lang) ? formatRun(match[4], false) : match[4];
    out += `${match[1]}${match[2]}${match[3]}\n${body}\n${match[1]}${match[2]}`;
    pos = match.index + match[0].length;
  }
  out += formatRun(text.slice(pos), true);
  return out;
}

export const BIBTEX_STYLE_RULE = 'When you give BibTeX, put each entry in a ```bibtex code block, one field per line, '
  + 'each field indented with a tab, like:\n```bibtex\n@article{key,\n\tauthor = {…},\n\ttitle = {…},\n\tyear = {…},\n}\n```';
