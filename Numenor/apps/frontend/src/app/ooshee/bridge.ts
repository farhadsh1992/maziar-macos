// How OO-shee reaches the editor. The editor window gives OO-shee an EditorBridge (the open file, selection, cursor,
// compile log …, and actions: insert, open a file at a line, compile, reload files changed by an approved proposal).
// The separate PDF window has no editor, so it gets a bridge that forwards every call to the editor window over a
// BroadcastChannel named after the project; the editor serves it with serveBridge().
//
// The same channel keeps the two OO-shee panels in step: the conversation that is open, conversation changes and the
// animation state, so the editor and the PDF window share one conversation and context (spec §2).
//
// OO-shee can also live in its own window (Settings → OO-shee → Appearance → "Open OO-shee in", or ⧉ in the panel):
// openOOsheeWindow() opens or focuses it, and forwardRequest() hands it the requests that would otherwise open the
// panel (the icon, the PDF menu, inline "Open in OO-shee"), retrying until the window, which may still be loading,
// acknowledges.
import type { ActivityState, AskContext } from './api';

export type InsertWhere = 'cursor' | 'replace-selection' | 'below-selection' | { afterLine: number } | { replaceLines: { from: number; to: number } };

export type EditorBridge = {
  /** The open file and where the author is in it (also the compile log, main file and engine). */
  context(): Promise<AskContext>;
  /** Inserts text into the open file; false if there is no open text file (or it is read-only). */
  insert(text: string, where: InsertWhere): Promise<boolean>;
  /** Opens a file (at a line). */
  openFile(path: string, line?: number): Promise<void>;
  /** Shows a page of the PDF. */
  showPdfPage(page: number): Promise<void>;
  /** Saves the open file (before files are changed on disk) — resolves when it is written. */
  save(): Promise<void>;
  /** Re-reads these files from disk after OO-shee changed them (or all open files if none given). */
  reload(paths?: string[]): Promise<void>;
  /** Compiles; resolves with the result when it is done. */
  compile(): Promise<{ ok: boolean; log: string }>;
  /** True when this bridge reaches a real editor (in the PDF window: the editor window answers). */
  available(): Promise<boolean>;
};

type ChannelMessage =
  | { kind: 'call'; id: string; method: keyof EditorBridge; args: unknown[] }
  | { kind: 'reply'; id: string; ok: boolean; value?: unknown; error?: string }
  | { kind: 'conversation'; id: string; from: string }
  | { kind: 'changed'; id: string; from: string }
  | { kind: 'activity'; state: ActivityState; detail: string; from: string }
  | { kind: 'request'; id: string; request: OOsheeRequest; from: string }
  | { kind: 'request-ack'; id: string; from: string };


const instance = Math.random().toString(36).slice(2);
const channels = new Map<string, BroadcastChannel>();

function channel(projectId: string) {
  let ch = channels.get(projectId);
  if (!ch && typeof BroadcastChannel !== 'undefined') {
    ch = new BroadcastChannel(`numenor-ooshee:${projectId}`);
    channels.set(projectId, ch);
  }
  return ch || null;
}

/** The editor window answers bridge calls made from the PDF window. Returns a function that stops it. */
export function serveBridge(projectId: string, bridge: EditorBridge) {
  const ch = channel(projectId);
  if (!ch) return () => {};
  const onMessage = async (event: MessageEvent<ChannelMessage>) => {
    const msg = event.data;
    if (!msg || msg.kind !== 'call') return;
    try {
      const fn = bridge[msg.method] as (...args: unknown[]) => Promise<unknown>;
      const value = await fn(...msg.args);
      ch.postMessage({ kind: 'reply', id: msg.id, ok: true, value } satisfies ChannelMessage);
    } catch (error) {
      ch.postMessage({ kind: 'reply', id: msg.id, ok: false, error: error instanceof Error ? error.message : String(error) } satisfies ChannelMessage);
    }
  };
  ch.addEventListener('message', onMessage);
  return () => ch.removeEventListener('message', onMessage);
}

/** A bridge that forwards to the editor window (used in the PDF window). */
export function remoteBridge(projectId: string): EditorBridge {
  const call = (method: keyof EditorBridge, args: unknown[], timeout = 8000) => new Promise<any>((resolve, reject) => {
    const ch = channel(projectId);
    if (!ch) { reject(new Error('This browser can’t reach the editor window.')); return; }
    const id = `${instance}-${Math.random().toString(36).slice(2)}`;
    const timer = window.setTimeout(() => {
      ch.removeEventListener('message', onMessage);
      reject(new Error('The editor window did not answer. Is it still open?'));
    }, timeout);
    const onMessage = (event: MessageEvent<ChannelMessage>) => {
      const msg = event.data;
      if (msg?.kind !== 'reply' || msg.id !== id) return;
      window.clearTimeout(timer);
      ch.removeEventListener('message', onMessage);
      if (msg.ok) resolve(msg.value); else reject(new Error(msg.error || 'The editor could not do that.'));
    };
    ch.addEventListener('message', onMessage);
    ch.postMessage({ kind: 'call', id, method, args } satisfies ChannelMessage);
  });
  return {
    context: () => call('context', []).catch(() => ({})),
    insert: (text, where) => call('insert', [text, where]),
    openFile: (path, line) => call('openFile', [path, line]),
    showPdfPage: async () => {},
    save: () => call('save', [], 15000).catch(() => {}),
    reload: (paths) => call('reload', [paths]).catch(() => {}),
    compile: () => call('compile', [], 200000),
    available: () => call('available', [], 1500).then(Boolean).catch(() => false)
  };
}

export type SyncEvents = {
  onConversation?: (id: string) => void;
  onChanged?: (id: string) => void;
  onActivity?: (state: ActivityState, detail: string) => void;
};

/** Keeps OO-shee panels of the same project (editor + PDF window) in step. */
export function syncPanels(projectId: string, events: SyncEvents) {
  const ch = channel(projectId);
  const onMessage = (event: MessageEvent<ChannelMessage>) => {
    const msg = event.data;
    if (!msg || !('from' in msg) || msg.from === instance) return;
    if (msg.kind === 'conversation') events.onConversation?.(msg.id);
    else if (msg.kind === 'changed') events.onChanged?.(msg.id);
    else if (msg.kind === 'activity') events.onActivity?.(msg.state, msg.detail);
  };
  ch?.addEventListener('message', onMessage);
  return {
    conversation: (id: string) => ch?.postMessage({ kind: 'conversation', id, from: instance } satisfies ChannelMessage),
    changed: (id: string) => ch?.postMessage({ kind: 'changed', id, from: instance } satisfies ChannelMessage),
    activity: (state: ActivityState, detail = '') => ch?.postMessage({ kind: 'activity', state, detail, from: instance } satisfies ChannelMessage),
    stop: () => ch?.removeEventListener('message', onMessage)
  };
}

// The conversation open in OO-shee, per project, so a new window (the PDF window) opens the same one.
const CURRENT_KEY = 'numenor-ooshee-conversation';
export function rememberConversation(projectId: string, id: string) {
  try {
    const all = JSON.parse(localStorage.getItem(CURRENT_KEY) || '{}');
    all[projectId] = id;
    localStorage.setItem(CURRENT_KEY, JSON.stringify(all));
  } catch { /* ignore */ }
}
export function rememberedConversation(projectId: string): string {
  try { return JSON.parse(localStorage.getItem(CURRENT_KEY) || '{}')[projectId] || ''; } catch { return ''; }
}

/** Lets other parts of the page (the PDF context menu, inline commands) open OO-shee with a request. */
export type OOsheeRequest = { text: string; command?: string; pdf?: AskContext['pdfSelection']; send?: boolean; result?: unknown };
const requestListeners = new Set<(request: OOsheeRequest) => void>();
export function openOOshee(request: OOsheeRequest) { for (const listener of requestListeners) listener(request); }
export function onOOsheeRequest(listener: (request: OOsheeRequest) => void) {
  requestListeners.add(listener);
  return () => { requestListeners.delete(listener); };
}

/** Work done outside the panel (an inline command) shows on the icon of this window and the other one. */
const activityListeners = new Set<(state: ActivityState, detail: string) => void>();
export function reportActivity(projectId: string, state: ActivityState, detail = '') {
  for (const listener of activityListeners) listener(state, detail);
  channel(projectId)?.postMessage({ kind: 'activity', state, detail, from: instance } satisfies ChannelMessage);
}
export function onActivity(listener: (state: ActivityState, detail: string) => void) {
  activityListeners.add(listener);
  return () => { activityListeners.delete(listener); };
}

// ── OO-shee in its own window ──
const oosheeWindows = new Map<string, Window>();

/** Opens OO-shee's window for this project, or brings it to the front if it is already open. */
export function openOOsheeWindow(projectId: string): Window | null {
  const known = oosheeWindows.get(projectId);
  if (known && !known.closed) { known.focus(); return known; }
  const win = window.open(`/ooshee-window/${encodeURIComponent(projectId)}`, `numenor-ooshee-${projectId}`, 'popup,width=460,height=760');
  if (win) { oosheeWindows.set(projectId, win); win.focus(); }
  return win;
}

/** Sends a request to OO-shee's window; repeats it until the window answers (at most 15 s). */
export function forwardRequest(projectId: string, request: OOsheeRequest) {
  const ch = channel(projectId);
  if (!ch) return;
  const id = `${instance}-${Math.random().toString(36).slice(2)}`;
  let tries = 0;
  const send = () => ch.postMessage({ kind: 'request', id, request, from: instance } satisfies ChannelMessage);
  const timer = window.setInterval(() => { if (++tries > 50) stop(); else send(); }, 300);
  const onMessage = (event: MessageEvent<ChannelMessage>) => { if (event.data?.kind === 'request-ack' && event.data.id === id) stop(); };
  const stop = () => { window.clearInterval(timer); ch.removeEventListener('message', onMessage); };
  ch.addEventListener('message', onMessage);
  send();
}

/** OO-shee's window receives forwarded requests (each once). Returns a function that stops it. */
export function serveRequests(projectId: string, listener: (request: OOsheeRequest) => void) {
  const ch = channel(projectId);
  if (!ch) return () => {};
  const seen = new Set<string>();
  const onMessage = (event: MessageEvent<ChannelMessage>) => {
    const msg = event.data;
    if (msg?.kind !== 'request' || msg.from === instance) return;
    ch.postMessage({ kind: 'request-ack', id: msg.id, from: instance } satisfies ChannelMessage);
    if (seen.has(msg.id)) return;
    seen.add(msg.id);
    window.focus();
    listener(msg.request);
  };
  ch.addEventListener('message', onMessage);
  return () => ch.removeEventListener('message', onMessage);
}
