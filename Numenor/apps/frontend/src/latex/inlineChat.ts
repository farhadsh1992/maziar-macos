// Chat with an AI right inside a .tex file. The prefix says who answers:
//
//   %%%chat:    the chatbot — the provider chosen in Settings → AI & Models (local model, Apple, Ollama, …)
//   %%%ai:      the agent — Claude Code on this computer (your Claude account), may read the project's files
//   %%%chatgpt: the ChatGPT worker — the Codex CLI on this computer (your ChatGPT account)
//
//   %%%ai: How do I put two figures side by side?
//   %%%ai> Use two minipage environments inside one figure: …      ← answers use ">" instead of ":"
//   %%%ai: And with subcaption?          ← a follow-up keeps the conversation above it
//
// Pressing Enter at the end of a question line sends it (Shift+Enter makes a normal new line). The answer is
// inserted below as %%%-comment lines, so the document still compiles. Change requests come back as proposed
// edits with Yes / No buttons (below). Server side: services/ai/inlineChat.js.
import { Facet, Prec, RangeSetBuilder, StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';

export type InlineChatProvider = 'ai' | 'claude' | 'codex';
export type ChatTrigger = 'chat' | 'ai' | 'chatgpt';
/** Which provider answers each prefix (server names: ai = AI & Models, claude = Claude Code, codex = Codex). */
export const triggerProvider: Record<ChatTrigger, InlineChatProvider> = { chat: 'ai', ai: 'claude', chatgpt: 'codex' };

const chatLine = /^\s*%%%(chat|ai|chatgpt):\s?(.*)$/;
// Answers: %%%chat> / %%%ai> / %%%chatgpt> (and %%%numenor> for errors). %%%claude: is the old answer form.
const answerLine = /^\s*%%%(?:(chat|ai|chatgpt|numenor)>|(claude):)\s?(.*)$/;
const pendingMark = /…thinking \(#([a-z0-9]{6})\)/;

/** The question on this line and who it is for, if it is a "%%%chat:" / "%%%ai:" / "%%%chatgpt:" line with text. */
export function chatQuestion(text: string) {
  const match = text.match(chatLine);
  return match && match[2].trim() ? { trigger: match[1] as ChatTrigger, text: match[2].trim() } : null;
}

/**
 * The conversation ending at `lineNumber` (a question line): consecutive question/answer lines above it.
 * Consecutive answer lines form one assistant message.
 */
export function chatTranscript(state: EditorState, lineNumber: number) {
  let first = lineNumber;
  while (first > 1) {
    const text = state.doc.line(first - 1).text;
    if (!chatLine.test(text) && !answerLine.test(text)) break;
    first--;
  }
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  for (let number = first; number <= lineNumber; number++) {
    const text = state.doc.line(number).text;
    const question = text.match(chatLine);
    if (question) {
      if (question[2].trim()) messages.push({ role: 'user', content: question[2].trim() });
      continue;
    }
    const answer = text.match(answerLine);
    // Errors (%%%numenor>) and unfinished answers are not part of the conversation.
    if (!answer || answer[1] === 'numenor' || pendingMark.test(answer[3])) continue;
    const last = messages[messages.length - 1];
    if (last?.role === 'assistant') last.content += `\n${answer[3]}`;
    else messages.push({ role: 'assistant', content: answer[3] });
  }
  return { messages, firstLine: first };
}

/** The whole file for context, with the conversation replaced by a marker (so edits are never proposed inside it). */
export function chatContext(state: EditorState, firstLine: number, lastLine: number) {
  const from = state.doc.line(firstLine).from;
  const to = state.doc.line(lastLine).to;
  return `${state.sliceDoc(0, from)}[… the %%%chat conversation is here …]${state.sliceDoc(to)}`;
}

export function newPendingId() {
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

export function pendingLine(name: string, id: string) {
  return `%%%${name}> …thinking (#${id})`;
}

/** Where the placeholder line with this id is now (it may have moved while waiting). */
export function findPending(state: EditorState, id: string) {
  const needle = `…thinking (#${id})`;
  const at = state.doc.toString().indexOf(needle);
  if (at < 0) return null;
  const line = state.doc.lineAt(at);
  return { from: line.from, to: line.to, indent: line.text.match(/^\s*/)?.[0] ?? '' };
}

/** The answer as %%%-comment lines (every line commented, so the file still compiles). */
export function answerLines(name: string, answer: string, indent = '') {
  const lines = answer.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().split('\n');
  return lines.map((line) => `${indent}%%%${name}>${line.trim() ? ` ${line.replace(/\s+$/, '')}` : ''}`).join('\n');
}

const chatMark = Decoration.line({ class: 'cm-nm-chat-line' });
const answerMark = Decoration.line({ class: 'cm-nm-chat-answer' });

function decorations(view: EditorView) {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      if (line.text.includes('%%%')) {
        if (chatLine.test(line.text)) builder.add(line.from, line.from, chatMark);
        else if (answerLine.test(line.text)) builder.add(line.from, line.from, answerMark);
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

const chatHighlight = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = decorations(view); }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged) this.decorations = decorations(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });

// ── Proposed changes ("change all subsections into sections"): Yes applies them, No drops them; either way the
// conversation lines are removed. The proposal's last answer line ends with "(#id)"; the edits wait here.
export type ChatEdit = { find: string; replace: string };
const addProposal = StateEffect.define<{ id: string; edits: ChatEdit[] }>();
const dropProposal = StateEffect.define<string>();
const proposals = StateField.define<Map<string, ChatEdit[]>>({
  create: () => new Map(),
  update(value, transaction) {
    let next = value;
    for (const effect of transaction.effects) {
      if (effect.is(addProposal)) { next = new Map(next); next.set(effect.value.id, effect.value.edits); }
      if (effect.is(dropProposal) && next.has(effect.value)) { next = new Map(next); next.delete(effect.value); }
    }
    return next;
  }
});

type Decide = (view: EditorView, id: string, apply: boolean) => void;
const decideFacet = Facet.define<Decide, Decide>({ combine: (values) => values[0] ?? (() => {}) });

export function proposalMarker(id: string) { return `(#${id})`; }

/** The conversation lines (first..last) around a line, as a document range to delete (with its line break). */
function conversationRange(state: EditorState, lineNumber: number) {
  const isChat = (number: number) => {
    const text = state.doc.line(number).text;
    return chatLine.test(text) || answerLine.test(text);
  };
  let first = lineNumber;
  let last = lineNumber;
  while (first > 1 && isChat(first - 1)) first--;
  while (last < state.doc.lines && isChat(last + 1)) last++;
  let from = state.doc.line(first).from;
  let to = state.doc.line(last).to;
  if (to < state.doc.length) to++;
  else if (from > 0) from--;
  return { from, to };
}

/** Where each edit matches outside the conversation (`skip`), without overlaps. */
export function editChanges(state: EditorState, edits: ChatEdit[], skip?: { from: number; to: number }) {
  const text = state.doc.toString();
  const changes: { from: number; to: number; insert: string }[] = [];
  let usable = 0;
  for (const edit of edits) {
    let found = false;
    for (let at = text.indexOf(edit.find); at >= 0; at = text.indexOf(edit.find, at + Math.max(1, edit.find.length))) {
      const end = at + edit.find.length;
      if (skip && at < skip.to && end > skip.from) continue;
      changes.push({ from: at, to: end, insert: edit.replace });
      found = true;
    }
    if (found) usable++;
  }
  changes.sort((a, b) => a.from - b.from || a.to - b.to);
  const clean: typeof changes = [];
  for (const change of changes) {
    const previous = clean[clean.length - 1];
    if (previous && change.from < previous.to) continue;
    if (change.from === change.to && change.insert === '') continue;
    clean.push(change);
  }
  return { changes: clean, usable };
}

/** Remembers the proposal so its Yes / No buttons show under the line with its marker. */
export function proposeEdits(id: string, edits: ChatEdit[]) {
  return addProposal.of({ id, edits });
}

/** The transaction for Yes (apply the edits) or No; both remove the conversation. Null if the proposal is gone. */
export function proposalTransaction(state: EditorState, id: string, apply: boolean) {
  const at = state.doc.toString().indexOf(proposalMarker(id));
  const edits = state.field(proposals, false)?.get(id);
  if (at < 0 || !edits) return null;
  const block = conversationRange(state, state.doc.lineAt(at).number);
  const changes = apply ? editChanges(state, edits, block).changes : [];
  return {
    spec: {
      changes: [{ from: block.from, to: block.to, insert: '' }, ...changes].sort((a, b) => a.from - b.from),
      effects: dropProposal.of(id),
      userEvent: 'input.chat',
      scrollIntoView: true
    },
    changed: changes.length
  };
}

/** Yes → apply the edits; Yes or No → remove the conversation. Returns how many places changed, or -1. */
export function resolveProposal(view: EditorView, id: string, apply: boolean) {
  const result = proposalTransaction(view.state, id, apply);
  if (!result) { view.dispatch({ effects: dropProposal.of(id) }); return -1; }
  view.dispatch(result.spec);
  return result.changed;
}

/** For tests: the proposals state field. */
export const proposalsField = proposals;

const short = (text: string) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > 90 ? `${one.slice(0, 87)}…` : one || '(nothing)';
};

class ProposalWidget extends WidgetType {
  constructor(readonly id: string, readonly edits: ChatEdit[], readonly places: number) { super(); }
  eq(other: ProposalWidget) { return other.id === this.id && other.places === this.places; }
  toDOM(view: EditorView) {
    const box = document.createElement('div');
    box.className = 'cm-nm-chat-proposal';
    const list = document.createElement('div');
    list.className = 'cm-nm-chat-proposal-list';
    for (const edit of this.edits.slice(0, 6)) {
      const row = document.createElement('div');
      const before = document.createElement('span');
      before.className = 'cm-nm-chat-del';
      before.textContent = `− ${short(edit.find)}`;
      const after = document.createElement('span');
      after.className = 'cm-nm-chat-add';
      after.textContent = `+ ${short(edit.replace)}`;
      row.append(before, after);
      list.append(row);
    }
    if (this.edits.length > 6) {
      const more = document.createElement('div');
      more.textContent = `… and ${this.edits.length - 6} more`;
      list.append(more);
    }
    const bar = document.createElement('div');
    bar.className = 'cm-nm-chat-proposal-bar';
    const question = document.createElement('span');
    question.textContent = `Apply this change (${this.places} ${this.places === 1 ? 'place' : 'places'})?`;
    const yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'btn';
    yes.textContent = 'Yes';
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'btn ghost';
    no.textContent = 'No';
    const decide = (apply: boolean) => (event: MouseEvent) => {
      event.preventDefault();
      view.state.facet(decideFacet)(view, this.id, apply);
    };
    yes.addEventListener('mousedown', (event) => event.preventDefault());
    no.addEventListener('mousedown', (event) => event.preventDefault());
    yes.addEventListener('click', decide(true));
    no.addEventListener('click', decide(false));
    bar.append(question, yes, no);
    box.append(list, bar);
    return box;
  }
  ignoreEvent() { return true; }
}

const proposalWidgets = EditorView.decorations.compute(['doc', proposals], (state) => {
  const pending = state.field(proposals);
  if (!pending.size) return Decoration.none;
  const text = state.doc.toString();
  const ranges = [];
  for (const [id, edits] of pending) {
    const at = text.indexOf(proposalMarker(id));
    if (at < 0) continue;
    const line = state.doc.lineAt(at);
    const places = editChanges(state, edits, conversationRange(state, line.number)).changes.length;
    ranges.push(Decoration.widget({ widget: new ProposalWidget(id, edits, places), block: true, side: 1 }).range(line.to));
  }
  return Decoration.set(ranges, true);
});

/** Enter on a "%%%chat: …" line (cursor at its end) calls `send` with the line number instead of a new line. */
export function inlineChatExtension(send: (view: EditorView, lineNumber: number) => boolean, decide: Decide) {
  return [
    chatHighlight,
    proposals,
    proposalWidgets,
    decideFacet.of(decide),
    Prec.high(keymap.of([{
      key: 'Enter',
      run: (view) => {
        const selection = view.state.selection.main;
        if (!selection.empty || view.state.readOnly) return false;
        const line = view.state.doc.lineAt(selection.head);
        if (selection.head < line.to - line.text.length + line.text.trimEnd().length) return false;
        if (!chatQuestion(line.text)) return false;
        return send(view, line.number);
      }
    }]))
  ];
}
