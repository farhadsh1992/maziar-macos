// OO-shee inline commands in a .tex file (spec §5–§6). A command is a LaTeX comment, so the document still compiles:
//
//   %%fix: Correct grammar and LaTeX errors in this section.
//   %%rewrite: Rewrite the paragraph below in academic English.
//   %%cite: Find references for LoRA, QLoRA and AdaLoRA.
//   %%ai generate a table comparing the methods          ← %%ai also works without the colon
//
// Commands: OOSHEE_COMMANDS in app/ooshee/suggestions.ts. They run only when asked — Enter at the end of the
// command line, the Run shortcut (Settings → Shortcuts, default Mod-Enter) or the ▶ button that shows on the line —
// never while typing. %%ai:, %%?: and %%gpt: (the old inline chat) go to OO-shee too, unless that is turned off in
// Settings → OO-shee → Commands; then the inline chat (inlineChat.ts) answers them as before.
//
// The answer comes back as comment lines ("%%fix> …"). A correction of the text below the command is offered with
// the inline chat's Yes / No buttons; LaTeX to add gets a box with Insert below / Replace selection / Open in OO-shee.
// EditorPage does the asking (runOOsheeInline); this file finds the commands, draws them and keeps the result boxes.
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { Facet, Prec, RangeSetBuilder, StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { OOSHEE_COMMANDS, contextTasks, taskSuggestions, type EditingContext } from '../app/ooshee/suggestions';
import { chatQuestion, setExtraChatLines } from './inlineChat';


// ── Which commands are on (Settings → OO-shee → Commands), set by the editor once the settings are loaded. ──
export type InlineConfig = {
  enabled: boolean; routeAi: boolean; routeChat: boolean; routeGpt: boolean; disabled: string[];
  insertMode: 'ask' | 'below' | 'panel';
  autocomplete: { commands: boolean; tasks: boolean; contextual: boolean; ghost: boolean; history: boolean; delay: number; max: number };
};
let config: InlineConfig = {
  enabled: false, routeAi: true, routeChat: true, routeGpt: true, disabled: [], insertMode: 'ask',
  autocomplete: { commands: true, tasks: true, contextual: true, ghost: true, history: true, delay: 120, max: 8 }
};
let configVersion = 1;
export function setInlineConfig(next: InlineConfig) { config = next; configVersion++; }
export function inlineConfig() { return config; }

const NAMES = OOSHEE_COMMANDS.map((item) => item.name);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMMAND_RE = new RegExp(`^(\\s*)%%(${NAMES.map(escape).sort((a, b) => b.length - a.length).join('|')})(:|\\s(?=\\S))\\s*(.*)$`, 'i');
const ANSWER_RE = new RegExp(`^\\s*%%(${NAMES.map(escape).join('|')})>`, 'i');

export type InlineCommand = { command: string; text: string; marker: string; indent: string; routedChat: boolean };

/** The OO-shee command on this line, if it is one (and turned on). */
export function oosheeCommand(lineText: string): InlineCommand | null {
  if (!config.enabled) return null;
  const m = COMMAND_RE.exec(lineText);
  if (!m) return null;
  const command = m[2].toLowerCase();
  // %%? only with a colon (a "%%?" alone is just a comment).
  if (command === '?' && m[3] !== ':') return null;
  if (config.disabled.includes(command)) return null;
  // The old inline-chat prefixes (%%ai:, %%?:, %%gpt:) go to OO-shee only when routed there.
  const chat = chatQuestion(lineText);
  if (chat) {
    const routed = chat.trigger === 'ai' ? config.routeAi : chat.trigger === 'chat' ? config.routeChat : config.routeGpt;
    if (!routed) return null;
    const name = chat.trigger === 'ai' ? 'ai' : chat.trigger === 'chat' ? '?' : 'gpt';
    return { command: name, text: chat.text, marker: chat.answer, indent: m[1], routedChat: true };
  }
  return { command, text: m[4].trim(), marker: `%%${command}>`, indent: m[1], routedChat: false };
}

const isAnswerLine = (text: string) => ANSWER_RE.test(text);
setExtraChatLines((text) => Boolean(oosheeCommand(text)), (text) => config.enabled && isAnswerLine(text));

/** The command line and the answer lines below it (from..to line numbers). */
export function commandBlock(state: EditorState, lineNumber: number) {
  let last = lineNumber;
  while (last < state.doc.lines && isAnswerLine(state.doc.line(last + 1).text)) last++;
  return { first: lineNumber, last };
}

const HEADING = /^\s*\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*[[{]/;
const LEVEL: Record<string, number> = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };

/**
 * The text a command works on: the selection; else, for fix / review / summarize, the rest of the section below the
 * command; for rewrite / explain / translate (and a plain %%ai / %%? that says "below"/"this paragraph"), the
 * paragraph below. Never the command or its answer lines.
 */
export function commandTarget(state: EditorState, lineNumber: number, command: string, text: string) {
  const sel = state.selection.main;
  const block = commandBlock(state, lineNumber);
  if (!sel.empty) {
    const fromLine = state.doc.lineAt(sel.from).number;
    const toLine = state.doc.lineAt(sel.to).number;
    if (toLine < block.first || fromLine > block.last) return { text: state.sliceDoc(sel.from, sel.to), fromLine, toLine, from: sel.from, to: sel.to };
  }
  const below = block.last + 1;
  if (below > state.doc.lines) return null;
  const wantsSection = ['fix', 'review', 'summarize'].includes(command) || /\b(this|the) (section|chapter)\b/i.test(text);
  const wantsParagraph = ['rewrite', 'explain', 'translate'].includes(command) || /\b(below|this paragraph|the paragraph)\b/i.test(text);
  if (wantsSection) {
    // From below the command to the next heading of the same or a higher level than the section it is in.
    let level = 9;
    for (let n = lineNumber; n >= 1; n--) {
      const m = HEADING.exec(state.doc.line(n).text);
      if (m) { level = LEVEL[m[1]]; break; }
    }
    let end = state.doc.lines;
    for (let n = below; n <= state.doc.lines; n++) {
      const m = HEADING.exec(state.doc.line(n).text);
      if (m && LEVEL[m[1]] <= level) { end = n - 1; break; }
      if (/^\s*\\end\{document\}/.test(state.doc.line(n).text)) { end = n - 1; break; }
    }
    while (end > below && !state.doc.line(end).text.trim()) end--;
    if (end < below) return null;
    const from = state.doc.line(below).from;
    const to = state.doc.line(end).to;
    return { text: state.sliceDoc(from, to), fromLine: below, toLine: end, from, to };
  }
  if (wantsParagraph) {
    let start = below;
    while (start <= state.doc.lines && !state.doc.line(start).text.trim()) start++;
    if (start > state.doc.lines) return null;
    let end = start;
    while (end + 1 <= state.doc.lines && state.doc.line(end + 1).text.trim() && !HEADING.test(state.doc.line(end + 1).text)) end++;
    const from = state.doc.line(start).from;
    const to = state.doc.line(end).to;
    return { text: state.sliceDoc(from, to), fromLine: start, toLine: end, from, to };
  }
  return null;
}

/** Where the cursor is, for context-aware suggestions. */
export function editingContext(state: EditorState, pos: number, hasCompileErrors: boolean): EditingContext {
  const before = state.sliceDoc(Math.max(0, pos - 4000), pos);
  const open = (env: RegExp) => {
    const begins = [...before.matchAll(new RegExp(`\\\\begin\\{(${env.source})\\}`, 'g'))].length;
    const ends = [...before.matchAll(new RegExp(`\\\\end\\{(${env.source})\\}`, 'g'))].length;
    return begins > ends;
  };
  let section = '';
  for (let n = state.doc.lineAt(pos).number; n >= 1; n--) {
    const m = /\\(?:chapter|section|subsection)\*?\s*\{([^}]*)\}/.exec(state.doc.line(n).text);
    if (m) { section = m[1].trim(); break; }
  }
  return {
    inMath: open(/equation\*?|align\*?|gather\*?|multline\*?/) || (before.split('$$').length % 2 === 0),
    inTable: open(/table\*?|tabular\*?|tabularx/), inFigure: open(/figure\*?/),
    hasCompileErrors, section: section.slice(0, 60), selection: !state.selection.main.empty
  };
}

// ── Autocomplete: "%%" lists the commands; after "%%cmd:" the tasks. ──
let compileErrorsKnown = false;
export function setCompileErrorsKnown(value: boolean) { compileErrorsKnown = value; }

export function commandOptions(): Completion[] {
  if (!config.enabled || !config.autocomplete.commands) return [];
  return OOSHEE_COMMANDS.filter((item) => !config.disabled.includes(item.name)).map((item, index) => ({
    label: `%%${item.name}:`, detail: `OO-shee · ${item.detail}`, apply: `%%${item.name}: `, type: 'function', boost: 6 - index * 0.01,
    info: `${item.detail}. Type the instruction, then press Enter at the end of the line (or the Run shortcut). Nothing runs while you type.`
  }));
}

export function taskCompletions(context: CompletionContext): CompletionResult | null {
  if (!config.enabled || !config.autocomplete.tasks) return null;
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const m = /^(\s*%%([a-z?]+)(?::|\s))\s*(.*)$/i.exec(before);
  if (!m) return null;
  const command = oosheeCommand(line.text)?.command;
  if (!command) return null;
  const typed = m[3];
  if (!typed && !context.explicit) {
    // Right after "%%cmd: ": context tasks only (the menu would get in the way otherwise).
    if (!config.autocomplete.contextual) return null;
  }
  const ctx = config.autocomplete.contextual ? editingContext(context.state, line.from, compileErrorsKnown) : undefined;
  const list = taskSuggestions(typed, { command, context: ctx, max: config.autocomplete.max, history: config.autocomplete.history });
  if (!list.length) return null;
  const from = line.from + m[1].length + (before.slice(m[1].length).length - before.slice(m[1].length).trimStart().length);
  return { from, options: list.map((task, index) => ({ label: task, type: 'text', boost: -index, detail: ctx && contextTasks(ctx).includes(task) ? 'here' : undefined })), validFor: /^[^\n]*$/ };
}

// ── Ghost text: the best task completion, shown greyed after the cursor; Tab takes it. ──
const setGhost = StateEffect.define<{ pos: number; text: string } | null>();
const ghostField = StateField.define<{ pos: number; text: string } | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setGhost)) return effect.value;
    if (tr.docChanged || tr.selection) return null;
    return value;
  }
});
class GhostWidget extends WidgetType {
  constructor(readonly text: string) { super(); }
  eq(other: GhostWidget) { return other.text === this.text; }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-oo-ghost';
    span.textContent = this.text;
    return span;
  }
}
const ghostDecorations = EditorView.decorations.compute([ghostField], (state) => {
  const ghost = state.field(ghostField);
  if (!ghost) return Decoration.none;
  return Decoration.set([Decoration.widget({ widget: new GhostWidget(ghost.text), side: 1 }).range(ghost.pos)]);
});
const ghostPlugin = ViewPlugin.fromClass(class {
  timer = 0;
  constructor(readonly view: EditorView) {}
  update(update: ViewUpdate) {
    if (!update.docChanged) return;
    window.clearTimeout(this.timer);
    if (!config.enabled || !config.autocomplete.ghost) return;
    const view = update.view;
    this.timer = window.setTimeout(() => {
      const sel = view.state.selection.main;
      if (!sel.empty) return;
      const line = view.state.doc.lineAt(sel.head);
      if (sel.head !== line.to) return;
      const cmd = oosheeCommand(line.text);
      if (!cmd || cmd.text.length < 2) return;
      const ctx = config.autocomplete.contextual ? editingContext(view.state, line.from, compileErrorsKnown) : undefined;
      const best = taskSuggestions(cmd.text, { command: cmd.command, context: ctx, max: 1, history: config.autocomplete.history })[0];
      if (!best || !best.toLowerCase().startsWith(cmd.text.toLowerCase()) || best.length <= cmd.text.length) return;
      view.dispatch({ effects: setGhost.of({ pos: sel.head, text: best.slice(cmd.text.length) }) });
    }, Math.max(60, config.autocomplete.delay));
  }
  destroy() { window.clearTimeout(this.timer); }
});
function acceptGhost(view: EditorView) {
  const ghost = view.state.field(ghostField, false);
  if (!ghost) return false;
  view.dispatch({ changes: { from: ghost.pos, insert: ghost.text }, selection: { anchor: ghost.pos + ghost.text.length }, effects: setGhost.of(null) });
  return true;
}
function dropGhost(view: EditorView) {
  if (!view.state.field(ghostField, false)) return false;
  view.dispatch({ effects: setGhost.of(null) });
  return true;
}

// ── Command lines: highlighted, with a ▶ Run button while the cursor is on them. ──
type Run = (view: EditorView, lineNumber: number) => boolean;
const runFacet = Facet.define<Run, Run>({ combine: (values) => values[0] ?? (() => false) });
const commandMark = Decoration.line({ class: 'cm-nm-chat-line cm-oo-command' });
const answerMark = Decoration.line({ class: 'cm-nm-chat-answer' });
let runKeyLabel = '⌘↩';
export function setRunKeyLabel(label: string) { runKeyLabel = label; }

class RunWidget extends WidgetType {
  constructor(readonly line: number) { super(); }
  eq(other: RunWidget) { return other.line === this.line; }
  toDOM(view: EditorView) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-oo-run';
    button.textContent = `▶ Run${runKeyLabel ? ` ${runKeyLabel}` : ''}`;
    button.title = 'Ask OO-shee (nothing runs until you click or press the shortcut)';
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      view.state.facet(runFacet)(view, this.line);
    });
    return button;
  }
  ignoreEvent() { return true; }
}

function lineDecorations(view: EditorView) {
  const builder = new RangeSetBuilder<Decoration>();
  if (!config.enabled) return builder.finish();
  const cursorLine = view.state.doc.lineAt(view.state.selection.main.head).number;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      if (line.text.includes('%%')) {
        const cmd = oosheeCommand(line.text);
        if (cmd && !cmd.routedChat) builder.add(line.from, line.from, commandMark);
        else if (!cmd && isAnswerLine(line.text)) builder.add(line.from, line.from, answerMark);
        if (cmd && line.number === cursorLine && cmd.text && !view.state.readOnly) {
          builder.add(line.to, line.to, Decoration.widget({ widget: new RunWidget(line.number), side: 2 }));
        }
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}
const commandHighlight = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  version = configVersion;
  constructor(view: EditorView) { this.decorations = lineDecorations(view); }
  update(update: ViewUpdate) {
    const changed = this.version !== configVersion;
    this.version = configVersion;
    if (changed || update.docChanged || update.viewportChanged || update.selectionSet) this.decorations = lineDecorations(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });

// ── Result boxes: LaTeX from a command, waiting for Insert below / Replace selection / Open in OO-shee / Dismiss. ──
/** `replaceText`: the text Replace swaps for the code (the selection or the paragraph the command was about). */
export type InlineResult = { id: string; code: string; replaceText?: string; note?: string };
const addResult = StateEffect.define<InlineResult>();
const dropResult = StateEffect.define<string>();
const results = StateField.define<Map<string, InlineResult>>({
  create: () => new Map(),
  update(value, tr) {
    let next = value;
    for (const effect of tr.effects) {
      if (effect.is(addResult)) { next = new Map(next); next.set(effect.value.id, effect.value); }
      if (effect.is(dropResult) && next.has(effect.value)) { next = new Map(next); next.delete(effect.value); }
    }
    return next;
  }
});
export const resultMarker = (id: string) => `(#${id})`;

export type ResultAction = 'insert' | 'replace' | 'panel' | 'dismiss';
type DecideResult = (view: EditorView, id: string, action: ResultAction) => void;
const decideResultFacet = Facet.define<DecideResult, DecideResult>({ combine: (values) => values[0] ?? (() => {}) });

class ResultWidget extends WidgetType {
  constructor(readonly result: InlineResult) { super(); }
  eq(other: ResultWidget) { return other.result === this.result; }
  toDOM(view: EditorView) {
    const box = document.createElement('div');
    box.className = 'cm-nm-chat-proposal cm-oo-result';
    const pre = document.createElement('pre');
    pre.className = 'cm-oo-result-code';
    pre.textContent = this.result.code.length > 4000 ? `${this.result.code.slice(0, 4000)}\n…` : this.result.code;
    const bar = document.createElement('div');
    bar.className = 'cm-nm-chat-proposal-bar';
    const label = document.createElement('span');
    label.textContent = this.result.note || 'OO-shee’s LaTeX:';
    bar.append(label);
    const button = (text: string, action: ResultAction, primary = false, disabled = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = primary ? 'btn' : 'btn ghost';
      b.textContent = text;
      b.disabled = disabled;
      b.addEventListener('mousedown', (event) => event.preventDefault());
      b.addEventListener('click', (event) => { event.preventDefault(); view.state.facet(decideResultFacet)(view, this.result.id, action); });
      bar.append(b);
    };
    button('Insert below', 'insert', true);
    if (this.result.replaceText) button('Replace the text', 'replace');
    button('Open in OO-shee', 'panel');
    button('Dismiss', 'dismiss');
    box.append(pre, bar);
    return box;
  }
  ignoreEvent() { return true; }
}
const resultWidgets = EditorView.decorations.compute(['doc', results], (state) => {
  const pending = state.field(results);
  if (!pending.size) return Decoration.none;
  const text = state.doc.toString();
  const ranges = [];
  for (const [id, result] of pending) {
    const at = text.indexOf(resultMarker(id));
    if (at < 0) continue;
    ranges.push(Decoration.widget({ widget: new ResultWidget(result), block: true, side: 1 }).range(state.doc.lineAt(at).to));
  }
  return Decoration.set(ranges, true);
});

export function showResult(result: InlineResult) { return addResult.of(result); }
export function getResult(state: EditorState, id: string) { return state.field(results, false)?.get(id) || null; }

/** The command + answer lines that end with this result's marker (as a range to delete, with its line break). */
export function resultBlock(state: EditorState, id: string) {
  const at = state.doc.toString().indexOf(resultMarker(id));
  if (at < 0) return null;
  let last = state.doc.lineAt(at).number;
  let first = last;
  while (first > 1 && isAnswerLine(state.doc.line(first).text)) first--;
  if (!oosheeCommand(state.doc.line(first).text) && !chatQuestion(state.doc.line(first).text)) first++;
  while (last < state.doc.lines && isAnswerLine(state.doc.line(last + 1).text)) last++;
  return { first, last, from: state.doc.line(first).from, to: state.doc.line(last).to };
}

/** Carries out Insert below / Replace selection / Dismiss (Open in OO-shee is the editor's). */
export function resolveResult(view: EditorView, id: string, action: ResultAction) {
  const result = getResult(view.state, id);
  const block = resultBlock(view.state, id);
  if (!result || !block) { view.dispatch({ effects: dropResult.of(id) }); return false; }
  const changes: { from: number; to: number; insert: string }[] = [];
  // The command and its answer go away (the LaTeX takes their place, or nothing does).
  const removeTo = block.to < view.state.doc.length ? block.to + 1 : block.to;
  if (action === 'insert') changes.push({ from: block.from, to: removeTo, insert: `${result.code.replace(/\s+$/, '')}\n` });
  else if (action === 'replace' && result.replaceText) {
    // The text the command was about, found again outside the command block (the nearest one after it first).
    const doc = view.state.doc.toString();
    const hits: number[] = [];
    for (let at = doc.indexOf(result.replaceText); at >= 0; at = doc.indexOf(result.replaceText, at + 1)) {
      if (at + result.replaceText.length <= block.from || at >= removeTo) hits.push(at);
    }
    const at = hits.find((hit) => hit >= removeTo) ?? hits[hits.length - 1];
    if (at === undefined) return false;
    changes.push({ from: block.from, to: removeTo, insert: '' }, { from: at, to: at + result.replaceText.length, insert: result.code });
  } else if (action === 'dismiss') changes.push({ from: block.from, to: removeTo, insert: '' });
  view.dispatch({ changes: changes.sort((a, b) => a.from - b.from), effects: dropResult.of(id), userEvent: 'input.chat', scrollIntoView: true });
  return true;
}
export function forgetResult(id: string) { return dropResult.of(id); }

/** The extension: highlighting, ▶ Run, Enter / the Run key on a command line, ghost text, result boxes. */
export function oosheeInlineExtension(run: Run, decideResult: DecideResult) {
  return [
    commandHighlight, results, resultWidgets, ghostField, ghostDecorations, ghostPlugin,
    runFacet.of(run), decideResultFacet.of(decideResult),
    Prec.highest(keymap.of([
      { key: 'Tab', run: acceptGhost },
      { key: 'Escape', run: dropGhost }
    ])),
    Prec.high(keymap.of([{
      // Enter at the end of a command line runs it (the inline chat's own Enter handles chat lines first).
      key: 'Enter',
      run: (view) => {
        const sel = view.state.selection.main;
        if (!sel.empty || view.state.readOnly) return false;
        const line = view.state.doc.lineAt(sel.head);
        if (sel.head < line.from + line.text.trimEnd().length) return false;
        const cmd = oosheeCommand(line.text);
        if (!cmd || cmd.routedChat || !cmd.text) return false;
        return run(view, line.number);
      }
    }]))
  ];
}

/** For Settings → Shortcuts: runs the command on the cursor's line (bound to the Run key). */
export function runCommandAtCursor(view: EditorView, run: Run) {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const cmd = oosheeCommand(line.text);
  if (!cmd || !cmd.text) return false;
  return run(view, line.number);
}
