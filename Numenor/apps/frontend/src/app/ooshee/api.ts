// OO-shee's backend calls (routes/ooshee.js). Every route is owner-only: the server refuses anything that isn't a
// same-origin request from this computer, so these are never reached by invited people.
//
// /ask and /continue stream NDJSON: { type: 'stage', stage, detail } lines while OO-shee works, then one
// { type: 'result', result } or { type: 'error', error } line.

export type ActivityState =
  | 'idle' | 'listening' | 'thinking' | 'searching' | 'retrieving' | 'editing' | 'compiling' | 'approval' | 'done' | 'error';

export type ProviderEntry = {
  id: string; label: string; short: string; kind: string; external: boolean; tools: boolean; images: boolean;
  model: string; ready: boolean; status: string; hidden: boolean; blocked: boolean;
};
export type ProvidersInfo = { providers: ProviderEntry[]; active: string; resolved: string; localOnly: boolean };

export type Source = { id?: string; kind?: string; title?: string; file?: string; line?: number; url?: string; detail?: string; license?: string; page?: number };
export type Proposal = {
  id: string; path: string; diff: string; explanation: string; stats: { added: number; removed: number };
  create?: boolean; status: string; failed?: string[];
};
export type Action =
  | { type: 'open'; file: string; line?: number }
  | { type: 'pdf'; page: number }
  | { type: 'insert'; file?: string; latex: string; where: 'cursor' | 'replace-selection' | 'after-line'; line?: number; explanation?: string }
  | { type: 'compiled'; ok: boolean }
  | { type: 'review' }
  | { type: 'compile' };
export type Step = { tool: string; args: unknown; ok: boolean; thought?: string };
export type AskResult = {
  intent?: string; mode?: string; provider?: string; providerLabel?: string; model?: string; external?: boolean;
  answer: string; sources?: Source[]; proposals?: Proposal[]; warnings?: string[]; actions?: Action[];
  bibtex?: { key: string; entry?: string; bibtex?: string }[];
  disclosure?: { sent: string[]; to: string } | null;
  code?: string; edits?: { find: string; replace: string }[] | null;
  status?: 'approval' | string; runId?: string; approval?: { tool: string; args: unknown; reason: string };
  steps?: Step[]; conversationId?: string; messageId?: string;
};
export type StageEvent = { type: 'stage'; stage: string; detail?: string };

export type Message = {
  id: string; role: 'user' | 'assistant'; content: string; created?: string;
  meta?: Partial<AskResult> & { origin?: string; command?: string; attachments?: string[]; providerLabel?: string };
};
export type Conversation = { id: string; title: string; created: string; updated: string; messages: Message[] };
export type ConversationSummary = { id: string; title: string; created: string; updated: string; count: number };

export type AskContext = {
  file?: string; fileText?: string;
  selection?: { text: string; fromLine: number; toLine: number } | null;
  cursor?: { line: number; column: number } | null;
  compileLog?: string; mainFile?: string; engine?: string;
  pdfSelection?: { text: string; page: number; source?: { file: string; line: number } | null } | null;
  target?: { text: string; fromLine: number; toLine: number } | null;
  inMath?: boolean;
};
export type AskRequest = {
  projectId: string; message: string; command?: string; mode?: string; provider?: string;
  toggles?: { rag?: boolean; web?: boolean; project?: boolean };
  reasoning?: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  attachments?: { name: string; kind: 'image' | 'text'; data: string }[];
  context?: AskContext; origin?: 'chat' | 'inline' | 'pdf'; conversationId?: string; keepInConversation?: boolean;
};

export type Settings = Record<string, any>;

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options?.body ? { 'Content-Type': 'application/json' } : {}), ...(options?.headers || {}) }
  });
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!response.ok) throw new Error(data?.error || text || `HTTP ${response.status}`);
  return data as T;
}
const post = <T>(url: string, body: unknown) => json<T>(url, { method: 'POST', body: JSON.stringify(body) });
const q = (value: string) => encodeURIComponent(value);

/** Reads an NDJSON stream; `onStage` gets the progress events, the promise the result. */
async function streamed(url: string, body: unknown, onStage: (event: StageEvent) => void, signal?: AbortSignal): Promise<AskResult> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    let message = text;
    try { message = JSON.parse(text).error || text; } catch {}
    throw new Error(message || `HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: AskResult | null = null;
  let failure = '';
  const handle = (line: string) => {
    if (!line.trim()) return;
    let event: any;
    try { event = JSON.parse(line); } catch { return; }
    if (event.type === 'stage') onStage(event);
    else if (event.type === 'result') result = event.result;
    else if (event.type === 'error') failure = event.error || 'OO-shee failed.';
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      handle(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  }
  handle(buffer);
  if (failure) throw new Error(failure);
  if (!result) throw new Error(signal?.aborted ? 'Stopped.' : 'OO-shee stopped without an answer.');
  return result;
}

export const ooshee = {
  settings: () => json<{ settings: Settings; usage: { date: string; total: number; byProvider: Record<string, number> }; webProviders: Record<string, string> }>('/api/ooshee/settings'),
  saveSettings: (patch: Settings) => post<{ settings: Settings }>('/api/ooshee/settings', { patch }),
  saveKey: (name: string, value: string) => post<{ ok: boolean; settings?: Settings }>('/api/ooshee/keys', { name, value }),

  providers: (refresh = false) => json<ProvidersInfo>(`/api/ooshee/providers${refresh ? '?refresh=1' : ''}`),
  setActive: (id: string) => post<ProvidersInfo>('/api/ooshee/providers/active', { id }),
  models: (id: string) => json<{ models: { id: string; name?: string }[] }>(`/api/ooshee/providers/models?id=${q(id)}`),
  setModel: (id: string, model: string) => post<ProvidersInfo>('/api/ooshee/providers/model', { id, model }),
  test: (id: string) => post<{ ok: boolean; seconds?: number; reply?: string; model?: string }>('/api/ooshee/providers/test', { id }),
  custom: (action: 'add' | 'update' | 'remove', item: Record<string, unknown>) => post<ProvidersInfo>('/api/ooshee/providers/custom', { action, item }),

  ask: (request: AskRequest, onStage: (event: StageEvent) => void, signal?: AbortSignal) => streamed('/api/ooshee/ask', request, onStage, signal),
  continueRun: (runId: string, decision: 'allow' | 'allow-all' | 'deny', conversationId: string | undefined, projectId: string,
    onStage: (event: StageEvent) => void, signal?: AbortSignal) =>
    streamed('/api/ooshee/continue', { runId, decision, conversationId, projectId }, onStage, signal),
  complete: (prefix: string, context: string, signal?: AbortSignal) =>
    json<{ suggestion: string }>('/api/ooshee/complete', { method: 'POST', body: JSON.stringify({ prefix, context }), signal }),

  conversations: (projectId: string) => json<{ conversations: ConversationSummary[] }>(`/api/ooshee/conversations?projectId=${q(projectId)}`),
  conversation: (projectId: string, id: string) => json<{ conversation: Conversation }>(`/api/ooshee/conversations/${q(id)}?projectId=${q(projectId)}`),
  newConversation: (projectId: string, title = '') => post<{ conversation: Conversation }>('/api/ooshee/conversations', { projectId, action: 'create', title }),
  deleteConversation: (projectId: string, id: string) => post('/api/ooshee/conversations', { projectId, action: 'delete', id }),
  renameConversation: (projectId: string, id: string, title: string) => post('/api/ooshee/conversations', { projectId, action: 'rename', id, title }),
  messageMeta: (projectId: string, id: string, messageId: string, meta: Record<string, unknown>) =>
    post('/api/ooshee/conversations', { projectId, action: 'meta', id, messageId, meta }),

  proposal: (id: string) => json<{ proposal: Proposal & { before?: string; after?: string } }>(`/api/ooshee/proposals/${q(id)}`),
  applyProposals: (projectId: string, ids: string[]) =>
    post<{ checkpoint: { id: string; label: string } | null; applied: { id: string; path: string; diff: string }[]; stale: { id: string; path: string; reason: string }[] }>(
      '/api/ooshee/proposals', { projectId, action: 'apply', ids }),
  rejectProposals: (projectId: string, ids: string[]) => post('/api/ooshee/proposals', { projectId, action: 'reject', ids }),
  editProposal: (projectId: string, id: string, after: string) => post<{ proposal: Proposal }>('/api/ooshee/proposals', { projectId, action: 'edit', id, after }),

  checkpoints: (projectId: string) =>
    json<{ checkpoints: { id: string; label: string; created: string; files: string[]; restored: string }[] }>(`/api/ooshee/checkpoints?projectId=${q(projectId)}`),
  restore: (projectId: string, id: string, files?: string[], force = false) =>
    post<{ restored: string[]; conflicts: string[] }>('/api/ooshee/checkpoints/restore', { projectId, id, files, force }),

  knowledge: () => json<{ sources: any[] }>('/api/ooshee/knowledge'),
  knowledgeAction: (action: 'refresh' | 'remove', id: string) => post<unknown>('/api/ooshee/knowledge', { action, id }),

  project: (projectId: string) =>
    json<{ profile: any; sections: { title: string; kind: string; file: string; line: number }[]; labels: string[]; citeKeys: string[]; terms: string[]; files: string[] }>(
      `/api/ooshee/project?projectId=${q(projectId)}`),

  startReview: (projectId: string, body: { provider?: string; compileLog?: string; mainFile?: string; engine?: string; useAI?: boolean }) =>
    post<{ report: ReviewReport }>('/api/ooshee/review', { projectId, action: 'start', ...body }),
  cancelReview: (projectId: string, id: string) => post('/api/ooshee/review', { projectId, action: 'cancel', id }),
  applyReview: (projectId: string, id: string, decisions: { id: string; decision: 'approve'; replacement?: string }[], mainFile?: string, engine?: string) =>
    post<{ report: ReviewReport }>('/api/ooshee/review', { projectId, action: 'apply', id, decisions, mainFile, engine }),
  revertReview: (projectId: string, id: string, files?: string[]) =>
    post<{ report: ReviewReport; restored: string[]; conflicts: string[] }>('/api/ooshee/review', { projectId, action: 'revert', id, files }),
  reviews: (projectId: string) => json<{ reports: { id: string; created: string; status: string; summary: any; overall: string }[] }>(`/api/ooshee/review?projectId=${q(projectId)}`),
  review: (projectId: string, id: string) => json<{ report: ReviewReport }>(`/api/ooshee/review/${q(id)}?projectId=${q(projectId)}`),
  reviewExportUrl: (projectId: string, id: string, format: 'md' | 'json') => `/api/ooshee/review/${q(id)}?projectId=${q(projectId)}&export=${format}`
};

export type ReviewIssue = {
  id: string; category: string; severity: 'critical' | 'warning' | 'info'; file: string; line?: number; section?: string;
  original: string; replacement: string; explanation: string; source: string; fixable: boolean; alternatives?: string[];
  status?: 'applied' | 'failed' | 'reverted'; failure?: string; covered?: boolean; applied?: string;
};
export type ReviewReport = {
  id: string; projectId: string; created: string; status: 'running' | 'done' | 'failed' | 'cancelled';
  progress?: { stage: string; done: number; total: number; detail: string };
  summary?: {
    files: number; issues: number; critical: number; warnings: number; info: number; byCategory: Record<string, number>; fixable: number;
    compile?: { ran: boolean; ok: boolean; error?: string; errors: number; warnings: number }; aiChecked?: number; spellChecked?: boolean; provider?: string;
  };
  overall?: string; issues: ReviewIssue[]; notes?: string[]; error?: string;
  final?: {
    at: string; checkpoint: { id: string; label: string } | null; applied: number; failed: number;
    files: { path: string; applied: string[]; failed: { id: string; reason: string }[]; diff: string }[];
    compileBefore: { errors: number };
    compileAfter: { ran: boolean; ok?: boolean; errors?: number; warnings?: number; newErrors?: number;
      suspects?: { file: string; line: number; message: string; detail?: string; cause: { id: string; original: string; replacement: string } | null }[] };
    reverted?: string[];
  };
};

/** The animation state for a stage event from the server. */
export function stateForStage(stage: string): ActivityState {
  switch (stage) {
    case 'searching': return 'searching';
    case 'retrieving': return 'retrieving';
    case 'editing': return 'editing';
    case 'compiling': return 'compiling';
    case 'approval': return 'approval';
    default: return 'thinking';
  }
}
