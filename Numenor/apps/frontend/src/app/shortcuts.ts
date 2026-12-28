// Settings → Shortcuts: the editor's keyboard shortcuts that can be changed. Keys use CodeMirror's names
// ("Mod-Shift-i": Mod = Cmd on a Mac, Ctrl elsewhere); '' = no shortcut. Stored per browser in localStorage.
// EditorPage puts them in a keymap compartment (Prec.highest) and reconfigures it when they change.

export type ShortcutId = 'save' | 'toggleComment' | 'forwardSync' | 'commentMenu' | 'askAgent' | 'askChat' | 'askGpt' | 'askAI' | 'oosheeRun' | 'oosheeOpen';
export type Shortcuts = Record<ShortcutId, string>;

import type { ChatTrigger } from '../latex/chatPrefixes';

/** `prefix`: the chat prefix the shortcut types (shown next to the label, as set in Settings → Comments). */
export const SHORTCUTS: { id: ShortcutId; label: string; note: string; key: string; prefix?: ChatTrigger }[] = [
  { id: 'commentMenu', label: 'Comment rules', key: 'Mod-.',
    note: 'Starts a %% comment at the cursor (or on a new line below) and lists the comment rules: chat prefixes, headings and the %%% note.' },
  { id: 'askAgent', label: 'Ask the agent (Claude Code)', key: 'Mod-i', prefix: 'ai',
    note: 'Starts an agent question line (Claude Code) — type the question and press Enter.' },
  { id: 'askChat', label: 'Ask the chatbot', key: '', prefix: 'chat',
    note: 'Starts a chatbot question line (the model set in AI & Models).' },
  { id: 'askGpt', label: 'Ask ChatGPT (Codex)', key: '', prefix: 'chatgpt',
    note: 'Starts a ChatGPT (Codex) question line.' },
  { id: 'askAI', label: 'Ask AI on the selected text', key: 'Mod-Shift-i',
    note: 'Opens the Ask AI window for the selected text (rewrite, then copy or replace). Also in the right-click menu.' },
  { id: 'oosheeRun', label: 'Run the OO-shee command', key: 'Mod-Enter',
    note: 'On a %%fix:, %%cite:, %%ai … line: asks OO-shee (Enter at the end of the line does the same). Commands never run while you type.' },
  { id: 'oosheeOpen', label: 'Open OO-shee', key: '', note: 'Opens the OO-shee chat.' },
  { id: 'save', label: 'Save and compile', key: 'Mod-s', note: 'Saves the open file, then compiles the PDF.' },
  { id: 'toggleComment', label: 'Comment / uncomment lines', key: 'Mod-/', note: 'Adds or removes % at the start of the selected lines.' },
  { id: 'forwardSync', label: 'Show the cursor in the PDF', key: 'Mod-Shift-j', note: 'SyncTeX: jumps the PDF to the cursor’s position.' }
];

export const DEFAULT_SHORTCUTS = Object.fromEntries(SHORTCUTS.map((item) => [item.id, item.key])) as Shortcuts;

/** Fixed shortcuts, listed on the page so a new shortcut doesn't silently replace one of them. */
export const FIXED_SHORTCUTS: [string, string][] = [
  ['Mod-f', 'Find (in the editor or the PDF, whichever was clicked last)'],
  ['Mod-z', 'Undo'],
  ['Mod-Shift-z', 'Redo'],
  ['Mod-Space', 'AI suggestion (also Alt-/)'],
  ['Mod-=', 'Larger editor text (Mod-- smaller, Mod-0 normal)'],
  ['Enter', 'At the end of a chat question line: send the question'],
  ['Shift-Enter', 'On a chat line: a normal new line']
];

const STORAGE_KEY = 'numenor-shortcuts-v1';

export function loadShortcuts(): Shortcuts {
  const result = { ...DEFAULT_SHORTCUTS };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') as Partial<Shortcuts> | null;
    if (stored) {
      for (const item of SHORTCUTS) {
        if (typeof stored[item.id] === 'string') result[item.id] = stored[item.id] as string;
      }
    }
  } catch {}
  return result;
}

export function saveShortcuts(shortcuts: Shortcuts) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(shortcuts)); } catch {}
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const codeNames: Record<string, string> = {
  Period: '.', Comma: ',', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', Space: 'Space', Enter: 'Enter', Tab: 'Tab',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight'
};

/** The CodeMirror key name for a key press, or null for a lone modifier / a key without Cmd, Ctrl or Alt. */
export function keyFromEvent(event: Pick<KeyboardEvent, 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): string | null {
  const code = event.code;
  let base = '';
  if (/^Key[A-Z]$/.test(code)) base = code.slice(3).toLowerCase();
  else if (/^Digit\d$/.test(code)) base = code.slice(5);
  else if (/^F\d{1,2}$/.test(code)) base = code;
  else if (codeNames[code]) base = codeNames[code];
  if (!base) return null;
  const mods: string[] = [];
  if (isMac) {
    if (event.metaKey) mods.push('Mod');
    if (event.ctrlKey) mods.push('Ctrl');
  } else {
    if (event.ctrlKey) mods.push('Mod');
    if (event.metaKey) mods.push('Meta');
  }
  if (event.altKey) mods.push('Alt');
  if (event.shiftKey) mods.push('Shift');
  const hasCommand = mods.some((mod) => mod !== 'Shift');
  if (!hasCommand && !/^F\d/.test(base)) return null;
  return [...mods, base].join('-');
}

/** True when a key press is the shortcut `key`, for places outside the text editor (which has its own keymap).
 *  A letter counts as typed, so it also works on layouts such as Dvorak. */
export function matchesShortcut(event: KeyboardEvent, key: string) {
  const code = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code;
  const { metaKey, ctrlKey, altKey, shiftKey } = event;
  return sameKey(keyFromEvent({ code, metaKey, ctrlKey, altKey, shiftKey }) ?? '', key);
}

/** "Mod-Shift-i" → "⌘⇧I" on a Mac, "Ctrl+Shift+I" elsewhere. */
export function formatKey(key: string) {
  if (!key) return '';
  const parts = key.split(/-(?!$)/);
  const base = parts.pop() || '';
  const shown = base.length === 1 ? base.toUpperCase() : base;
  if (isMac) {
    const symbols: Record<string, string> = { Mod: '⌘', Cmd: '⌘', Meta: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
    const order = ['Ctrl', 'Alt', 'Shift', 'Mod', 'Cmd', 'Meta'];
    return parts.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((part) => symbols[part] ?? part).join('') + shown;
  }
  const names: Record<string, string> = { Mod: 'Ctrl', Meta: 'Win', Alt: 'Alt', Shift: 'Shift', Ctrl: 'Ctrl' };
  return [...parts.map((part) => names[part] ?? part), shown].join('+');
}

/** Normalised form for comparing two key names ("Shift-Mod-i" equals "Mod-Shift-i"). */
export function sameKey(a: string, b: string) {
  const norm = (key: string) => {
    const parts = key.split(/-(?!$)/);
    const base = (parts.pop() || '').toLowerCase();
    return [...parts.sort(), base].join('-');
  };
  return Boolean(a && b) && norm(a) === norm(b);
}
