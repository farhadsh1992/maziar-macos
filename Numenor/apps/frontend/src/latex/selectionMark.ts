// CodeMirror draws the selection in a layer *behind* the lines, so lines with their own background — tables,
// figures, equations, section headings, the active line — hide it and a selection there is hard to see.
// This marks the selected text itself (class cm-nm-selected, theme.css), drawn on top of those backgrounds.
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';

const selected = Decoration.mark({ class: 'cm-nm-selected' });

function build(view: EditorView) {
  const builder = new RangeSetBuilder<Decoration>();
  const ranges = view.state.selection.ranges.filter((range) => !range.empty).sort((a, b) => a.from - b.from);
  for (const range of ranges) builder.add(range.from, range.to, selected);
  return builder.finish();
}

export const selectionMark = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = build(view); }
  update(update: ViewUpdate) {
    if (update.selectionSet || update.docChanged) this.decorations = build(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });
