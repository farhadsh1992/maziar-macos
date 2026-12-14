// "%%%chat:" — chat with an AI right inside a .tex file.
//
//   %%%chat: How do I put two figures side by side?
//   %%%claude: Use two minipage environments inside one figure: …
//   %%%chat: And with subcaption?          ← a follow-up keeps the conversation above it
//
// Pressing Enter at the end of a "%%%chat: …" line sends it (Shift+Enter makes a normal new line). The answer is
// inserted below as %%%-comment lines, so the document still compiles. Which AI answers is set in
// Settings → Inline chat (services/ai/inlineChat.js on the server).
import { Prec, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder } from '@codemirror/state';

export type InlineChatProvider = 'ai' | 'claude' | 'codex';
export const answerName: Record<InlineChatProvider, string> = { ai: 'ai', claude: 'claude', codex: 'chatgpt' };
const answerNames = ['ai', 'claude', 'chatgpt'];

const chatLine = /^\s*%%%chat:\s?(.*)$/;
const answerLine = /^\s*%%%(ai|claude|chatgpt|numenor):\s?(.*)$/;
const pendingMark = /…thinking \(#([a-z0-9]{6})\)/;

/** The question on this line, if it is a "%%%chat:" line with text. */
export function chatQuestion(text: string) {
  const match = text.match(chatLine);
  return match && match[1].trim() ? match[1].trim() : null;
}

/**
 * The conversation ending at `lineNumber` (a %%%chat: line): consecutive %%%chat:/%%%<answer>: lines above it.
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
      if (question[1].trim()) messages.push({ role: 'user', content: question[1].trim() });
      continue;
    }
    const answer = text.match(answerLine);
    // Errors (%%%numenor:) and unfinished answers are not part of the conversation.
    if (!answer || !answerNames.includes(answer[1]) || pendingMark.test(answer[2])) continue;
    const last = messages[messages.length - 1];
    if (last?.role === 'assistant') last.content += `\n${answer[2]}`;
    else messages.push({ role: 'assistant', content: answer[2] });
  }
  return { messages, firstLine: first };
}

/** Text around the conversation (without it), for context. */
export function chatContext(state: EditorState, firstLine: number, lastLine: number) {
  const from = state.doc.line(firstLine).from;
  const to = state.doc.line(lastLine).to;
  return `${state.sliceDoc(Math.max(0, from - 6000), from)}\n[… the conversation is here …]\n${state.sliceDoc(to, Math.min(state.doc.length, to + 3000))}`;
}

export function newPendingId() {
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

export function pendingLine(name: string, id: string) {
  return `%%%${name}: …thinking (#${id})`;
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
  return lines.map((line) => `${indent}%%%${name}:${line.trim() ? ` ${line.replace(/\s+$/, '')}` : ''}`).join('\n');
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

/** Enter on a "%%%chat: …" line (cursor at its end) calls `send` with the line number instead of a new line. */
export function inlineChatExtension(send: (view: EditorView, lineNumber: number) => boolean) {
  return [
    chatHighlight,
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
