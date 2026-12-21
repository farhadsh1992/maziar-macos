// Maziar: section numbers for the two Outlines (editor and PDF window), the way LaTeX numbers them:
// 1, 1.1, 1.1.1 … from the top level present (chapters when there are any, otherwise sections). Starred
// headings get no number; after \appendix the top level is lettered A, B, …

const letter = (n: number) => {
  let out = '';
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(65 + ((k - 1) % 26)) + out;
  return out;
};

type Numbered = { level: number; starred?: boolean; appendix?: boolean; unnumbered?: boolean };

/** One label per item ('' = no number). `top` = the level that gets single numbers (1, 2, …). */
export function outlineNumbers(items: Numbered[]): { numbers: string[]; top: number } {
  const counted = items.filter((item) => !item.starred && !item.unnumbered);
  const top = counted.length ? Math.min(...counted.map((item) => item.level)) : 0;
  const counters: number[] = [];
  let inAppendix = false;
  const numbers = items.map((item) => {
    // Three levels get numbers, like LaTeX's default secnumdepth (chapter.section.subsection in a book).
    if (item.starred || item.unnumbered || item.level < top || item.level - top > 2) return '';
    if (item.appendix && !inAppendix) {
      inAppendix = true;
      counters.length = 0; // the appendix starts again at A
    }
    const depth = item.level - top;
    counters[depth] = (counters[depth] ?? 0) + 1;
    counters.length = depth + 1;
    for (let d = 0; d < depth; d++) counters[d] = counters[d] ?? 0;
    return counters.map((n, d) => (d === 0 && inAppendix ? letter(n) : String(n))).join('.');
  });
  return { numbers, top };
}

// The PDF's bookmarks don't say which headings are starred: leave out the usual unnumbered ones and any title
// that already carries its number (hyperref's bookmarksnumbered).
const UNNUMBERED_TITLES = /^(abstract|contents|table of contents|references|bibliography|acknowledge?ments?|list of (figures|tables|algorithms)|index|preface|foreword|nomenclature|glossary|notation|appendix|appendices|declaration|dedication|supplementary material)$/i;
const ALREADY_NUMBERED = /^\s*(?:[A-Z]|\d+)(?:\.\d+)*\.?\s+\S/;

export function pdfOutlineNumbers(items: { title: string; level: number }[]) {
  if (items.some((item) => ALREADY_NUMBERED.test(item.title) && /^\s*\d/.test(item.title))) {
    return { numbers: items.map(() => ''), top: Math.min(...items.map((item) => item.level)) };
  }
  // Skipping an unnumbered heading also skips the headings under it.
  let skipLevel = Infinity;
  const marked = items.map((item) => {
    if (item.level <= skipLevel) skipLevel = Infinity;
    if (skipLevel !== Infinity) return { level: item.level, unnumbered: true };
    if (UNNUMBERED_TITLES.test(item.title.trim())) {
      skipLevel = item.level;
      return { level: item.level, unnumbered: true };
    }
    return { level: item.level, unnumbered: false };
  });
  return outlineNumbers(marked);
}
