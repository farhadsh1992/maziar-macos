// Maziar: Overleaf-style indentation for LaTeX and BibTeX.
//
// LaTeX: every line inside \begin{…} … \end{…} (figure, table, itemize, tabular, …) sits one indent further in
// per open environment; the \end line lines up with its \begin. `document` itself adds no indent, like Overleaf.
// BibTeX: the fields of an entry (@article{key, …}) sit one indent in; the closing brace lines up with the @.
//
// Used by Enter (new lines start at the right depth), by typing \end{…} (the line moves back out), by Tab /
// Shift-Tab, by Mod-Alt-\ (re-indent the selection) and by snippets and completions, which come out indented.
import { Annotation, EditorState, type ChangeSpec, type Extension, type Text, type Transaction } from '@codemirror/state';
import { getIndentation, indentService, indentString, indentUnit } from '@codemirror/language';
import { indentLess, indentMore, insertTab } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';

/** Environments whose content is not indented. */
const FLAT_ENVIRONMENTS = new Set(['document', 'verbatim', 'Verbatim', 'lstlisting', 'minted', 'comment']);
const ENVIRONMENT = /(?<!\\)%.*$|\\(begin|end)\s*\{([^}]*)\}/gm;

type Kind = 'latex' | 'bib' | null;

export function indentKind(path: string): Kind {
  if (/\.bib$/i.test(path)) return 'bib';
  if (/\.(tex|ltx|sty|cls|txt)$/i.test(path)) return 'latex';
  return null;
}

/** Change in depth made by a piece of LaTeX (open environments minus closed ones). */
function latexDelta(text: string): number {
  let depth = 0;
  for (const match of text.matchAll(ENVIRONMENT)) {
    if (!match[1] || FLAT_ENVIRONMENTS.has(match[2].trim())) continue;
    depth += match[1] === 'begin' ? 1 : -1;
  }
  return depth;
}

/** Change in brace depth made by a piece of BibTeX (escaped braces and %-comment lines don't count). */
function bibDelta(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
  }
  return depth;
}

// Depth at the start of each line, computed once per document version (indenting a whole selection asks for
// every line, and the answer doesn't depend on the indentation itself, only on \begin/\end or braces).
const depthCache = new WeakMap<Text, { kind: Kind; depths: number[] }>();

function lineDepths(doc: Text, kind: 'latex' | 'bib'): number[] {
  const cached = depthCache.get(doc);
  if (cached && cached.kind === kind) return cached.depths;
  const depths: number[] = [0];
  let depth = 0;
  for (let n = 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    depth = Math.max(0, depth + (kind === 'bib' ? bibDelta(text) : latexDelta(text)));
    depths.push(depth);
  }
  // depths[n - 1] = depth at the start of line n.
  depthCache.set(doc, { kind, depths });
  return depths;
}

function depthAt(state: EditorState, pos: number, kind: 'latex' | 'bib'): number {
  const line = state.doc.lineAt(pos);
  const before = state.doc.sliceString(line.from, pos);
  const delta = kind === 'bib' ? bibDelta(before) : latexDelta(before);
  return Math.max(0, lineDepths(state.doc, kind)[line.number - 1] + delta);
}

export function latexIndentation(currentPath: () => string): Extension {
  return [
    indentUnit.of('\t'),
    EditorState.tabSize.of(4),
    indentService.of((context, pos) => {
      const kind = indentKind(currentPath());
      if (!kind) return null;
      let depth = depthAt(context.state, pos, kind);
      // The text of the line being indented, as it will be (Enter in mid-line moves the rest down).
      const text = context.lineAt(pos, 1).text.slice(Math.max(0, pos - context.lineAt(pos, 1).from)).trimStart();
      if (kind === 'latex' && /^\\end\s*\{/.test(text)) {
        const name = /^\\end\s*\{([^}]*)\}/.exec(text)?.[1]?.trim() ?? '';
        if (!FLAT_ENVIRONMENTS.has(name)) depth -= 1;
      }
      if (kind === 'bib') {
        if (/^@/.test(text)) return 0;
        if (/^\}/.test(text)) depth -= 1;
      }
      let columns = Math.max(0, depth) * context.unit;
      // Enter keeps any extra indent you gave the line above by hand (a continued paragraph, an argument
      // spread over lines); re-indenting a selection doesn't, so that tidies a file.
      if (context.simulatedBreak === pos) {
        const above = context.state.doc.lineAt(pos);
        const own = /^[ \t]*/.exec(above.text)![0];
        const ownColumns = countColumns(own, context.state.tabSize);
        const expected = Math.max(0, depthAt(context.state, above.from, kind)) * context.unit;
        if (ownColumns > expected && !/^\\(?:begin|end)\b/.test(above.text.trimStart())) columns += ownColumns - expected;
      }
      return columns;
    }),
    EditorState.transactionFilter.of(reindentInserted)
  ];
}

function countColumns(text: string, tabSize: number) {
  let n = 0;
  for (const ch of text) n = ch === '\t' ? n + tabSize - (n % tabSize) : n + 1;
  return n;
}

/** Marks an insertion (snippet, toolbar insert) whose lines should be indented to their place. */
export const autoIndent = Annotation.define<boolean>();

/** Changes that give each line touching [from, to] its computed indentation. */
export function reindentChanges(state: EditorState, from: number, to: number): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  for (let n = first; n <= last; n++) {
    const line = state.doc.line(n);
    if (!line.text.trim()) continue;
    const want = getIndentation(state, line.from);
    if (want == null) continue;
    const current = /^[ \t]*/.exec(line.text)![0];
    const next = indentString(state, want);
    if (current !== next) changes.push({ from: line.from, to: line.from + current.length, insert: next });
  }
  return changes;
}

// Completions (\begin{figure} …) and marked snippet inserts that span lines come out indented.
function reindentInserted(tr: Transaction) {
  if (!tr.docChanged) return tr;
  if (!tr.isUserEvent('input.complete') && !tr.annotation(autoIndent)) return tr;
  const ranges: [number, number][] = [];
  let multiline = false;
  tr.changes.iterChanges((_fromA, _toA, fromB, toB, inserted) => {
    if (inserted.lines > 1) multiline = true;
    ranges.push([fromB, toB]);
  });
  if (!multiline) return tr;
  const state = tr.state;
  const changes = ranges.flatMap(([from, to]) => reindentChanges(state, from, to));
  if (!changes.length) return tr;
  return [tr, { changes, sequential: true }];
}

/** Tab: with text selected, indent those lines; otherwise insert a tab at the cursor. */
export function tabKey(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  return view.state.selection.ranges.some((range) => !range.empty) ? indentMore(view) : insertTab(view);
}

export function shiftTabKey(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  return indentLess(view);
}
