// Maziar: the LaTeX commands of the editor's insert bar (Section, Format, List, Equation, Insert). The same list feeds
// the suggestions shown while typing a command (EditorPage's latexCompletionSource), so a command added here is in both.
//
// In a snippet, «text» marks the part that is selected after inserting. Text selected in the editor takes its place, so
// "Bold" on a selection gives \textbf{that text}. A snippet without «» goes after the selection and never replaces it.
export interface LatexCommand {
  label: string;
  snippet: string;
  /** Stands on lines of its own. */
  block?: boolean;
  /** Every selected line becomes an \item. */
  items?: boolean;
  /** What it needs: packages, or a document class. Shown beside the label. */
  needs?: string;
  /** Leave the place to fill in empty and open the list of labels, sources or files there. */
  suggest?: boolean;
  /** Opens the table dialog, or uses the longtable insert, in place of a snippet. */
  action?: 'table' | 'longtableEnd';
}

export interface LatexCommandGroup {
  title?: string;
  /** Short symbols shown as a grid. */
  grid?: boolean;
  commands: LatexCommand[];
}

export type LatexMenuId = 'section' | 'format' | 'list' | 'equation' | 'insert';

const inline = (label: string, snippet: string, needs?: string): LatexCommand => ({ label, snippet, needs });
const block = (label: string, lines: string[], needs?: string): LatexCommand => ({ label, snippet: lines.join('\n'), block: true, needs });
const pick = (command: LatexCommand): LatexCommand => ({ ...command, suggest: true });
const env = (name: string, body: string[], needs?: string, label = name): LatexCommand =>
  block(label, [`\\begin{${name}}`, ...body, `\\end{${name}}`], needs);
const symbols = (names: string): LatexCommand[] => names.split(' ').map((name) => inline(`\\${name}`, `\\${name} `));

export const LATEX_MENUS: Record<LatexMenuId, LatexCommandGroup[]> = {
  section: [
    { title: 'Headings', commands: [
      block('\\part', ['\\part{«Part Title»}']),
      block('\\chapter', ['\\chapter{«Chapter Title»}'], 'book, report'),
      block('\\section', ['\\section{«Section Title»}']),
      block('\\subsection', ['\\subsection{«Subsection Title»}']),
      block('\\subsubsection', ['\\subsubsection{«Subsubsection Title»}']),
      block('\\paragraph', ['\\paragraph{«Paragraph Title»}']),
      block('\\subparagraph', ['\\subparagraph{«Subparagraph Title»}'])
    ] },
    { title: 'Without a number', commands: [
      block('\\chapter*', ['\\chapter*{«Chapter Title»}'], 'book, report'),
      block('\\section*', ['\\section*{«Section Title»}']),
      block('\\subsection*', ['\\subsection*{«Subsection Title»}'])
    ] },
    { title: 'Document', commands: [
      env('abstract', ['«Abstract text.»'], 'article, report', 'Abstract'),
      block('\\maketitle', ['\\maketitle']),
      block('\\tableofcontents', ['\\tableofcontents']),
      block('\\listoffigures', ['\\listoffigures']),
      block('\\listoftables', ['\\listoftables']),
      block('\\appendix', ['\\appendix']),
      pick(block('\\input', ['\\input{«sections/file»}'])),
      pick(block('\\include', ['\\include{«sections/file»}'])),
      block('\\bibliography', ['\\bibliographystyle{plain}', '\\bibliography{«references»}'])
    ] }
  ],
  format: [
    { title: 'Text style', commands: [
      inline('\\textbf', '\\textbf{«bold»}'),
      inline('\\textit', '\\textit{«italic»}'),
      inline('\\emph', '\\emph{«emphasis»}'),
      inline('\\underline', '\\underline{«underlined»}'),
      inline('\\texttt', '\\texttt{«typewriter»}'),
      inline('\\textsc', '\\textsc{«Small Caps»}'),
      inline('\\textsf', '\\textsf{«sans serif»}'),
      inline('\\textsuperscript', '\\textsuperscript{«sup»}'),
      inline('\\textsubscript', '\\textsubscript{«sub»}'),
      inline('\\sout', '\\sout{«struck out»}', 'ulem [normalem]')
    ] },
    { title: 'Colour', commands: [
      inline('\\textcolor', '\\textcolor{red}{«text»}', 'xcolor'),
      inline('\\colorbox', '\\colorbox{yellow}{«text»}', 'xcolor'),
      inline('\\fcolorbox', '\\fcolorbox{black}{yellow}{«text»}', 'xcolor'),
      inline('\\definecolor', '\\definecolor{«mycolor»}{HTML}{1F77B4}', 'xcolor')
    ] },
    { title: 'Size', commands: ['tiny', 'scriptsize', 'footnotesize', 'small', 'large', 'Large', 'LARGE', 'huge', 'Huge']
      .map((size) => inline(`\\${size}`, `{\\${size} «text»}`)) },
    { title: 'Alignment and quotes', commands: [
      env('center', ['«Text»'], undefined, 'Center'),
      env('flushleft', ['«Text»'], undefined, 'Align left'),
      env('flushright', ['«Text»'], undefined, 'Align right'),
      env('quote', ['«Quoted text.»'], undefined, 'Quote'),
      inline("``quotation marks''", "``«text»''")
    ] },
    { title: 'Space and breaks', commands: [
      inline('\\noindent', '\\noindent '),
      inline('\\hspace', '\\hspace{«1em»}'),
      block('\\vspace', ['\\vspace{«1em»}']),
      inline('\\hfill', '\\hfill '),
      block('\\newpage', ['\\newpage']),
      block('\\clearpage', ['\\clearpage'])
    ] }
  ],
  list: [
    { commands: [
      { ...env('itemize', ['\\item «Item»'], undefined, 'Itemize'), items: true },
      { ...env('enumerate', ['\\item «Item»'], undefined, 'Enumerate'), items: true },
      block('Enumerate (a), (b) …', ['\\begin{enumerate}[label=(\\alph*)]', '\\item «Item»', '\\end{enumerate}'], 'enumitem'),
      env('description', ['\\item[«Term»] Description'], undefined, 'Description'),
      block('Nested list', ['\\begin{itemize}', '\\item «Item»', '\\begin{itemize}', '\\item Sub-item', '\\end{itemize}', '\\end{itemize}']),
      inline('\\item', '\\item ')
    ] }
  ],
  equation: [
    { title: 'Equations', commands: [
      inline('Inline math $ $', '$«x»$'),
      env('equation', ['«E = mc^2»'], undefined, 'Equation'),
      env('equation*', ['«E = mc^2»'], 'amsmath', 'Equation without number'),
      env('align', ['«a» &= b + c \\\\', 'd &= e + f'], 'amsmath', 'Align'),
      env('gather', ['«a = b» \\\\', 'c = d'], 'amsmath', 'Gather'),
      env('multline', ['«a + b + c» \\\\', '+ d + e = f'], 'amsmath', 'Multline'),
      block('Split', ['\\begin{equation}', '\\begin{split}', '«a» &= b \\\\', '&= c', '\\end{split}', '\\end{equation}'], 'amsmath')
    ] },
    { title: 'Inside an equation', commands: [
      inline('\\frac', '\\frac{«a»}{b}'),
      inline('\\sqrt', '\\sqrt{«x»}'),
      inline('\\sum', '\\sum_{«i=1»}^{n} '),
      inline('\\prod', '\\prod_{«i=1»}^{n} '),
      inline('\\int', '\\int_{«a»}^{b} '),
      inline('\\lim', '\\lim_{«x \\to 0»} '),
      inline('\\left( \\right)', '\\left( «x» \\right)'),
      inline('\\begin{cases}', '\\begin{cases} «a» & \\text{if } x > 0 \\\\ b & \\text{otherwise} \\end{cases}', 'amsmath'),
      inline('\\begin{bmatrix}', '\\begin{bmatrix} «a» & b \\\\ c & d \\end{bmatrix}', 'amsmath'),
      inline('\\text', '\\text{«text»}', 'amsmath'),
      inline('\\mathbf', '\\mathbf{«x»}'),
      inline('\\mathcal', '\\mathcal{«L»}'),
      inline('\\mathbb', '\\mathbb{«R»}', 'amssymb'),
      inline('\\hat', '\\hat{«x»}'),
      inline('\\bar', '\\bar{«x»}'),
      inline('\\vec', '\\vec{«x»}')
    ] },
    { title: 'Greek letters', grid: true, commands: symbols('alpha beta gamma delta epsilon theta lambda mu pi rho sigma tau phi omega Delta Sigma Omega') },
    { title: 'Symbols', grid: true, commands: symbols('leq geq neq approx times cdot pm in subset cup cap forall exists rightarrow Rightarrow infty partial nabla') },
    { title: 'Theorems and algorithms', commands: [
      env('theorem', ['«Statement.»'], '\\newtheorem', 'Theorem'),
      env('lemma', ['«Statement.»'], '\\newtheorem', 'Lemma'),
      env('definition', ['«Definition.»'], '\\newtheorem', 'Definition'),
      env('proof', ['«Proof.»'], 'amsthm', 'Proof'),
      block('Algorithm', ['\\begin{algorithm}[t]', '\\caption{«Algorithm»}', '\\label{alg:main}', '\\begin{algorithmic}', '\\State Initialize', '\\end{algorithmic}', '\\end{algorithm}'], 'algorithm, algpseudocode')
    ] }
  ],
  insert: [
    { title: 'Figures', commands: [
      block('Figure', ['\\begin{figure}[t]', '\\centering', '\\includegraphics[width=0.9\\linewidth]{«figures/placeholder.png»}', '\\caption{Caption.}', '\\label{fig:placeholder}', '\\end{figure}'], 'graphicx'),
      block('Two figures side by side', ['\\begin{figure}[t]', '\\centering',
        '\\begin{subfigure}{0.48\\linewidth}', '\\centering', '\\includegraphics[width=\\linewidth]{«figures/first.png»}', '\\caption{First.}', '\\label{fig:first}', '\\end{subfigure}\\hfill',
        '\\begin{subfigure}{0.48\\linewidth}', '\\centering', '\\includegraphics[width=\\linewidth]{figures/second.png}', '\\caption{Second.}', '\\label{fig:second}', '\\end{subfigure}',
        '\\caption{Caption.}', '\\label{fig:both}', '\\end{figure}'], 'graphicx, subcaption'),
      pick(inline('\\includegraphics', '\\includegraphics[width=0.9\\linewidth]{«figures/placeholder.png»}', 'graphicx')),
      inline('\\caption', '\\caption{«Caption.»}')
    ] },
    { title: 'Tables', commands: [
      { label: 'Insert Table', snippet: '', action: 'table' },
      { label: 'Longtable group row + end', snippet: '', action: 'longtableEnd', needs: 'longtable, booktabs' },
      inline('\\multicolumn', '\\multicolumn{2}{c}{«text»}'),
      inline('\\multirow', '\\multirow{2}{*}{«text»}', 'multirow')
    ] },
    { title: 'References', commands: [
      pick(inline('\\cite', '\\cite{«citation-key»}')),
      pick(inline('\\ref', '\\ref{«label»}')),
      pick(inline('\\eqref', '\\eqref{«eq:label»}', 'amsmath')),
      pick(inline('\\autoref', '\\autoref{«label»}', 'hyperref')),
      pick(inline('\\pageref', '\\pageref{«label»}')),
      inline('\\label', '\\label{«label»}'),
      inline('\\footnote', '\\footnote{«Note.»}'),
      inline('\\url', '\\url{«https://example.com»}', 'hyperref'),
      inline('\\href', '\\href{https://example.com}{«link text»}', 'hyperref')
    ] },
    { title: 'Code and boxes', commands: [
      block('Listing', ['\\begin{lstlisting}[language=Python]', '«# code here»', '\\end{lstlisting}'], 'listings'),
      env('verbatim', ['«text shown as typed»'], undefined, 'Verbatim'),
      block('Minipage', ['\\begin{minipage}{0.48\\linewidth}', '«Text»', '\\end{minipage}']),
      inline('\\fbox', '\\fbox{«text»}')
    ] }
  ]
};

/** The text to insert and, inside it, the part to select. */
export function buildSnippet(command: LatexCommand, selected = ''): { text: string; from: number; to: number } {
  const open = command.snippet.indexOf('«');
  const close = command.snippet.indexOf('»');
  if (open < 0 || close < open) return { text: command.snippet, from: command.snippet.length, to: command.snippet.length };
  let fill = selected || (command.suggest ? '' : command.snippet.slice(open + 1, close));
  if (selected && command.items) {
    fill = selected.split('\n').map((line) => line.trim().replace(/^\\item\s*/, '')).filter(Boolean).join('\n\\item ') || selected;
  }
  return {
    text: command.snippet.slice(0, open) + fill + command.snippet.slice(close + 1),
    from: open,
    to: open + fill.length
  };
}

/** Commands and environments by the name one types: \textcolor, \begin{align} … */
export function typedCommands(): { name: string; command: LatexCommand }[] {
  const found = new Map<string, LatexCommand>();
  for (const groups of Object.values(LATEX_MENUS)) {
    for (const command of groups.flatMap((group) => group.commands)) {
      const name = /^\\(?:begin\{[^}]*\}|[A-Za-z]+\*?)$/.test(command.label)
        ? command.label
        : /^\\begin\{[^}]*\}/.exec(command.snippet)?.[0];
      if (name && !found.has(name)) found.set(name, command);
    }
  }
  return [...found].map(([name, command]) => ({ name, command }));
}
