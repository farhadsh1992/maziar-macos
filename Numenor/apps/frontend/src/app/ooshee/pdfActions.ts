// OO-shee in the PDF's right-click menu (spec §12): what each item asks about the text selected in the PDF. The spot
// is mapped to its LaTeX source with SyncTeX first, so answers can point at (and propose changes to) the source
// line; changes are only proposals until you approve them.
import { synctexReverse } from '../../api/client';
import { openOOshee } from './bridge';

export type PdfAskAction = 'ask' | 'explain' | 'rewrite' | 'grammar' | 'equation' | 'references' | 'caption' | 'locate' | 'corrections';

export const PDF_ACTIONS: { id: PdfAskAction; label: string }[] = [
  { id: 'ask', label: 'Ask OO-shee…' },
  { id: 'explain', label: 'Explain' },
  { id: 'rewrite', label: 'Rewrite' },
  { id: 'grammar', label: 'Check grammar' },
  { id: 'equation', label: 'Explain the equation' },
  { id: 'references', label: 'Find references' },
  { id: 'caption', label: 'Improve the caption' },
  { id: 'locate', label: 'Locate the source' },
  { id: 'corrections', label: 'Suggest corrections' }
];

const INSTRUCTIONS: Record<PdfAskAction, { text: string; command?: string; send: boolean }> = {
  ask: { text: '', send: false },
  explain: { text: 'Explain the selected passage of the PDF.', command: 'explain', send: true },
  rewrite: { text: 'Rewrite the selected passage in clear academic English and propose the change to its LaTeX source.', command: 'rewrite', send: true },
  grammar: { text: 'Check the grammar and spelling of the selected passage and propose corrections to its LaTeX source.', command: 'fix', send: true },
  equation: { text: 'Explain the selected equation: what each symbol means and what it expresses.', command: 'explain', send: true },
  references: { text: 'Find references that support the selected passage.', command: 'cite', send: true },
  caption: { text: 'Improve the caption of the selected figure or table and propose the change to its LaTeX source.', command: 'rewrite', send: true },
  locate: { text: 'Show where the selected passage is in the LaTeX source and quote that source.', send: true },
  corrections: { text: 'Suggest corrections (writing, LaTeX, notation) for the selected passage, as proposed changes to its LaTeX source.', command: 'fix', send: true }
};

/** Runs a PDF menu action: maps the spot to the source (SyncTeX), then asks OO-shee. */
export async function askAboutPdf(projectId: string, action: PdfAskAction, text: string, point: { page: number; x: number; y: number } | null) {
  let source: { file: string; line: number } | null = null;
  if (point) {
    try {
      const res = await synctexReverse(projectId, point.page, point.x, point.y);
      source = { file: res.file, line: res.line };
    } catch { /* no SyncTeX data (not compiled here yet): OO-shee searches the source by the text */ }
  }
  const spec = INSTRUCTIONS[action];
  openOOshee({ text: spec.text, command: spec.command, send: spec.send && Boolean(text), pdf: { text, page: point?.page || 0, source } });
}
