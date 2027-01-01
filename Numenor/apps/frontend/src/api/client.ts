export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  archived: boolean;
  trashed: boolean;
  trashedAt: string | null;
  /** The project folder it lives in (absolute path). */
  folder?: string;
}

export interface FileWritingStatus {
  status: 'todo' | 'in-progress' | 'done';
  note: string;
  date: string;
}

export interface FileItem {
  path: string;
  type: 'file' | 'dir';
  writingStatus?: FileWritingStatus;
}

export interface FileOrderMap {
  [folder: string]: string[];
}

export interface TemplateMeta {
  id: string;
  label: string;
  mainFile: string;
  category: string;
  description: string;
  descriptionEn: string;
  tags: string[];
  author: string;
  featured: boolean;
}

export interface TemplateCategory {
  id: string;
  label: string;
  labelEn: string;
}

export interface ArxivPaper {
  title: string;
  abstract: string;
  authors: string[];
  url: string;
  arxivId: string;
}

const API_BASE = '';
const LANG_KEY = 'numenor-lang';
const COLLAB_TOKEN_KEY = 'numenor-collab-token';
const COLLAB_SERVER_KEY = 'numenor-collab-server';

function getLangHeader() {
  if (typeof window === 'undefined') return 'zh-CN';
  const stored = window.localStorage.getItem(LANG_KEY);
  return stored === 'pt-PT' || stored === 'en-US' ? stored : 'zh-CN';
}

export function setCollabToken(token: string) {
  if (typeof window === 'undefined') return;
  if (!token) return;
  window.sessionStorage.setItem(COLLAB_TOKEN_KEY, token);
}

export function clearCollabToken() {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(COLLAB_TOKEN_KEY);
}

// The invite link's own token (not the pass), so a guest can copy their link for their own Numenor.
const COLLAB_INVITE_KEY = 'numenor-collab-invite';
export function setCollabInviteToken(token: string) {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(COLLAB_INVITE_KEY, token);
}
export function getCollabInviteToken() {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(COLLAB_INVITE_KEY) || '';
}

export function getCollabToken() {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(COLLAB_TOKEN_KEY) || '';
}

export function setCollabServer(server: string) {
  if (typeof window === 'undefined') return;
  if (!server) return;
  window.localStorage.setItem(COLLAB_SERVER_KEY, server);
}

export function getCollabServer() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(COLLAB_SERVER_KEY) || '';
}

function getAuthHeader(): Record<string, string> {
  const token = getCollabToken();
  if (!token) return {};
  return { Authorization: `Bearer ${token}` };
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const lang = getLangHeader();
  const mergedHeaders: Record<string, string> = {
    'x-lang': lang,
    ...getAuthHeader(),
    ...(options?.headers as Record<string, string> || {})
  };
  if (options?.body) {
    mergedHeaders['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: mergedHeaders
  });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return res.json() as Promise<T>;
}

export function listProjects() {
  return request<{ projects: ProjectMeta[] }>('/api/projects');
}

export function createProject(payload: { name: string; template?: string; folder?: string; source?: string }) {
  return request<ProjectMeta>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function renameProject(id: string, name: string) {
  return request<{ ok: boolean; project?: ProjectMeta; error?: string }>(`/api/projects/${id}/rename-project`, {
    method: 'POST',
    body: JSON.stringify({ name })
  });
}

export function copyProject(id: string, name?: string) {
  return request<{ ok: boolean; project?: ProjectMeta; error?: string }>(`/api/projects/${id}/copy`, {
    method: 'POST',
    body: JSON.stringify({ name })
  });
}

export function deleteProject(id: string) {
  return request<{ ok: boolean; error?: string }>(`/api/projects/${id}`, {
    method: 'DELETE'
  });
}

export function permanentDeleteProject(id: string, password?: string) {
  return safetyRequest<{ ok: true }>(`/api/projects/${id}/permanent`, { method: 'DELETE' }, password);
}

export function updateProjectTags(id: string, tags: string[]) {
  return request<{ ok: boolean; project?: ProjectMeta }>(`/api/projects/${id}/tags`, {
    method: 'PATCH',
    body: JSON.stringify({ tags })
  });
}

export function archiveProject(id: string, archived: boolean) {
  return request<{ ok: boolean; project?: ProjectMeta }>(`/api/projects/${id}/archive`, {
    method: 'PATCH',
    body: JSON.stringify({ archived })
  });
}

export function trashProject(id: string, trashed: boolean) {
  return request<{ ok: boolean; project?: ProjectMeta }>(`/api/projects/${id}/trash`, {
    method: 'PATCH',
    body: JSON.stringify({ trashed })
  });
}

export function setFileWritingStatus(id: string, path: string, tag: FileWritingStatus | null) {
  return request<{ ok: true; tag: FileWritingStatus | null }>(`/api/projects/${id}/writing-status`, {
    method: 'PUT', body: JSON.stringify({ path, tag })
  });
}

export type SourceComment = { id: string; file: string; from: number; line: number; quote: string; note: string };
export type CommentAnchor = Omit<SourceComment, 'id' | 'note'>;

export function addSourceComment(id: string, anchor: CommentAnchor, note: string) {
  return request<{ ok: true; comment: SourceComment }>(`/api/projects/${id}/comments`, {
    method: 'POST', body: JSON.stringify({ ...anchor, note })
  });
}

export function getProjectTree(id: string) {
  return request<{ items: FileItem[]; sourceComments?: SourceComment[]; fileOrder?: FileOrderMap; mainFile?: string; mainFiles?: string[]; tags?: ProjectTags; locks?: string[] }>(`/api/projects/${id}/tree`);
}

/** Settings → Tags: the project's tag list, and the tags on sections (by file and heading title) and TXT files. */
export type TagColor = 'gold' | 'red' | 'orange' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'gray';
export type TagDef = { id: string; name: string; color: TagColor; description: string };
export type ProjectTags = {
  library: TagDef[];
  sectionTags: Record<string, Record<string, string[]>>;
  fileTags: Record<string, string[]>;
};

export function saveProjectTags(id: string, body: { library: TagDef[] } | { file: string; heading?: string; tags: string[] }) {
  return request<{ ok: true; tags: ProjectTags }>(`/api/projects/${id}/tags`, { method: 'PUT', body: JSON.stringify(body) });
}

/** Saves which file the project compiles (kept in project.json, so it's the same for everyone). */
export function setProjectMainFile(id: string, filePath: string) {
  return request<{ ok: boolean; mainFile: string }>(`/api/projects/${id}/main-file`, { method: 'PUT', body: JSON.stringify({ path: filePath }) });
}

export function getFile(id: string, filePath: string, agent = false) {
  const qs = new URLSearchParams({ path: filePath, ...(agent ? { agent: '1' } : {}) }).toString();
  return request<{ content: string }>(`/api/projects/${id}/file?${qs}`);
}

export function writeFile(id: string, filePath: string, content: string, options?: { createOnly?: boolean; expected?: string; keepReplaced?: boolean }) {
  return request<{ ok: boolean }>(`/api/projects/${id}/file`, {
    method: 'PUT',
    body: JSON.stringify({ path: filePath, content, ...options })
  });
}

export function getAllFiles(id: string) {
  return request<{ files: { path: string; content: string; encoding?: 'utf8' | 'base64' }[] }>(
    `/api/projects/${id}/files`
  );
}

export function createFolder(id: string, folderPath: string, agent = false) {
  return request<{ ok: boolean }>(`/api/projects/${id}/folder`, {
    method: 'POST',
    body: JSON.stringify({ path: folderPath, agent })
  });
}

/** A refusal from the lock and Trash routes; `code`: 'locked' | 'no-password' | 'wrong-password' | 'locked-by-owner'. */
export class SafetyError extends Error {
  constructor(message: string, readonly code = '', readonly lock = '') { super(message); }
}

async function safetyRequest<T>(url: string, options: RequestInit = {}, password?: string): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      'x-lang': getLangHeader(),
      ...getAuthHeader(),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(password ? { 'x-numenor-lock-password': encodeURIComponent(password) } : {})
    }
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.ok === false) {
    throw new SafetyError(body?.error || body?.message || `HTTP ${res.status}`, body?.code, body?.lock);
  }
  return body as T;
}

export function renamePath(id: string, from: string, to: string, password?: string) {
  return safetyRequest<{ ok: true }>(`/api/projects/${id}/rename`, { method: 'POST', body: JSON.stringify({ from, to }) }, password);
}

/** Something deleted from the project; `expiresAt`: emptied from the Trash, can be brought back until then. */
export type TrashItem = {
  id: string; path: string; type: 'file' | 'dir'; time: string; author: string; files: number; bytes: number;
  locked: boolean; replaced?: boolean; expiresAt?: string;
};

export async function getProjectTrash(id: string) {
  return (await safetyRequest<{ items: TrashItem[] }>(`/api/projects/${id}/deleted`)).items;
}

export function restoreTrashItem(id: string, item: string) {
  return safetyRequest<{ path: string; renamed: { from: string; to: string }[] }>(`/api/projects/${id}/deleted/${item}/restore`, { method: 'POST' });
}

export function emptyProjectTrash(id: string, items: string[], password?: string) {
  return safetyRequest<{ emptied: number }>(`/api/projects/${id}/deleted/empty`, { method: 'POST', body: JSON.stringify({ items }) }, password);
}

export function deleteTrashItemNow(id: string, item: string, password?: string) {
  return safetyRequest<{ ok: true }>(`/api/projects/${id}/deleted/${item}`, { method: 'DELETE' }, password);
}

export function setPathLock(id: string, path: string, locked: boolean, password?: string) {
  return safetyRequest<{ locks: string[] }>(`/api/projects/${id}/lock`, { method: 'POST', body: JSON.stringify({ path, locked }) }, password);
}

export async function getLockPasswordSet() {
  return (await safetyRequest<{ set: boolean }>('/api/lock-password')).set;
}

export function setLockPassword(password: string, current?: string) {
  return safetyRequest<{ set: true }>('/api/lock-password', { method: 'PUT', body: JSON.stringify({ password, current }) });
}

/** A file the last compile couldn't find, and what the project's history says happened to it. */
/** Why a compile made no PDF (backend services/compileFailure.js). */
export type CompileFailureInfo = {
  title: string;
  explain: string;
  fix: string;
  file?: string;
  line?: number;
  excerpt: { line: number; text: string }[];
  message: string;
  otherErrors: number;
};

export type MissingFile = {
  file: string;
  movedTo?: string;
  deleted?: boolean;
  foundAt?: string;
  by?: string;
  at?: string;
  folderMove?: { from: string; to: string };
};

/** Moves a file or folder to the project's Trash. */
export function deleteFile(id: string, filePath: string, password?: string) {
  return safetyRequest<{ ok: true; deleted: string }>(`/api/projects/${id}/file?${new URLSearchParams({ path: filePath })}`, { method: 'DELETE' }, password);
}

export function updateFileOrder(id: string, folder: string, order: string[]) {
  return request<{ ok: boolean }>(`/api/projects/${id}/file-order`, {
    method: 'POST',
    body: JSON.stringify({ folder, order })
  });
}

export async function uploadFiles(projectId: string, files: File[], basePath?: string, createOnly = false) {
  const form = new FormData();
  files.forEach((file) => {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const finalPath = basePath ? `${basePath}/${rel}` : rel;
    // Maziar: the server reads the destination from this field — a multipart filename loses its folders.
    form.append('relpath', finalPath);
    form.append('files', file, finalPath);
  });
  const res = await fetch(`/api/projects/${projectId}/upload${createOnly ? '?createOnly=1' : ''}`, {
    method: 'POST',
    body: form,
    headers: {
      'x-lang': getLangHeader(),
      ...getAuthHeader()
    }
  });
  const text = await res.text();
  let body: { ok?: boolean; files?: string[]; error?: string; message?: string } = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { error: text };
  }
  if (!res.ok || body.ok === false) {
    throw new Error(body.error || body.message || `Upload failed (HTTP ${res.status})`);
  }
  return body as { ok: boolean; files?: string[] };
}

// Maziar: SyncTeX navigation and spelling/grammar checking.

async function maziarRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      'x-lang': getLangHeader(),
      ...getAuthHeader(),
      ...(options?.body ? { 'Content-Type': 'application/json' } : {})
    }
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok || !body || body.ok === false) {
    throw new Error(body?.error || `HTTP ${res.status}`);
  }
  return body as T;
}

export type CompilerDistribution = 'mactex' | 'tectonic';

export type CompilerSetupStatus = {
  platform: string;
  managedByMaziar: boolean;
  homebrew: boolean;
  engines: Record<'pdflatex' | 'xelatex' | 'lualatex' | 'latexmk' | 'tectonic', boolean>;
  job: { distribution: CompilerDistribution | null; running: boolean; error: string | null };
};

export function getCompilerSetup() {
  return maziarRequest<CompilerSetupStatus>('/api/compiler-setup');
}

export function installCompiler(distribution: CompilerDistribution) {
  return maziarRequest<CompilerSetupStatus>('/api/compiler-setup', {
    method: 'POST', body: JSON.stringify({ distribution })
  });
}

export type SynctexBox = { page: number; h: number; v: number; width: number; height: number };

export function synctexForward(projectId: string, file: string, line: number, column = 0) {
  const q = new URLSearchParams({ file, line: String(line), column: String(column) });
  return maziarRequest<{ ok: true; boxes: SynctexBox[] }>(`/api/projects/${projectId}/synctex/forward?${q}`);
}

export function synctexReverse(projectId: string, page: number, x: number, y: number) {
  const q = new URLSearchParams({ page: String(page), x: x.toFixed(2), y: y.toFixed(2) });
  return maziarRequest<{ ok: true; file: string; line: number; column: number }>(`/api/projects/${projectId}/synctex/reverse?${q}`);
}

export type SpellIssue = {
  from: number;
  to: number;
  kind: 'spelling' | 'grammar';
  message: string;
  word: string;
  suggestions: string[];
};

export function spellStatus() {
  return maziarRequest<{ ok: true; available: boolean }>('/api/spell/status');
}

export function spellLanguages() {
  return maziarRequest<{ ok: true; languages: string[] }>('/api/spell/languages');
}

export function spellCheck(text: string, language: string, grammar = true) {
  return maziarRequest<{ ok: true; issues: SpellIssue[] }>('/api/spell/check', {
    method: 'POST',
    body: JSON.stringify({ text, language, grammar })
  });
}

/** Spelling vocabulary — words marked as correct, kept on the computer running Numenor. */
export function getSpellVocabulary() {
  return maziarRequest<{ ok: true; words: string[] }>('/api/spell/vocabulary');
}

export function addSpellWord(word: string) {
  return maziarRequest<{ ok: true; words: string[] }>('/api/spell/vocabulary', { method: 'POST', body: JSON.stringify({ word }) });
}

export function removeSpellWord(word: string) {
  return maziarRequest<{ ok: true; words: string[] }>(`/api/spell/vocabulary?word=${encodeURIComponent(word)}`, { method: 'DELETE' });
}

export function spellLearn(word: string) {
  return maziarRequest<{ ok: true }>('/api/spell/learn', { method: 'POST', body: JSON.stringify({ word }) });
}

export function getCollaboration(projectId: string) {
  return maziarRequest<{ ok: true; enabled: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/collaboration`);
}

export function setCollaboration(projectId: string, enabled: boolean) {
  return maziarRequest<{ ok: true; enabled: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/collaboration`, {
    method: 'PUT',
    body: JSON.stringify({ enabled })
  });
}

export function resolveCollabToken(token: string) {
  const qs = new URLSearchParams({ token }).toString();
  return request<{ ok: boolean; needsCode?: boolean; projectId: string; projectName: string; role: string; name?: string; owner?: string }>(`/api/collab/resolve?${qs}`);
}

/** Invite link token + access code → a pass for the editor. */
export function unlockCollab(token: string, code: string) {
  return request<{ ok: boolean; session: string; hours: number; projectId: string; projectName: string; role: string }>('/api/collab/unlock', {
    method: 'POST',
    body: JSON.stringify({ token, code })
  });
}

export function flushCollabFile(id: string, filePath: string) {
  return request<{ ok: boolean }>(`/api/projects/${id}/collab/flush`, {
    method: 'POST',
    body: JSON.stringify({ path: filePath })
  });
}

export function getCollabStatus(id: string, filePath: string) {
  const qs = new URLSearchParams({ path: filePath }).toString();
  return request<{ ok: boolean; diagnostics: { conns: number; lastError: string | null } | null }>(
    `/api/projects/${id}/collab/status?${qs}`
  );
}

export type ProjectAgentStep =
  | { tool: 'list_files' | 'compile_project' }
  | { tool: 'read_file'; path: string; offset?: number }
  | { tool: 'create_folder'; path: string }
  | { tool: 'create_project'; name?: string; template?: string }
  | { tool: 'create_file'; path: string; content: string }
  | { tool: 'edit_file'; path: string; find: string; replace: string }
  | { tool: 'import_figure'; folder?: string }
  | { tool: 'finish'; reply: string };

export function projectAgentStep(payload: {
  prompt: string;
  activePath: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  results: { tool: string; result: string }[];
}, signal: AbortSignal) {
  return request<{ step: ProjectAgentStep }>('/api/agent/project-step', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal
  });
}

export function runAgent(payload: {
  task: string;
  prompt: string;
  selection: string;
  content: string;
  mode: 'direct' | 'tools';
  projectId?: string;
  activePath?: string;
  compileLog?: string;
  interaction?: 'chat' | 'agent';
  history?: { role: 'user' | 'assistant'; content: string }[];
  /** Files from the chat / agent panel, already readable by a model (app/chatAttachments.ts). */
  attachments?: { name: string; kind: 'image' | 'text'; data: string }[];
}) {
  return request<{ ok: boolean; reply: string; suggestion: string; patches?: { path: string; diff: string; content: string }[] }>(`/api/agent/run`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function compileProject(payload: {
  projectId: string;
  mainFile: string;
  engine: 'pdflatex' | 'xelatex' | 'lualatex' | 'latexmk' | 'tectonic';
}) {
  return request<{ ok: boolean; pdf?: string; log?: string; status?: number; engine?: string; error?: string; timedOut?: boolean; replaced?: boolean; missing?: MissingFile[]; failure?: CompileFailureInfo }>(
    `/api/compile`,
    {
      method: 'POST',
      body: JSON.stringify(payload)
    }
  );
}

export function listTemplates() {
  return request<{ templates: TemplateMeta[]; categories?: TemplateCategory[] }>('/api/templates');
}

export async function uploadTemplate(templateId: string, templateLabel: string, file: File) {
  const form = new FormData();
  form.append('templateId', templateId);
  form.append('templateLabel', templateLabel);
  form.append('file', file);
  const lang = getLangHeader();
  const res = await fetch(`${API_BASE}/api/templates/upload`, {
    method: 'POST',
    headers: { 'x-lang': lang, ...getAuthHeader() },
    body: form,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<{ ok: boolean; templateId?: string; error?: string }>;
}

export function arxivSearch(payload: { query: string; maxResults?: number }) {
  return request<{ ok: boolean; papers?: ArxivPaper[]; error?: string }>(
    '/api/arxiv/search',
    {
      method: 'POST',
      body: JSON.stringify(payload)
    }
  );
}

export function arxivBibtex(payload: { arxivId: string }) {
  return request<{ ok: boolean; bibtex?: string; entry?: ArxivPaper; error?: string }>(
    '/api/arxiv/bibtex',
    {
      method: 'POST',
      body: JSON.stringify(payload)
    }
  );
}

export function plotFromTable(payload: {
  projectId: string;
  tableLatex: string;
  chartType: string;
  title?: string;
  prompt?: string;
  filename?: string;
  retries?: number;
}) {
  return request<{ ok: boolean; assetPath?: string; error?: string }>(
    '/api/plot/from-table',
    {
      method: 'POST',
      body: JSON.stringify(payload)
    }
  );
}

export function callLLM(payload: {
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  model?: string;
}) {
  return request<{ ok: boolean; content?: string; error?: string }>('/api/llm', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function importZip(payload: { file: File; projectName?: string; folder?: string }) {
  const form = new FormData();
  form.append('zip', payload.file);
  if (payload.projectName) {
    form.append('projectName', payload.projectName);
  }
  const res = await fetch(`/api/projects/import-zip${payload.folder ? `?folder=${encodeURIComponent(payload.folder)}` : ''}`, {
    method: 'POST',
    body: form,
    headers: {
      'x-lang': getLangHeader(),
      ...getAuthHeader()
    }
  });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return res.json() as Promise<{ ok: boolean; project?: ProjectMeta; error?: string }>;
}

export function importArxivSSE(
  payload: { arxivIdOrUrl: string; projectName?: string; folder?: string },
  onProgress?: (data: { phase: string; percent: number; received?: number; total?: number }) => void
): Promise<{ ok: boolean; project?: ProjectMeta; error?: string }> {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({ arxivIdOrUrl: payload.arxivIdOrUrl });
    if (payload.projectName) params.set('projectName', payload.projectName);
    if (payload.folder) params.set('folder', payload.folder);
    const token = getCollabToken();
    if (token) params.set('token', token);
    const es = new EventSource(`/api/projects/import-arxiv-sse?${params.toString()}`);

    es.addEventListener('progress', (e) => {
      if (onProgress) {
        try { onProgress(JSON.parse(e.data)); } catch {}
      }
    });
    es.addEventListener('done', (e) => {
      es.close();
      try { resolve(JSON.parse(e.data)); } catch { resolve({ ok: true }); }
    });
    es.addEventListener('error', (e) => {
      es.close();
      const me = e as MessageEvent;
      if (me.data) {
        try {
          const d = JSON.parse(me.data);
          resolve({ ok: false, error: d.error || 'Unknown error' });
          return;
        } catch {}
      }
      reject(new Error('SSE connection failed'));
    });
  });
}

export async function visionToLatex(payload: {
  projectId: string;
  file: File;
  mode: string;
  prompt?: string;
}) {
  const form = new FormData();
  form.append('image', payload.file);
  form.append('projectId', payload.projectId);
  form.append('mode', payload.mode);
  if (payload.prompt) {
    form.append('prompt', payload.prompt);
  }
  const res = await fetch('/api/vision/latex', {
    method: 'POST',
    body: form,
    headers: {
      'x-lang': getLangHeader(),
      ...getAuthHeader()
    }
  });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return res.json() as Promise<{ ok: boolean; latex?: string; assetPath?: string; error?: string }>;
}

// ─── Transfer Agent API ───

export interface TransferStartPayload {
  sourceProjectId: string;
  sourceMainFile: string;
  targetTemplateId: string;
  targetMainFile: string;
  engine?: string;
  layoutCheck?: boolean;
}

export interface TransferStepResult {
  status: string;
  progressLog: string[];
  error?: string;
}

export interface PageImage {
  page: number;
  base64: string;
  mime: string;
}

export function transferStart(payload: TransferStartPayload) {
  return request<{ jobId: string }>('/api/transfer/start', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function transferStep(jobId: string) {
  return request<TransferStepResult>('/api/transfer/step', {
    method: 'POST',
    body: JSON.stringify({ jobId }),
  });
}

export function transferSubmitImages(jobId: string, images: PageImage[]) {
  return request<{ ok: boolean }>('/api/transfer/submit-images', {
    method: 'POST',
    body: JSON.stringify({ jobId, images }),
  });
}

export function transferStatus(jobId: string) {
  return request<TransferStepResult>(`/api/transfer/status/${jobId}`);
}

// ─── MinerU Transfer API ───

export interface MineruConfig {
  apiBase?: string;
  token?: string;
  modelVersion?: string;
}

export interface MineruTransferStartPayload {
  sourceProjectId?: string;
  sourceMainFile?: string;
  targetTemplateId: string;
  targetMainFile: string;
  engine?: string;
  layoutCheck?: boolean;
  mineruConfig?: MineruConfig;
}

export function mineruTransferStart(payload: MineruTransferStartPayload) {
  return request<{ jobId: string; newProjectId: string }>(
    '/api/transfer/start-mineru',
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export async function mineruTransferUploadPdf(jobId: string, pdfFile: File) {
  const form = new FormData();
  form.append('jobId', jobId);
  form.append('pdf', pdfFile);
  const res = await fetch('/api/transfer/upload-pdf', {
    method: 'POST',
    body: form,
    headers: {
      'x-lang': getLangHeader(),
      ...getAuthHeader(),
    },
  });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return res.json() as Promise<{ ok: boolean; pdfPath?: string }>;
}

// Project folders (the main one plus any added, e.g. inside Google Drive).

export type ProjectFolder = { path: string; primary: boolean; exists: boolean; projectCount: number; cloud: 'google' | null };
export type FolderSuggestion = { label: string; path: string; kind: string };
export type FolderListing = { path: string; parent: string | null; entries: { name: string; path: string; isProject: boolean }[]; projectCount: number };

export function listFolders() {
  return maziarRequest<{ ok: true; primary: string; folders: ProjectFolder[] }>('/api/folders');
}

export function folderSuggestions() {
  return maziarRequest<{ ok: true; suggestions: FolderSuggestion[]; home: string }>('/api/folders/suggestions');
}

export function addFolder(path: string) {
  return maziarRequest<{ ok: true; primary: string; folders: ProjectFolder[] }>('/api/folders', { method: 'POST', body: JSON.stringify({ path }) });
}

/** ↻ Looks at a projects folder again now (e.g. after another computer changed it through Google Drive). */
export function refreshFolder(path: string) {
  return maziarRequest<{ ok: true; primary: string; folders: ProjectFolder[]; projects: number; checkedAt: string }>('/api/folders/refresh', { method: 'POST', body: JSON.stringify({ path }) });
}

export function removeFolder(path: string) {
  return maziarRequest<{ ok: true; primary: string; folders: ProjectFolder[] }>(`/api/folders?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
}

export function browseFolder(path?: string) {
  return maziarRequest<{ ok: true } & FolderListing>(`/api/folders/browse${path ? `?path=${encodeURIComponent(path)}` : ''}`);
}

export function makeFolder(parent: string, name: string) {
  return maziarRequest<{ ok: true; path: string }>('/api/folders/mkdir', { method: 'POST', body: JSON.stringify({ parent, name }) });
}

// Sharing (a public link for invited collaborators; only the computer running Numenor can turn it on).

export type ShareState = { active: boolean; starting: boolean; url: string; provider: string; note: string; error: string; startedAt: string | null; fixed?: boolean; fixedDomain?: string };

export function shareStatus() {
  return maziarRequest<{ ok: true } & ShareState>('/api/share/status');
}

export function startShare() {
  return maziarRequest<{ ok: true } & ShareState>('/api/share/start', { method: 'POST', body: JSON.stringify({}) });
}

/** The fixed ngrok address share links use ('' = a new temporary address each time). */
export function setShareDomain(ngrokDomain: string) {
  return maziarRequest<{ ok: true } & ShareState>('/api/share/settings', { method: 'PUT', body: JSON.stringify({ ngrokDomain }) });
}

export function stopShare() {
  return maziarRequest<{ ok: true } & ShareState>('/api/share/stop', { method: 'POST', body: JSON.stringify({}) });
}

/** URL of a project file for <img>/<object> — carries the invite token for invited visitors. */
export function blobUrl(projectId: string, filePath: string) {
  const token = getCollabToken();
  return `/api/projects/${projectId}/blob?path=${encodeURIComponent(filePath)}${token ? `&token=${encodeURIComponent(token)}` : ''}`;
}

/** Link that downloads a project as a .zip. */
export function projectDownloadUrl(projectId: string) {
  const token = getCollabToken();
  return `/api/projects/${projectId}/download${token ? `?token=${encodeURIComponent(token)}` : ''}`;
}

export function moveProject(projectId: string, folder: string) {
  return maziarRequest<{ ok: true; folder: string; unchanged?: boolean }>(`/api/projects/${projectId}/move`, {
    method: 'POST',
    body: JSON.stringify({ folder })
  });
}

// People with access to a project (owner only) — one invite per person, each with its own link.

export type Invite = { id: string; projectId: string; name: string; email: string; role: 'edit' | 'view'; createdAt: string; lastSeenAt: string | null; emailedAt?: string | null; code: string; token: string };

export function listInvites(projectId: string) {
  return maziarRequest<{ ok: true; invites: Invite[] }>(`/api/projects/${projectId}/invites`);
}

export function createInvite(projectId: string, data: { name: string; email: string; role: 'edit' | 'view' }) {
  return maziarRequest<{ ok: true; invite: Invite }>(`/api/projects/${projectId}/invites`, { method: 'POST', body: JSON.stringify(data) });
}

export function updateInvite(projectId: string, inviteId: string, data: { role?: 'edit' | 'view'; name?: string; newCode?: boolean }) {
  return maziarRequest<{ ok: true; invite: Invite }>(`/api/projects/${projectId}/invites/${inviteId}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export type MailStatus = { configured: boolean; provider?: 'gmail' | 'outlook' | 'icloud' | 'other'; host?: string; port?: number; user?: string; fromName?: string };
export type MailSettingsInput = { provider: string; user: string; pass: string; fromName: string; host?: string; port?: number };

export function getMailSettings() {
  return maziarRequest<{ ok: true } & MailStatus>('/api/mail/settings');
}

export function saveMailSettings(data: MailSettingsInput) {
  return maziarRequest<{ ok: true } & MailStatus>('/api/mail/settings', { method: 'PUT', body: JSON.stringify(data) });
}

export function clearMailSettings() {
  return maziarRequest<{ ok: true } & MailStatus>('/api/mail/settings', { method: 'DELETE' });
}

export function sendTestMail() {
  return maziarRequest<{ ok: true }>('/api/mail/test', { method: 'POST', body: '{}' });
}

export function emailInvite(projectId: string, inviteId: string, projectName: string) {
  return maziarRequest<{ ok: true; invite: Invite }>(`/api/projects/${projectId}/invites/${inviteId}/email`, { method: 'POST', body: JSON.stringify({ projectName }) });
}

export function revokeInvite(projectId: string, inviteId: string) {
  return maziarRequest<{ ok: true }>(`/api/projects/${projectId}/invites/${inviteId}`, { method: 'DELETE' });
}

export function inviteLink(base: string, token: string) {
  return `${base.replace(/\/$/, '')}/collab?token=${encodeURIComponent(token)}`;
}

export type Me = { ok: true; kind: 'owner' | 'guest'; name: string; role: 'owner' | 'edit' | 'view'; projectId?: string; key?: string };

/** Someone who has the project open (seen in the last ~25 s). key: 'owner' or 'invite:<id>'. */
export type PresencePerson = { key: string; name: string; kind: 'owner' | 'guest'; role: 'owner' | 'edit' | 'view'; file: string; lastSeen: string };

/** Says "I'm here, looking at `file`" and returns everyone who has the project open. */
export function presence(projectId: string, file: string, leave = false) {
  const qs = new URLSearchParams({ file });
  if (leave) qs.set('leave', '1');
  return maziarRequest<{ ok: true; you: string; people: PresencePerson[]; collaborationEnabled: boolean; role: Me['role'] }>(`/api/projects/${encodeURIComponent(projectId)}/presence?${qs}`);
}

export function whoAmI() {
  return maziarRequest<Me>('/api/me');
}

// A project's change history.

export type HistoryEntry = {
  id: string; time: string; author: string; kind: 'owner' | 'guest';
  action: 'edit' | 'create' | 'upload' | 'delete' | 'restore' | 'rename' | 'folder';
  path: string; to?: string; added: number; removed: number;
};
export type DiffPart = { value: string; added: boolean; removed: boolean };

export function getHistory(projectId: string, file = '') {
  const qs = file ? `?file=${encodeURIComponent(file)}` : '';
  return maziarRequest<{ ok: true; entries: HistoryEntry[] }>(`/api/projects/${projectId}/history${qs}`);
}

export function getHistoryEntry(projectId: string, entryId: string) {
  return maziarRequest<{ ok: true; entry: HistoryEntry; parts: DiffPart[] }>(`/api/projects/${projectId}/history/${entryId}`);
}

export function restoreHistoryEntry(projectId: string, entryId: string, which: 'before' | 'after') {
  return maziarRequest<{ ok: true; path: string }>(`/api/projects/${projectId}/history/${entryId}/restore`, { method: 'POST', body: JSON.stringify({ which }) });
}

// Projects other people shared with me (kept on this computer).

export type SharedProject = {
  id: string; origin: string; projectId: string; projectName: string; role: 'edit' | 'view'; owner: string;
  addedAt: string; lastOnlineAt: string | null; state: 'ok' | 'offline' | 'revoked' | 'invalid'; link: string; hasCode?: boolean;
};

/** "ABCDEFGH" → "ABCD-EFGH" (easier to read out). */
export function prettyCode(code: string) {
  return code && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function listSharedWithMe() {
  return maziarRequest<{ ok: true; items: SharedProject[] }>('/api/shared-with-me');
}

export function addSharedWithMe(link: string, code: string) {
  return maziarRequest<{ ok: true; item: SharedProject }>('/api/shared-with-me', { method: 'POST', body: JSON.stringify({ link, code }) });
}

/** A ready-to-open address for a saved shared project (the saved code is used, never shown). */
export function openSharedWithMe(id: string) {
  return maziarRequest<{ ok: true; url: string }>(`/api/shared-with-me/${id}/open`, { method: 'POST', body: '{}' });
}

export function setSharedWithMeCode(id: string, code: string) {
  return maziarRequest<{ ok: true }>(`/api/shared-with-me/${id}/code`, { method: 'PUT', body: JSON.stringify({ code }) });
}

export function removeSharedWithMe(id: string) {
  return maziarRequest<{ ok: true }>(`/api/shared-with-me/${id}`, { method: 'DELETE' });
}

// "Keep a copy in…": folders (Google Drive, SharePoint via OneDrive, Dropbox…) a project is mirrored to on every save.
export type SyncTarget = {
  id: string;
  dest: string;
  includePdf: boolean;
  enabled: boolean;
  createdAt: string;
  lastSyncAt: string | null;
  lastError: string | null;
  fileCount: number;
  running: boolean;
  exists: boolean;
};

export function listSyncTargets(projectId: string) {
  return maziarRequest<{ ok: true; targets: SyncTarget[] }>(`/api/sync/${encodeURIComponent(projectId)}`);
}

export function addSyncTarget(projectId: string, parent: string, includePdf = true) {
  return maziarRequest<{ ok: true; target: SyncTarget; targets: SyncTarget[] }>(`/api/sync/${encodeURIComponent(projectId)}`, {
    method: 'POST',
    body: JSON.stringify({ parent, includePdf })
  });
}

export function updateSyncTarget(projectId: string, targetId: string, changes: { enabled?: boolean; includePdf?: boolean }) {
  return maziarRequest<{ ok: true; targets: SyncTarget[] }>(`/api/sync/${encodeURIComponent(projectId)}/${targetId}`, {
    method: 'PATCH',
    body: JSON.stringify(changes)
  });
}

export function removeSyncTarget(projectId: string, targetId: string) {
  return maziarRequest<{ ok: true; targets: SyncTarget[] }>(`/api/sync/${encodeURIComponent(projectId)}/${targetId}`, { method: 'DELETE' });
}

export function syncNow(projectId: string) {
  return maziarRequest<{ ok: true; targets: SyncTarget[] }>(`/api/sync/${encodeURIComponent(projectId)}/now`, { method: 'POST', body: '{}' });
}

// Version and updates from GitHub.
export type VersionInfo = { version: string; label: string; display: string };
export type UpdateCheck = {
  ok: true;
  current: VersionInfo;
  latest: VersionInfo;
  available: boolean;
  notes: string;
  method: 'git' | 'archive';
  checkedAt: string;
};
export type UpdateProgress = {
  state: 'idle' | 'downloading' | 'installing' | 'building' | 'restarting' | 'error';
  step: string;
  error: string;
  log: string;
  current: VersionInfo;
};

export function getVersion() {
  return maziarRequest<{ ok: true; supervised: boolean } & VersionInfo>('/api/version');
}

export function checkForUpdate(force = false) {
  return maziarRequest<UpdateCheck>(`/api/update/check${force ? '?force=1' : ''}`);
}

export function startUpdate() {
  return maziarRequest<{ ok: true } & UpdateProgress>('/api/update/apply', { method: 'POST', body: '{}' });
}

export function updateStatus() {
  return maziarRequest<{ ok: true } & UpdateProgress>('/api/update/status');
}

// Where a project is kept on this computer (editor settings), and opening that folder.
export type ProjectLocation = { ok: true; path: string; projectsFolder: string; place: string; inDataFolder: boolean; otherCopies?: string[] };
export function getProjectLocation(id: string) {
  return maziarRequest<ProjectLocation>(`/api/projects/${encodeURIComponent(id)}/location`);
}
export function revealProject(id: string, file?: string) {
  return maziarRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(id)}/reveal`, { method: 'POST', body: JSON.stringify(file ? { file } : {}) });
}

/** Every file's [path, modified time (ms), size] — to notice changes made outside Numenor. */
export function projectStat(id: string) {
  return request<{ ok: boolean; files: [string, number, number][] }>(`/api/projects/${encodeURIComponent(id)}/stat`);
}

export type AIProvider = 'off' | 'local' | 'apple' | 'ollama' | 'openai' | 'gemini';
export type RemoteAIProvider = 'ollama' | 'openai' | 'gemini';
export type AIModel = {
  id: string; name: string; bytes: number; license: string; role: string; quantization: string; installed: boolean;
};
/** Settings → AI & Models → Model for each task (backend services/ai/providers.js aiTasks). */
export type AITask = 'chat' | 'askAI' | 'assistant' | 'llm' | 'figures' | 'transfer' | 'labels' | 'help';
export type AITaskProvider = Exclude<AIProvider, 'off'> | 'claude' | 'codex' | 'gemini-cli' | 'muse-code';
export type AIStatus = {
  active: AIProvider; local: string; apple: string; generating: boolean; lastError: string;
  tasks?: Partial<Record<AITask, AITaskProvider>>;
  remote: Partial<Record<RemoteAIProvider, { endpoint: string; model: string }>>;
  catalog: AIModel[];
  localStatus: {
    compatible: boolean; runtime: string; error: string;
    progress?: { id: string; phase: string; bytes: number; total: number; error?: string };
  };
};

/** True when `task` has no model: AI is Off and the task has no model of its own (Model for each task). */
export function aiTaskOff(status: AIStatus | undefined, task: AITask) {
  return status?.active === 'off' && !status.tasks?.[task];
}

/** Automatic labels: a short name (no prefix) for a \section{…} title or an equation. */
export function suggestLabelName(kind: 'chapter' | 'section' | 'subsection' | 'subsubsection' | 'equation', text: string, context: string, signal?: AbortSignal) {
  return request<{ name: string }>('/api/ai/label', { method: 'POST', body: JSON.stringify({ kind, text, context }), signal });
}

/** \cite{ suggestions: the project's sources that fit a passage (marked [CITE HERE]), best first. */
export function suggestCitations(passage: string, sources: { key: string; who: string; title: string }[], signal?: AbortSignal) {
  return request<{ picks: { key: string; reason: string }[] }>('/api/ai/cite', { method: 'POST', body: JSON.stringify({ passage, sources }), signal });
}

// ── Help (Settings → Help): pages, hybrid search, questions answered by the AI from the pages. ──
export type HelpArticle = { id: string; title: string; markdown: string; file: string };
export type HelpMatch = { article: string; page: string; section: string; anchor: string; snippet?: string; text?: string };
export type HelpSource = { n: number; article: string; page: string; section: string; anchor: string };
export function helpArticles() {
  return request<{ storage: 'sqlite' | 'memory'; articles: HelpArticle[] }>('/api/help/articles');
}
export function searchHelp(query: string, signal?: AbortSignal) {
  return request<{ matches: HelpMatch[] }>(`/api/help/search?q=${encodeURIComponent(query)}`, { signal });
}
/** Throws with the server's JSON ({ error, matches }) as the message when the AI can't answer. */
export function askHelp(question: string, history: { role: 'user' | 'assistant'; content: string }[], signal?: AbortSignal) {
  return request<{ answer: string; sources: HelpSource[]; matches: HelpMatch[] }>('/api/help/ask', {
    method: 'POST', body: JSON.stringify({ question, history }), signal
  });
}

export function getAIStatus(signal?: AbortSignal) { return request<AIStatus>('/api/ai', { signal }); }
export function aiAction<T = AIStatus>(action: string, fields: object = {}) {
  return request<T>('/api/ai/action', { method: 'POST', body: JSON.stringify({ action, ...fields }) });
}

// Inline chat lines ("%%ai: …") in the editor — see latex/inlineChat.ts and backend services/ai/inlineChat.js.
/** signInUnknown: the tool has no way to report its sign-in (Muse Code) — it is checked on first use. */
export type InlineChatTool = { installed: boolean; signedIn: boolean; signInUnknown?: boolean; path: string; detail: string };
export type CliTool = 'claude' | 'codex' | 'gemini' | 'muse';
export type InlineChatStatus = {
  provider: 'ai' | 'claude' | 'codex'; projectAccess: boolean; claudeModel: string; codexModel: string; geminiModel: string; museModel: string;
  askAIPrompt: string; defaultAskAIPrompt: string;
  /** How hard Codex thinks for Numenor ('' = Codex's own setting). */
  codexEffort: '' | 'low' | 'medium' | 'high';
  claude: InlineChatTool; codex: InlineChatTool; gemini: InlineChatTool; muse: InlineChatTool; running: boolean;
  /** Command-line tools turned on with Settings → Inline chat → Set up. */
  enabled: Record<CliTool, boolean>;
  /** The answer to a Set up click. */
  setup?: { tool: CliTool; ok: boolean; message: string; steps?: string[] };
};
export function getInlineChat() { return request<InlineChatStatus>('/api/ai/chat'); }
export function inlineChatSettings(fields: Partial<Pick<InlineChatStatus, 'provider' | 'projectAccess' | 'claudeModel' | 'codexModel' | 'geminiModel' | 'museModel' | 'askAIPrompt' | 'codexEffort'>> & { check?: boolean; setup?: CliTool; disable?: CliTool }) {
  return request<InlineChatStatus>('/api/ai/chat/settings', { method: 'POST', body: JSON.stringify(fields) });
}
/** Models to offer for a command-line tool (Claude's aliases, the models Codex lists for this account; else none). */
export function cliModelList(tool: CliTool) {
  return request<{ models: { id: string; name: string }[] }>(`/api/ai/chat/models?tool=${encodeURIComponent(tool)}`);
}
export type SpellingResult = { correction: string | null; alternatives: string[] };
export function checkSpelling(text: string, before: string, after: string, signal: AbortSignal) {
  return request<SpellingResult>('/api/ai/rewrite', {
    method: 'POST', body: JSON.stringify({ spelling: true, text, before: before.slice(-350), after: after.slice(0, 350) }), signal
  });
}

/** "Ask AI" on selected text: the rewritten text (Settings → AI & Models sets the model and the instructions). */
export function askAIRewrite(body: { text: string; instruction?: string; file?: string; before?: string; after?: string }, signal?: AbortSignal) {
  return request<{ text: string; provider: string }>('/api/ai/rewrite', { method: 'POST', body: JSON.stringify(body), signal });
}

/** "Apply" in the Ask AI window: edits to the given files, proposed for review (nothing is written). */
export function askAIApply(body: {
  order: string; selection?: string; rewritten?: string; sourceFile?: string; files: { path: string; content: string }[];
}, signal?: AbortSignal) {
  return request<{ provider: string; summary: string; changes: { path: string; original: string; proposed: string }[]; problems: string[] }>(
    '/api/ai/apply', { method: 'POST', body: JSON.stringify(body), signal });
}

export function inlineChatAsk(body: {
  messages: { role: 'user' | 'assistant'; content: string }[]; file?: string; context?: string; projectId?: string;
  provider?: 'ai' | 'claude' | 'codex';
}, signal?: AbortSignal) {
  return request<{ provider: 'ai' | 'claude' | 'codex'; answer: string; edits?: { find: string; replace: string }[] }>('/api/ai/chat', { method: 'POST', body: JSON.stringify(body), signal });
}
