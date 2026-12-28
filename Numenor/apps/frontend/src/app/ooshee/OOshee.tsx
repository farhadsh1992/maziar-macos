// OO-shee — the floating assistant of the editor and the PDF window (spec §2–§4, §12–§16).
//
// A floating icon (OOsheeIcon) opens a compact chat that can be dragged, resized, minimised and expanded into a large
// panel. The conversation belongs to the project and is shared with the PDF window's OO-shee (bridge.ts syncPanels):
// both show the same conversation and either can continue it. Answers are Markdown with KaTeX maths and LaTeX code
// (Copy / Insert / Replace), proposals with a diff (Approve / Reject / Edit, then Undo), sources, the tools the agent
// used, a note of what was sent to an external provider, and Allow / Deny when the agent needs approval.
//
// Settings → OO-shee (OOsheeSettings.tsx) controls the icon, the providers and everything OO-shee may do.
//
// Where it opens: Settings → OO-shee → Appearance → "Open OO-shee in" = a floating panel (default) or a separate
// window. In window mode the editor's and PDF window's OO-shee keep only the icon and hand every request to the
// window (bridge.ts openOOsheeWindow / forwardRequest); the window itself is this component with place 'window'
// (OOsheeWindowPage.tsx), filling the window. ⧉ in the panel's header pops it out once.
//
// Look (Docs2/031): clicking the launcher turns it into a frosted-glass capsule, the ask box. Once there is a
// conversation, one sheet of glass grows up from the capsule with the chat inside; its top fades into the page.
// Your messages are accent-tinted bubbles, answers are plain Markdown that types in word by word. Mode, context,
// reasoning, RAG, Web and attachments sit behind the capsule's down-chevron. Styles: theme.css, "OO-shee glass".
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import OOsheeIcon, { type IconColours, type IconStyle } from './OOsheeIcon';
import Markdown from './Markdown';
import ChatHistory from './ChatHistory';
import { IconHistory } from '../icons';
import ProviderWheel, { providerCaption } from './ProviderWheel';
import ProposalCard, { type ProposalState } from './ProposalCard';
import ReviewReport from './ReviewReport';
import {
  ooshee, stateForStage, type ActivityState, type AskContext, type AskResult, type Conversation, type ConversationSummary,
  type Message, type ProvidersInfo, type Settings
} from './api';
import {
  forwardRequest, onActivity, onOOsheeRequest, openOOsheeWindow, rememberConversation, rememberedConversation, serveRequests, syncPanels,
  type EditorBridge, type OOsheeRequest
} from './bridge';
import { taskSuggestions, rememberInstruction } from './suggestions';
import { ATTACH_ACCEPT, AttachmentError, attachmentParts, readAttachment, type ChatAttachment } from '../chatAttachments';

const MODES: [string, string][] = [
  ['auto', 'Automatic'], ['general', 'General'], ['academic', 'Academic writing'], ['latex', 'LaTeX expert'], ['math', 'Mathematics'],
  ['research', 'Research'], ['citation', 'Citations'], ['proofreader', 'Proofreader'], ['reviewer', 'Project reviewer'],
  ['compile', 'Compilation debugger'], ['agent', 'Project agent']
];
const SCOPES: [string, string][] = [['auto', 'Context: automatic'], ['file', 'Context: selection & open file'], ['project', 'Context: whole project (agent)']];

type Geometry = { x: number; y: number; w: number; h: number };
const GEOMETRY_KEY = 'numenor-ooshee-panel-v1';

function loadGeometry(place: string): Geometry | null {
  try { return JSON.parse(localStorage.getItem(GEOMETRY_KEY) || '{}')[place] || null; } catch { return null; }
}
function saveGeometry(place: string, value: Geometry) {
  try {
    const all = JSON.parse(localStorage.getItem(GEOMETRY_KEY) || '{}');
    all[place] = value;
    localStorage.setItem(GEOMETRY_KEY, JSON.stringify(all));
  } catch { /* ignore */ }
}

/** Default height of the chat sheet: 560 px, at most 60% of the page. */
const defaultHeight = () => Math.min(560, Math.round(window.innerHeight * 0.6));
/** Answers type in at about 9 words a second. */
const WORDS_PER_SECOND = 9;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

type Pending = { id: string; question: string; stage: string; detail: string; controller: AbortController };

type Props = {
  projectId: string;
  bridge: EditorBridge | null;
  /** Where this OO-shee lives: the editor window, the PDF window, or its own window (filling it). */
  place: 'editor' | 'pdf' | 'window';
  /** Opens Settings → OO-shee (only in the editor). */
  onOpenSettings?: () => void;
  /** False when the project is shown to an invited person: OO-shee is the owner's. */
  enabled: boolean;
};

export default function OOshee({ projectId, bridge, place, onOpenSettings, enabled }: Props) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [providers, setProviders] = useState<ProvidersInfo | null>(null);
  const windowed = place === 'window';
  const [open, setOpen] = useState(windowed);
  const [minimised, setMinimised] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [geometry, setGeometry] = useState<Geometry | null>(() => loadGeometry(place));
  const [activity, setActivity] = useState<ActivityState>('idle');
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [mode, setMode] = useState('auto');
  const [scope, setScope] = useState('auto');
  const [web, setWeb] = useState(false);
  const [rag, setRag] = useState(true);
  const [reasoning, setReasoning] = useState('standard');
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState('');
  const [proposalStates, setProposalStates] = useState<Record<string, ProposalState>>({});
  const [review, setReview] = useState<{ reportId?: string; autoStart?: boolean } | null>(null);
  const [pdfContext, setPdfContext] = useState<AskContext['pdfSelection']>(null);
  const [hasSelection, setHasSelection] = useState(false);
  const [suggestion, setSuggestion] = useState('');
  const [showOptions, setShowOptions] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [typingId, setTypingId] = useState('');
  /** Message ids from before a request: the first new answer after it types in. */
  const typeFrom = useRef<Set<string> | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const activityTimer = useRef<number>(0);
  const sync = useRef<ReturnType<typeof syncPanels> | null>(null);

  const appearance = settings?.appearance;
  const visible = enabled && settings?.general?.enabled !== false
    && (windowed || (place === 'editor' ? appearance?.inEditor !== false : appearance?.inPdf !== false));
  /** The panel places hand everything to OO-shee's own window. */
  const toWindow = !windowed && appearance?.openIn === 'window';

  // ── Loading ──
  const loadSettings = useCallback(async () => {
    try {
      const { settings: next } = await ooshee.settings();
      setSettings(next);
      setReasoning((value) => value || next.providers?.reasoning || 'standard');
      setMode((value) => (value === 'auto' ? next.general?.mode || 'auto' : value));
      setWeb((value) => value && Boolean(next.web?.enabled));
      setRag(next.rag?.enabled !== false);
    } catch { /* OO-shee is owner-only; a guest gets 403 and sees nothing */ }
  }, []);
  const loadProviders = useCallback(async (refresh = false) => {
    try { setProviders(await ooshee.providers(refresh)); } catch { /* ignore */ }
  }, []);
  const loadConversation = useCallback(async (id: string) => {
    if (!id) { setConversation(null); return; }
    try {
      const { conversation: next } = await ooshee.conversation(projectId, id);
      if (!next) { setConversation(null); return; }
      setConversation(next);
      rememberConversation(projectId, next.id);
      const states: Record<string, ProposalState> = {};
      for (const message of next.messages) {
        const meta = message.meta as any;
        if (meta?.proposalStates) Object.assign(states, meta.proposalStates);
      }
      setProposalStates((current) => ({ ...states, ...current }));
    } catch { setConversation(null); }
  }, [projectId]);
  const loadHistory = useCallback(async () => {
    try {
      const { conversations } = await ooshee.conversations(projectId);
      setHistory(conversations);
      return conversations;
    } catch { return []; }
  }, [projectId]);

  useEffect(() => {
    if (!enabled) return;
    void loadSettings();
    void loadProviders();
    // Settings → OO-shee saved: reload.
    const onSaved = () => { void loadSettings(); void loadProviders(); };
    window.addEventListener('numenor-ooshee-settings', onSaved);
    return () => window.removeEventListener('numenor-ooshee-settings', onSaved);
  }, [enabled, loadSettings, loadProviders]);

  useEffect(() => {
    if (!enabled || !projectId) return;
    (async () => {
      const list = await loadHistory();
      // The editor starts with a new chat (earlier ones are in the history); the PDF window and OO-shee's own window
      // continue the chat that is open in the editor.
      if (place === 'editor') return;
      const remembered = rememberedConversation(projectId);
      if (list.some((item) => item.id === remembered)) await loadConversation(remembered);
    })();
  }, [enabled, projectId, place, loadHistory, loadConversation]);
  // OO-shee's own window closed: the next one starts a new chat.
  useEffect(() => {
    if (!windowed) return;
    const onHide = () => rememberConversation(projectId, '');
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [windowed, projectId]);

  // The other panel (editor ↔ PDF window) changed the conversation or is working.
  const conversationRef = useRef(conversation);
  conversationRef.current = conversation;
  useEffect(() => {
    if (!enabled || !projectId) return;
    const handle = syncPanels(projectId, {
      onConversation: (id) => { void loadConversation(id); void loadHistory(); },
      onChanged: (id) => { if (conversationRef.current?.id === id) void loadConversation(id); void loadHistory(); },
      onActivity: (state) => { if (!pendingRef.current) setActivity(state); }
    });
    sync.current = handle;
    return () => { handle.stop(); sync.current = null; };
  }, [enabled, projectId, loadConversation, loadHistory]);

  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  // An inline command in this window is working.
  useEffect(() => onActivity((state) => {
    if (pendingRef.current) return;
    window.clearTimeout(activityTimer.current);
    setActivity(state);
    if (state === 'done' || state === 'error') activityTimer.current = window.setTimeout(() => setActivity('idle'), state === 'done' ? 1400 : 4000);
  }), []);

  const showActivity = useCallback((state: ActivityState, detail = '') => {
    window.clearTimeout(activityTimer.current);
    setActivity(state);
    sync.current?.activity(state, detail);
    if (state === 'done' || state === 'error') {
      activityTimer.current = window.setTimeout(() => { setActivity('idle'); sync.current?.activity('idle'); }, state === 'done' ? 1400 : 4000);
    }
  }, []);

  // Scroll to the newest message.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [conversation?.messages.length, pending?.detail, open]);

  // The answer that arrived for this panel's own request types in. Decided during the render that first shows it,
  // so it never flashes in full first.
  if (typeFrom.current && conversation) {
    const before = typeFrom.current;
    const fresh = [...conversation.messages].reverse().find((m) => m.role === 'assistant' && !before.has(m.id) && !m.id.startsWith('local-'));
    if (fresh) {
      typeFrom.current = null;
      if (!reducedMotion() && typingId !== fresh.id) setTypingId(fresh.id);
    }
  }

  const onListScroll = () => {
    const list = listRef.current;
    if (list) setAtBottom(list.scrollHeight - list.scrollTop - list.clientHeight < 32);
  };
  const jumpToLatest = () => {
    const list = listRef.current;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  /** While an answer types in, keep the newest line in view unless the author scrolled up. */
  const followTyping = useCallback(() => {
    const list = listRef.current;
    if (list && list.scrollHeight - list.scrollTop - list.clientHeight < 80) list.scrollTop = list.scrollHeight;
  }, []);

  // Whether the editor has a selection (for the Replace buttons), checked when the panel is shown.
  useEffect(() => {
    if (!open || !bridge) return;
    let cancelled = false;
    const check = () => bridge.context().then((ctx) => { if (!cancelled) setHasSelection(Boolean(ctx.selection?.text)); }).catch(() => {});
    check();
    const timer = window.setInterval(check, 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [open, bridge]);

  // ── Asking ──
  const ensureConversation = useCallback(async () => {
    if (conversationRef.current) return conversationRef.current.id;
    const { conversation: created } = await ooshee.newConversation(projectId);
    setConversation(created);
    rememberConversation(projectId, created.id);
    sync.current?.conversation(created.id);
    return created.id;
  }, [projectId]);

  const activeProvider = providers?.active && providers.active !== 'auto' ? providers.active : '';

  const ask = useCallback(async (text: string, opts: { command?: string; pdf?: AskContext['pdfSelection'] } = {}) => {
    const question = text.trim();
    if ((!question && !attachments.length) || pendingRef.current) return;
    setError('');
    setInput('');
    setSuggestion('');
    rememberInstruction(question);
    const controller = new AbortController();
    const id = Math.random().toString(36).slice(2);
    typeFrom.current = new Set((conversationRef.current?.messages || []).map((m) => m.id));
    setPending({ id, question, stage: 'thinking', detail: 'Understanding the request', controller });
    showActivity('thinking');
    try {
      const conversationId = await ensureConversation();
      // The question shows right away; the server stores it with the answer.
      setConversation((current) => current && ({ ...current, messages: [...current.messages, { id: `local-${id}`, role: 'user', content: question, meta: { origin: opts.pdf ? 'pdf' : 'chat' } }] }));
      // Changes are proposed against the saved file, so what was just typed is saved first.
      await bridge?.save().catch(() => {});
      const ctx = bridge ? await bridge.context() : {};
      const pdfSelection = opts.pdf || pdfContext || null;
      const past = (conversationRef.current?.messages || []).filter((m) => !m.id.startsWith('local-')).slice(-8).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
      const result = await ooshee.ask({
        projectId, message: question || 'Look at the attached files.', command: opts.command || (scope === 'project' ? 'project' : undefined),
        mode, provider: activeProvider || undefined, reasoning,
        toggles: { rag, web, project: scope !== 'file' },
        history: past,
        attachments: attachmentParts(attachments),
        context: { ...ctx, pdfSelection },
        origin: pdfSelection ? 'pdf' : 'chat', conversationId
      }, (event) => {
        setPending((current) => current && current.id === id ? { ...current, stage: event.stage, detail: event.detail || '' } : current);
        showActivity(stateForStage(event.stage), event.detail);
      }, controller.signal);
      setAttachments([]);
      setPdfContext(null);
      await loadConversation(result.conversationId || conversationId);
      void loadHistory();
      sync.current?.changed(result.conversationId || conversationId);
      if (result.status === 'approval') showActivity('approval');
      else showActivity('done');
      await handleActions(result);
    } catch (err) {
      typeFrom.current = null;
      const message = err instanceof Error ? err.message : String(err);
      if (controller.signal.aborted) {
        setError('Stopped.');
        showActivity('idle');
      } else {
        setError(message);
        showActivity('error');
      }
      if (conversationRef.current) void loadConversation(conversationRef.current.id);
    } finally {
      setPending(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachments, bridge, projectId, mode, scope, web, rag, reasoning, activeProvider, pdfContext, ensureConversation, loadConversation, loadHistory, showActivity]);

  const askRef = useRef(ask);
  askRef.current = ask;

  /** Things an answer asks the page to do (start the review). Navigation and inserts wait for a click. */
  const handleActions = async (result: AskResult) => {
    for (const action of result.actions || []) {
      if (action.type === 'review') {
        if (settings?.general?.confirmProjectDone !== false && !window.confirm('Start the Project Completion Review? OO-shee checks every file; nothing is changed until you approve corrections.')) continue;
        setExpanded(true);
        setReview({ autoStart: true });
      }
    }
  };

  const decideApproval = async (message: Message, decision: 'allow' | 'allow-all' | 'deny') => {
    const runId = message.meta?.runId;
    if (!runId || pendingRef.current) return;
    const controller = new AbortController();
    const id = Math.random().toString(36).slice(2);
    typeFrom.current = new Set((conversationRef.current?.messages || []).map((m) => m.id));
    setPending({ id, question: '', stage: 'thinking', detail: decision === 'deny' ? 'Continuing without it' : 'Continuing', controller });
    showActivity('thinking');
    try {
      const result = await ooshee.continueRun(runId, decision, conversation?.id, projectId, (event) => {
        setPending((current) => current && current.id === id ? { ...current, stage: event.stage, detail: event.detail || '' } : current);
        showActivity(stateForStage(event.stage), event.detail);
      }, controller.signal);
      if (conversation) { await loadConversation(conversation.id); sync.current?.changed(conversation.id); }
      showActivity(result.status === 'approval' ? 'approval' : 'done');
      await handleActions(result);
    } catch (err) {
      typeFrom.current = null;
      setError(err instanceof Error ? err.message : String(err));
      showActivity('error');
    } finally { setPending(null); }
  };

  const setProposalState = (messageId: string) => (proposalId: string, state: ProposalState) => {
    setProposalStates((current) => {
      const next = { ...current, [proposalId]: state };
      if (conversation && !messageId.startsWith('local-')) {
        const mine = Object.fromEntries(Object.entries(next).filter(([key]) => conversation.messages.find((m) => m.id === messageId)?.meta?.proposals?.some((p) => p.id === key)));
        void ooshee.messageMeta(projectId, conversation.id, messageId, { proposalStates: mine }).then(() => sync.current?.changed(conversation.id)).catch(() => {});
      }
      return next;
    });
    if (state.status === 'applied') showActivity('done');
  };

  // Requests from the rest of the page: the PDF menu, inline commands ("Open in OO-shee"); in OO-shee's own window,
  // the same requests forwarded from the editor or the PDF window.
  const handleRequest = useCallback((request: OOsheeRequest) => {
    if (!visible) return;
    if (toWindow) {
      openOOsheeWindow(projectId);
      forwardRequest(projectId, request);
      return;
    }
    setOpen(true);
    setMinimised(false);
    if (request.result) {
      // An inline command's answer: keep it in the conversation.
      void (async () => {
        const conversationId = await ensureConversation();
        const result = request.result as AskResult;
        await fetch('/api/ooshee/conversations', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId, action: 'append', id: conversationId, messages: [
            { role: 'user', content: request.text, meta: { origin: 'inline', command: request.command } },
            { role: 'assistant', content: result.answer, meta: { ...result, origin: 'inline' } }
          ] })
        });
        await loadConversation(conversationId);
        sync.current?.changed(conversationId);
      })();
      return;
    }
    if (request.pdf) setPdfContext(request.pdf);
    if (request.send) void askRef.current(request.text, { command: request.command, pdf: request.pdf });
    else {
      if (request.text) setInput(request.text);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [visible, toWindow, ensureConversation, loadConversation, projectId]);
  useEffect(() => onOOsheeRequest(handleRequest), [handleRequest]);
  useEffect(() => (windowed && projectId ? serveRequests(projectId, handleRequest) : undefined), [windowed, projectId, handleRequest]);

  // ── Composer helpers ──
  const switchProvider = useCallback(async (id: string) => {
    try { setProviders(await ooshee.setActive(id)); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }, []);
  const stepProvider = (delta: number) => {
    const list = (providers?.providers || []).filter((item) => item.ready && !item.blocked && !item.hidden);
    if (!list.length) return;
    const current = activeProvider || providers?.resolved || '';
    const index = list.findIndex((item) => item.id === current);
    void switchProvider(list[(index + delta + list.length) % list.length].id);
  };

  const ac = settings?.autocomplete;
  useEffect(() => {
    if (!ac?.chatBox || !input.trim() || input.includes('\n')) { setSuggestion(''); return; }
    const timer = window.setTimeout(() => {
      const list = taskSuggestions(input, { max: 1, history: ac.history !== false });
      setSuggestion(list[0] && list[0].toLowerCase().startsWith(input.toLowerCase()) && list[0].length > input.length ? list[0].slice(input.length) : '');
    }, ac.delay ?? 120);
    return () => window.clearTimeout(timer);
  }, [input, ac]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(input);
    } else if (event.key === 'Tab' && suggestion) {
      event.preventDefault();
      setInput(input + suggestion);
      setSuggestion('');
    } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      stepProvider(event.key === 'ArrowUp' ? -1 : 1);
    } else if (event.key === 'Escape') {
      if (suggestion) setSuggestion('');
      else if (pending) pending.controller.abort();
    }
  };

  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      try {
        const item = await readAttachment(file);
        setAttachments((current) => [...current, item]);
      } catch (err) {
        setError(err instanceof AttachmentError ? err.message : `${file.name}: ${String(err)}`);
      }
    }
  };

  /** A new chat. It is stored with its first question, so no empty chats pile up in the history. */
  const newConversation = () => {
    setConversation(null);
    conversationRef.current = null;
    rememberConversation(projectId, '');
    setReview(null);
    setShowHistory(false);
    setError('');
    setPdfContext(null);
    window.setTimeout(() => inputRef.current?.focus(), 30);
  };
  /** Closing ends the chat: opening again starts a new one. While an answer is being written the chat stays. */
  const closePanel = () => {
    setOpen(false);
    setShowHistory(false);
    if (!pendingRef.current) newConversation();
  };
  const openHistory = () => { setReview(null); setShowHistory((value) => !value); void loadHistory(); };

  // ── Dragging and resizing ──
  // With no conversation only the capsule shows (no sheet). It sits where the bottom of the sheet will be, so the
  // saved geometry stays the sheet's: dragging the capsule moves that rectangle by its bottom edge.
  const empty = !windowed && !expanded && !minimised && !review && !showHistory && !error && !pending && !(conversation?.messages.length);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, select, input')) return;
    const box = panelRef.current?.getBoundingClientRect();
    if (!box) return;
    drag.current = { dx: event.clientX - box.left, dy: event.clientY - box.top };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current || !panelRef.current) return;
    const box = { width: panelRef.current.offsetWidth, height: panelRef.current.offsetHeight };
    const x = Math.max(0, Math.min(window.innerWidth - 120, event.clientX - drag.current.dx));
    const y = Math.max(0, Math.min(window.innerHeight - 40, event.clientY - drag.current.dy));
    if (empty) {
      const h = geometry?.h ?? defaultHeight();
      setGeometry({ x, y: y + box.height - h, w: geometry?.w ?? box.width, h });
    } else setGeometry({ x, y, w: box.width, h: box.height });
  };
  const onDragEnd = () => {
    if (drag.current && geometry) saveGeometry(place, geometry);
    drag.current = null;
  };
  // The panel's own size after the author resizes it (CSS resize handle).
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || expanded || minimised || empty || windowed) return;
    const observer = new ResizeObserver(() => {
      // offset* ignore the opening animation's scale; getBoundingClientRect would save a shrunken panel.
      const box = { left: panel.offsetLeft, top: panel.offsetTop, width: panel.offsetWidth, height: panel.offsetHeight };
      if (!box.width || !box.height) return;
      setGeometry((current) => {
        const next = { x: current?.x ?? box.left, y: current?.y ?? box.top, w: box.width, h: box.height };
        if (current && Math.abs(current.w - next.w) < 2 && Math.abs(current.h - next.h) < 2) return current;
        saveGeometry(place, next);
        return next;
      });
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [open, expanded, minimised, empty, windowed, place]);

  const caption = providers ? providerCaption(providers.providers, providers.active, providers.resolved) : { name: '…', model: '' };
  const insertCode = async (code: string, where: 'cursor' | 'replace-selection') => {
    if (!bridge) return;
    const ok = await bridge.insert(code, where).catch(() => false);
    if (!ok) setError(where === 'replace-selection' ? 'Select the text to replace in the editor first.' : 'Open a text file in the editor first.');
  };
  const codeActions = useMemo(() => bridge ? {
    onInsert: (code: string) => { void insertCode(code, 'cursor'); },
    onReplace: (code: string) => { void insertCode(code, 'replace-selection'); },
    canReplace: hasSelection
    // eslint-disable-next-line react-hooks/exhaustive-deps
  } : undefined, [bridge, hasSelection]);

  if (!visible || !appearance) return null;

  const position = appearance.position as string;
  const launcherStyle: React.CSSProperties = {
    opacity: appearance.opacity,
    [position.includes('top') ? 'top' : 'bottom']: place === 'pdf' ? 16 : 34,
    [position.includes('left') ? 'left' : 'right']: 18
  };
  const corner = `${position.includes('top') ? 'top' : 'bottom'} ${position.includes('left') ? 'left' : 'right'}`;
  // A saved place is kept inside the window (it may have been saved in a larger one).
  const fit = geometry && {
    ...geometry,
    x: Math.max(0, Math.min(geometry.x, window.innerWidth - Math.min(geometry.w, window.innerWidth))),
    y: Math.max(0, Math.min(geometry.y, window.innerHeight - Math.min(geometry.h, window.innerHeight)))
  };
  const panelStyle: React.CSSProperties = expanded || windowed ? {} : fit
    ? (empty
      ? { left: fit.x, bottom: Math.max(0, window.innerHeight - (fit.y + fit.h)), width: fit.w }
      : { left: fit.x, top: fit.y, width: fit.w, height: minimised ? undefined : fit.h })
    : { [position.includes('top') ? 'top' : 'bottom']: place === 'pdf' ? 16 : 34, [position.includes('left') ? 'left' : 'right']: 18 };
  if (!expanded && !windowed) panelStyle.transformOrigin = corner;

  const messages = conversation?.messages || [];
  const current = providers?.providers.find((item) => item.id === (activeProvider || providers.resolved));
  const optionsChanged = mode !== 'auto' || scope !== 'auto' || reasoning !== 'standard' || web || (settings?.rag?.enabled !== false && !rag);

  return (
    <>
      {!windowed && <button type="button" className={`oo-launcher${appearance.autoHide && !open && activity === 'idle' ? ' auto-hide' : ''}${open ? ' open' : ''}`}
        style={launcherStyle} tabIndex={open ? -1 : undefined}
        onClick={() => {
          if (toWindow) { openOOsheeWindow(projectId); return; }
          if (open) { closePanel(); return; }
          setOpen(true); setMinimised(false); window.setTimeout(() => inputRef.current?.focus(), 60);
        }}
        title={`OO-shee${activity !== 'idle' ? ` — ${activity}` : ''}`} aria-label="OO-shee assistant" aria-expanded={open}>
        <OOsheeIcon style={appearance.style as IconStyle} size={appearance.size} speed={appearance.speed} glow={appearance.glow}
          animations={appearance.animations} colours={appearance.colours as IconColours} state={pending ? stateForStage(pending.stage) : activity} />
      </button>}

      {open && !toWindow && (
        <div ref={panelRef} className={`oo-panel${windowed ? ' windowed' : ''}${expanded && !windowed ? ' expanded' : ''}${minimised ? ' minimised' : ''}${empty ? ' empty' : ''}`} style={panelStyle} role="dialog" aria-label="OO-shee">
          <div className="oo-head" onPointerDown={expanded || windowed ? undefined : onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd}>
            <OOsheeIcon style={appearance.style as IconStyle} size={22} speed={appearance.speed} glow={appearance.glow} animations={appearance.animations}
              colours={appearance.colours as IconColours} state={pending ? stateForStage(pending.stage) : activity} />
            <b className="oo-title">OO-shee</b>
            <button type="button" className="oo-conv-title" onClick={openHistory} title="Chat history">
              {conversation?.title || 'New chat'}
            </button>
            <span className="oo-spacer" />
            <button type="button" className="nm-icon-btn borderless" onClick={openHistory} title="Chat history" aria-label="Chat history" aria-pressed={showHistory}><IconHistory size={15} /></button>
            <button type="button" className="nm-icon-btn borderless" onClick={newConversation} disabled={Boolean(pending)} title="New chat" aria-label="New chat">＋</button>
            <button type="button" className="nm-icon-btn borderless" onClick={() => { setExpanded(true); setReview({}); }} title="Project is Done — review the whole project">✓</button>
            {onOpenSettings && <button type="button" className="nm-icon-btn borderless" onClick={onOpenSettings} title="Settings → OO-shee" aria-label="OO-shee settings">⚙</button>}
            {!windowed && <>
              <button type="button" className="nm-icon-btn borderless" onClick={() => { setOpen(false); openOOsheeWindow(projectId); }}
                title="Open in a separate window (to always use one: Settings → OO-shee → Appearance)" aria-label="Open in a separate window">⧉</button>
              <button type="button" className="nm-icon-btn borderless" onClick={() => setMinimised((value) => !value)} title={minimised ? 'Restore' : 'Minimise'} aria-label={minimised ? 'Restore' : 'Minimise'}>{minimised ? '▢' : '–'}</button>
              <button type="button" className="nm-icon-btn borderless" onClick={() => { setExpanded((value) => !value); setMinimised(false); }} title={expanded ? 'Compact' : 'Expand'} aria-label={expanded ? 'Compact' : 'Expand'}>{expanded ? '⤡' : '⤢'}</button>
            </>}
            <button type="button" className="nm-icon-btn borderless" onClick={() => (windowed ? window.close() : closePanel())} title="Close" aria-label="Close">✕</button>
          </div>

          {!minimised && (
            <div className={`oo-body${empty ? '' : ' has-chat'}`}>
              {!empty && <span className="oo-sheet-shadow" aria-hidden="true" />}
              {showHistory && (
                <ChatHistory items={history} current={conversation?.id || ''} busy={Boolean(pending)} onClose={() => setShowHistory(false)}
                  onOpen={(id) => { void loadConversation(id); sync.current?.conversation(id); setShowHistory(false); }}
                  onRename={async (item, title) => {
                    await ooshee.renameConversation(projectId, item.id, title).catch(() => {});
                    void loadHistory();
                    if (item.id === conversation?.id) void loadConversation(item.id);
                  }}
                  onDelete={async (item) => {
                    await ooshee.deleteConversation(projectId, item.id).catch(() => {});
                    if (item.id === conversation?.id) setConversation(null);
                    void loadHistory();
                  }} />
              )}

              {review ? (
                <ReviewReport projectId={projectId} bridge={bridge} provider={activeProvider} reportId={review.reportId} autoStart={review.autoStart}
                  onClose={() => setReview(null)} onActivity={(state, detail) => showActivity(state, detail)} />
              ) : empty || showHistory ? null : (
                <div className="oo-messages" ref={listRef} onScroll={onListScroll}>
                  {!messages.length && !pending && (
                    <div className="oo-welcome">
                      <p><b>Ask OO-shee about this project.</b> It reads the open file, your selection and — when needed — the rest of the project, the bibliography, the PDF and the LaTeX documentation.</p>
                      <ul>
                        <li>“Generate the mathematical formulation of multi-head attention.”</li>
                        <li>“Find references for LoRA, QLoRA and AdaLoRA.”</li>
                        <li>“Check all chapters for inconsistent terminology.”</li>
                        <li>“Project is Done” — a full review before submission.</li>
                      </ul>
                      <p className="muted">In a .tex file: <code>%%ai:</code>, <code>%%fix:</code>, <code>%%cite:</code>, <code>%%math:</code>… then Enter or {navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}+Enter.</p>
                    </div>
                  )}
                  {messages.map((message) => (
                    <MessageView key={message.id} message={message} projectId={projectId} bridge={bridge} codeActions={codeActions}
                      typing={message.id === typingId} onTyped={() => setTypingId('')} onTypeProgress={followTyping}
                      proposalStates={proposalStates} onProposalState={setProposalState(message.id)}
                      onApproval={(decision) => decideApproval(message, decision)} busy={Boolean(pending)} />
                  ))}
                  {pending && (
                    <div className="oo-msg assistant pending">
                      <div className="oo-stage"><span className={`oo-dot ${stateForStage(pending.stage)}`} />{pending.detail || 'Working…'}</div>
                    </div>
                  )}
                </div>
              )}

              {error && <div className="oo-error" role="alert">{error} <button type="button" className="oo-link" onClick={() => setError('')}>Dismiss</button></div>}

              {!review && (
                <div className="oo-composer">
                  {!empty && !atBottom && (
                    <button type="button" className="oo-jump" onClick={jumpToLatest} title="Jump to the latest message" aria-label="Jump to the latest message">
                      <Chevron />
                    </button>
                  )}
                  {(pdfContext || attachments.length > 0) && (
                    <div className="oo-chips">
                      {pdfContext && (
                        <span className="oo-chip">PDF p. {pdfContext.page}: “{pdfContext.text.slice(0, 60)}{pdfContext.text.length > 60 ? '…' : ''}”
                          <button type="button" className="oo-chip-x" onClick={() => setPdfContext(null)} aria-label="Remove">✕</button></span>
                      )}
                      {attachments.map((item) => (
                        <span key={item.id} className="oo-chip">
                          {item.thumb ? <img src={item.thumb} alt="" /> : '📎'} {item.name}
                          <button type="button" className="oo-chip-x" onClick={() => setAttachments((list) => list.filter((a) => a.id !== item.id))} aria-label={`Remove ${item.name}`}>✕</button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className={`oo-ask${dragOver ? ' drag-over' : ''}`}
                    onDragEnter={(event) => { if (event.dataTransfer.types.includes('Files')) setDragOver(true); }}
                    onDragOver={(event) => { event.preventDefault(); }}
                    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragOver(false); }}
                    onDrop={(event) => { event.preventDefault(); setDragOver(false); void addFiles(event.dataTransfer.files); }}>
                    <div className={`oo-wheel-wrap${current?.external ? ' external' : ''}`}>
                      <ProviderWheel providers={providers?.providers || []} active={providers?.active || 'auto'} resolved={providers?.resolved || ''}
                        onChange={(id) => { void switchProvider(id); }} disabled={Boolean(pending)} />
                    </div>
                    <div className="oo-input-wrap">
                      <textarea ref={inputRef} value={input} rows={1} placeholder="Ask OO-Shee" title="Enter sends, Shift+Enter starts a new line"
                        aria-label="Ask OO-shee" onChange={(event) => setInput(event.target.value)} onKeyDown={onKeyDown} />
                      {suggestion && <div className="oo-ghost" aria-hidden="true"><span>{input}</span>{suggestion}<kbd>Tab</kbd></div>}
                    </div>
                    {empty && history.some((item) => item.count > 0) && (
                      <button type="button" className="oo-chevron" onClick={openHistory} title="Chat history" aria-label="Chat history"><IconHistory size={14} /></button>
                    )}
                    <button type="button" className={`oo-chevron${showOptions ? ' on' : ''}${optionsChanged ? ' changed' : ''}`} onClick={() => setShowOptions((value) => !value)}
                      title={showOptions ? 'Hide the options' : 'Options: mode, context, reasoning, RAG, Web, attachments'} aria-expanded={showOptions} aria-label="Options">
                      <Chevron />
                    </button>
                    {pending ? (
                      <button type="button" className="oo-round oo-send stop" onClick={() => pending.controller.abort()} title="Stop (Esc)" aria-label="Stop">
                        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" /></svg>
                      </button>
                    ) : (
                      <button type="button" className="oo-round oo-send" onClick={() => ask(input)} disabled={!input.trim() && !attachments.length} title="Send (Enter)" aria-label="Send">
                        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 13V3.5M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </button>
                    )}
                  </div>
                  {showOptions && (
                    <div className="oo-options">
                      <div className="oo-toolbar">
                        <button type="button" className="oo-mini" onClick={() => fileRef.current?.click()} title="Attach files (pictures, PDFs, tables, text)">📎 Attach</button>
                        <select value={scope} onChange={(event) => setScope(event.target.value)} aria-label="Project context">
                          {SCOPES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                        </select>
                        <select value={mode} onChange={(event) => setMode(event.target.value)} aria-label="Mode">
                          {MODES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                        </select>
                        <select value={reasoning} onChange={(event) => setReasoning(event.target.value)} aria-label="Reasoning">
                          <option value="fast">Fast</option><option value="standard">Standard</option><option value="deep">Deep reasoning</option>
                        </select>
                        <label className={`oo-toggle${rag ? ' on' : ''}`} title="Adaptive RAG: search the project, bibliography, PDF and LaTeX documentation when it helps">
                          <input type="checkbox" checked={rag} disabled={settings?.rag?.enabled === false} onChange={(event) => setRag(event.target.checked)} /> RAG
                        </label>
                        <label className={`oo-toggle${web ? ' on' : ''}`}
                          title={settings?.web?.enabled ? 'Search the web for this question' : 'Web search is off — set it up in Settings → OO-shee → Web Search'}>
                          <input type="checkbox" checked={web} disabled={!settings?.web?.enabled || settings?.privacy?.localOnly} onChange={(event) => setWeb(event.target.checked)} /> Web
                        </label>
                      </div>
                      <div className="oo-provider-caption"><b>{caption.name}</b>{caption.model ? ` · ${caption.model}` : ''}
                        {current?.external ? <span className="oo-ext" title="Requests go to this provider over the internet"> · external</span> : <span className="oo-local"> · on this Mac</span>}
                      </div>
                    </div>
                  )}
                  <input ref={fileRef} type="file" multiple accept={ATTACH_ACCEPT} hidden onChange={(event) => { void addFiles(event.target.files); event.target.value = ''; }} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ── One message ──
function Chevron() {
  return <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/** Reveals an answer word by word (about 9 a second); a click shows the rest at once. */
function useTypewriter(text: string, active: boolean, onDone: () => void, onProgress: () => void) {
  const parts = useMemo(() => text.split(/(\s+)/), [text]);
  const [shown, setShown] = useState(active ? 0 : parts.length);
  const done = useRef(onDone); done.current = onDone;
  const progress = useRef(onProgress); progress.current = onProgress;
  useEffect(() => {
    if (!active) { setShown(parts.length); return; }
    setShown(0);
    const timer = window.setInterval(() => {
      setShown((count) => {
        // One word plus the space after it per tick.
        const next = Math.min(parts.length, count + 2);
        if (next >= parts.length) { window.clearInterval(timer); window.setTimeout(() => done.current(), 0); }
        return next;
      });
    }, 1000 / WORDS_PER_SECOND);
    return () => window.clearInterval(timer);
  }, [active, parts]);
  useEffect(() => { if (active) progress.current(); }, [shown, active]);
  const finish = () => { setShown(parts.length); done.current(); };
  return { text: shown >= parts.length ? text : parts.slice(0, shown).join(''), typing: active && shown < parts.length, finish };
}

type MessageProps = {
  message: Message; projectId: string; bridge: EditorBridge | null; busy: boolean;
  typing?: boolean; onTyped?: () => void; onTypeProgress?: () => void;
  codeActions?: { onInsert: (code: string) => void; onReplace: (code: string) => void; canReplace: boolean };
  proposalStates: Record<string, ProposalState>;
  onProposalState: (id: string, state: ProposalState) => void;
  onApproval: (decision: 'allow' | 'allow-all' | 'deny') => void;
};

function MessageView({ message, projectId, bridge, codeActions, proposalStates, onProposalState, onApproval, busy, typing = false, onTyped, onTypeProgress }: MessageProps) {
  const meta = message.meta || {};
  const typed = useTypewriter(message.role === 'assistant' ? message.content : '', typing, onTyped || (() => {}), onTypeProgress || (() => {}));
  if (message.role === 'user') {
    return (
      <div className="oo-msg user">
        {meta.origin === 'pdf' && <span className="oo-tag">PDF</span>}
        {meta.origin === 'inline' && <span className="oo-tag">{meta.command ? `%%${meta.command}` : 'inline'}</span>}
        <div className="oo-user-text">{message.content}</div>
        {meta.attachments?.length ? <div className="muted">📎 {meta.attachments.join(', ')}</div> : null}
      </div>
    );
  }
  const sources = meta.sources || [];
  const waiting = meta.status === 'approval';
  return (
    <div className={`oo-msg assistant${typed.typing ? ' typing' : ''}`} onClick={typed.typing ? typed.finish : undefined}
      title={typed.typing ? 'Click to show the whole answer' : undefined}>
      <Markdown text={typed.text} actions={codeActions} />
      {!typed.typing && <>
      {meta.warnings?.length ? <div className="oo-warnings">{meta.warnings.map((warning, index) => <div key={index} className="oo-warn">⚠ {warning}</div>)}</div> : null}
      {waiting && meta.approval && (
        <div className="oo-approval">
          <div><b>OO-shee asks:</b> {meta.approval.reason}</div>
          <div className="oo-row">
            <button type="button" className="btn nm-primary" disabled={busy} onClick={() => onApproval('allow')}>Allow once</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => onApproval('allow-all')}>Allow for this request</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => onApproval('deny')}>Deny</button>
          </div>
        </div>
      )}
      {meta.status === 'allowed' && <div className="muted oo-small">Allowed.</div>}
      {meta.status === 'denied' && <div className="muted oo-small">Denied.</div>}
      {(meta.proposals || []).map((proposal) => (
        <ProposalCard key={proposal.id} projectId={projectId} proposal={proposal} bridge={bridge} state={proposalStates[proposal.id]} onState={onProposalState} />
      ))}
      {(meta.actions || []).map((action, index) => {
        if (action.type === 'open') return <button key={index} type="button" className="oo-action" onClick={() => bridge?.openFile(action.file, action.line)}>→ {action.file}{action.line ? `:${action.line}` : ''}</button>;
        if (action.type === 'pdf') return <button key={index} type="button" className="oo-action" onClick={() => bridge?.showPdfPage(action.page)}>→ PDF page {action.page}</button>;
        if (action.type === 'insert') return (
          <div key={index} className="oo-insert">
            <div className="muted">{action.explanation || 'LaTeX to insert'}</div>
            <pre>{action.latex}</pre>
            <button type="button" className="btn ghost" onClick={() => bridge?.insert(action.latex, action.where === 'after-line' ? (action.line ? { afterLine: action.line } : 'below-selection') : action.where)}>
              {action.where === 'replace-selection' ? 'Replace the selection' : 'Insert'}
            </button>
          </div>
        );
        if (action.type === 'compiled') return <div key={index} className="muted oo-small">Compiled: {action.ok ? 'OK' : 'with errors'}.</div>;
        return null;
      })}
      {meta.steps?.length ? (
        <details className="oo-steps">
          <summary>{meta.steps.length} step{meta.steps.length === 1 ? '' : 's'} (tools used)</summary>
          {meta.steps.map((step, index) => (
            <div key={index} className={`oo-step${step.ok ? '' : ' failed'}`}><code>{step.tool}</code> {step.thought}</div>
          ))}
        </details>
      ) : null}
      {sources.length ? (
        <details className="oo-sources">
          <summary>{sources.length} source{sources.length === 1 ? '' : 's'}</summary>
          {sources.map((source, index) => (
            <div key={index} className="oo-source">
              {source.id && <span className="oo-source-id">{source.id}</span>}
              {source.url ? <a href={source.url} target="_blank" rel="noreferrer noopener">{source.title || source.url}</a>
                : source.file ? <button type="button" className="oo-link" onClick={() => bridge?.openFile(source.file!, source.line)}>{source.title || source.file}</button>
                : <span>{source.title}</span>}
              {source.detail && <span className="muted"> · {source.detail}</span>}
              {source.license && <span className="muted"> · {source.license}</span>}
            </div>
          ))}
        </details>
      ) : null}
      <div className="oo-meta">
        {meta.providerLabel && <span>{meta.providerLabel}{meta.model && meta.model !== 'default' ? ` · ${meta.model}` : ''}</span>}
        {meta.mode && <span> · {meta.mode}</span>}
        {meta.disclosure && <span className="oo-ext" title={`Sent: ${meta.disclosure.sent.join(', ')}`}> · sent to {meta.disclosure.to}: {meta.disclosure.sent.join(', ')}</span>}
      </div>
      </>}
    </div>
  );
}
