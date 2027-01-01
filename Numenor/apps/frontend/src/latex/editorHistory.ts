// Undo starts afresh with every file. The editor is one CodeMirror view whose text is swapped when a file opens; with
// one shared undo history, Cmd+Z after opening a file brought back what was there before (nothing, or the last file).
import { basicSetup } from 'codemirror';
import { history, historyField } from '@codemirror/commands';
import { Compartment, EditorState, Transaction, type Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

const compartment = new Compartment();

/** basicSetup with its undo history in a compartment, so `resetHistory` can replace it. */
export const editorSetup: Extension = [
  (basicSetup as readonly Extension[]).filter((part) => !(Array.isArray(part) && part.includes(historyField))),
  compartment.of(history())
];

/** Forgets every undo step: call it right after another file's text was loaded. */
export function resetHistory(view: EditorView | null) {
  if (!view) return;
  view.dispatch({ effects: compartment.reconfigure([]) });
  view.dispatch({ effects: compartment.reconfigure(history()) });
}

/** Live editing: the shared text arriving in the empty editor is not something to undo. */
export const firstSyncNotUndoable = EditorState.transactionExtender.of((tr) =>
  tr.docChanged && tr.startState.doc.length === 0 && !tr.annotation(Transaction.userEvent)
    ? { annotations: Transaction.addToHistory.of(false) } : null);
