# Writing in the editor

Keywords: editor, indent, indentation, Tab key, Shift+Tab, auto-indent, reindent, tabs, tab bar, open files, several files, preview tab, pin, close tab, quick open, new tab, typing, highlight, fold, autocomplete, suggestions, cite, ref, comment, search, find, replace, zoom, font, select, table, insert, LaTeX commands, chapter, textcolor, colour, bold, italic, alignment, theorem, footnote, symbols, Greek letters, txt, LaTeX mode, notes, image, picture, open image, view image, image path, file path, citation, bibliography, find a source

## Tabs: several files open at once

Every file you open gets a tab in the bar under the editor toolbar. The current tab sits on a raised pill;
click another tab to switch, drag tabs to reorder them (dropping a tab on another puts it before that one).
Your tabs are remembered per project on this computer.

- **Preview tabs** — a single click in Project Files opens the file in a preview tab (italic title), which the
  next single click replaces. Double-click the file (or the tab), or start typing in it, to keep it open.
- **New tab (⌘T or the + groove)** — opens a box where you type part of a file name; Enter opens it in a tab.
- **Closing** — the × on each tab, or ⌘W. A dot in place of the × means unsaved changes (hover it to see the ×);
  closing such a file asks **Save**, **Don't Save** or **Cancel**. Closing the last tab leaves no file open
  until you pick one. Switching files saves the file you leave straight away.
- **Right-click a tab** — Close, Close Others, Pin (pinned tabs show a pin and stay at the start; Close Others
  keeps them), Duplicate (makes `name-copy.tex` next to it), Reveal in Finder, Copy Path.
- **Right-click the empty bar** — New Tab, Close Other Tabs, and how the bar looks: when tabs don't fit,
  **Stack them** (the other tabs become small overlapping icons; rest the pointer on one for 2 seconds to see
  its name) or **Shrink and scroll**; **Show Only the Current Tab** (with ‹ 3 and 5 › counters for the tabs on
  each side); **Compact Bar**; and the tab style (Raised, Flat, Liquid Glass, Classic, Minimal).
- **Keys** — ⌘⇧] / ⌘⇧[ or ⌥⌘→ / ⌥⌘← next / previous tab, ⌘1 – ⌘8 tab 1 – 8, ⌘9 the last tab (Ctrl instead of
  ⌘ outside a Mac). In a web browser the browser may keep ⌘T, ⌘W and ⌘1 – ⌘9 for its own tabs; use the + groove
  and the tab menu there.

## Highlighting and folding

The editor colours LaTeX: section headings get coloured bands (`\chapter` an orange one above the section
colours), equations, tables and figures are marked, and `%%%` notes are shown in bold green. Display equations
and tables have folds in the gutter. All of this can be switched on or off in **Numenor Settings → Editor & LaTeX**.

## Suggestions while typing

- `\ref{` (also `\eqref`, `\cref` …) lists the labels of all project files.
- `\cite{` (also `\citep`, `\citet` …, and after a comma) lists the sources of the project's `.bib` files. Type part of
  the key, an author, a word of the title or the year, or several of them (`vaswani 2017`).
- `\label{` proposes a name from its place (`fig:`, `tab:`, `eq:`, `sec:` plus words of the caption or heading).
- `\includegraphics{`, `\input{`, `\include{` and `\bibliography{` list the full path of every matching file in all
  folders. Type any part of the name or folder; a small picture of the image is shown beside the list.
- `%%` lists the inline chat commands, the heading markers and the `%%%` note.

### Ask AI for the right source

Write the sentence, put `\cite{}` where the source belongs, and choose **✦ Ask AI which source fits this sentence** at
the end of the list. The AI picks up to four sources from your own `.bib` files and puts them at the top of the list,
each with a short reason; choose one to insert its key. It can't add a source that is not in your files. The paragraph
and the list of your sources (keys, authors, years, titles) are sent to the AI chosen for **Ask AI** in **AI & Models → Model for
each task**. Only on the computer that owns the project.

**✦ Find new papers with OO-shee** opens OO-shee with the request filled in, for a source you don't have yet.

## Opening images

Click an image (PNG, JPG, SVG, PDF) in the file list to open it in the editor, over the text. **Cmd + click** (Ctrl + click
on Windows/Linux) on a path in `\includegraphics{…}` opens that image too. Zoom with **−** / **+**, or click the
percentage to switch between fit and actual size. **Insert figure** adds a figure with this image at the cursor, **Copy path**
copies its path, and **Show beside** shows it in the right pane. **Esc** or a file tab returns to the text. EPS images
can't be shown.

## Automatic labels

When you finish a `\section{…}` line (also `\chapter`, `\subsection`, `\subsubsection`) and move off it, or finish an
`equation` / `multline` and move out of it, Numenor adds `\label{sec:…}` or `\label{eq:…}` with a name the AI picks.
See *Automatic labels* in the AI writing tools page for details; switch it off in **Settings → Editor & LaTeX →
Automatic labels**.

## Selecting text and whole blocks

Selected text is highlighted on top of the coloured bands of tables, figures, equations and headings, so a
selection is always visible. Right-click inside a table, equation, figure or (sub)section → **Select Table /
Equation / Figure / Section** selects all of it (every enclosing section level is offered).

## The right-click menu

Right-click in the editor for: **Ask AI** (gold, first — when text is selected; the box under it takes a sentence
such as "add these points into it" that the AI follows), **Check Spelling** (one selected
word), **Add Comment**, **Show in PDF**, **Select Table / Equation / Figure / Section**, previews of equations and
tables (**View in PDF**), and spelling suggestions for underlined words.

## Search and replace

Cmd/Ctrl + F searches where you last clicked: in the source (with next / previous / replace) or in the compiled
PDF (every match highlighted, the current one in orange, Enter / Shift + Enter to move, Esc to close).

## Comments on the source

Select text and choose **Add Comment** in the editor menu. The **Comments** button in the bottom bar shows the
comments of this file or the whole project; clicking a comment (or its bubble in the gutter) jumps to the passage.
Comments are kept in the project's metadata, not in the LaTeX.

## Comment lines and notes

Cmd/Ctrl + / comments or uncomments the selected lines. A line starting with `%%%` is a note, shown in bold green.
Comment headings such as `%%h1/g> Experiments` make a coloured heading inside the source: sizes `h1` to `h5`, colours
`g` green, `r` red, `b` blue, `p` purple, `o` orange; `%%h2/>` uses the normal text colour. **Settings → Comments**
lists these rules. Cmd/Ctrl + . starts a `%%` comment and shows the rules.

## Indentation (Tab and automatic indent)

Like Overleaf, the content of every environment — `figure`, `table`, `tabular`, `itemize`, `enumerate`, … — sits
one tab further in than its `\begin`, and the `\end` lines up with the `\begin`. `\begin{document}` adds no indent.
In a `.bib` file, the fields of each entry are indented and the closing brace lines up with the `@`.

- **Enter** starts the new line at the right depth. Typing `\end{…}` moves that line back out.
- Figures, tables and lists you insert (Insert menu, completions such as `\begin{figure}`) come out indented.
- **Tab** inserts a tab at the cursor; with text selected it indents the selected lines. **Shift+Tab** moves
  them back out. When an AI suggestion is showing, Tab still accepts it.
- **Cmd+Z** (Ctrl+Z on Windows/Linux) undoes your typing in the file you are in. Each file starts with its own undo steps
  when you open it; for older versions use **History**.
- **Cmd+Option+\\** (Ctrl+Alt+\\ on Windows/Linux) re-indents the selected lines — select all first to tidy a whole
  file that was written without indentation.

## Inserting LaTeX commands

Five menus above the text insert LaTeX commands:

- **Section**: `\part`, `\chapter`, `\section` down to `\subparagraph`, headings without a number, abstract, table of
  contents, appendix, `\input`, bibliography.
- **Format**: bold, italic, underline and other text styles, `\textcolor` and other colours, text size, alignment,
  quotes, space and page breaks.
- **List**: itemize, enumerate, (a) (b) lists, description, nested list.
- **Equation**: inline math, equation, align, gather, cases, matrix, fractions, sums, Greek letters, symbols, theorem,
  proof, algorithm.
- **Insert**: figures, tables, `\cite`, `\ref`, `\label`, `\footnote`, links, listing, minipage.

**Select text first to wrap it:** select a word and choose **Format → \textcolor** to get `\textcolor{red}{word}`. With
several lines selected, **List → Itemize** makes each line an item. Without a selection, the part to fill in is selected,
so you can type over it.

The small grey text beside a command is what it needs: a package (add `\usepackage{…}` before `\begin{document}`) or a
document class (`\chapter` works in `book` and `report`, not in `article`). Theorem, Lemma and Definition need a line such
as `\newtheorem{theorem}{Theorem}` there.

The same commands are suggested while you type, for example after `\textc`.

## Inserting tables

**Insert → Insert Table** asks for the number of data rows and columns and an optional header row.
**Insert → Longtable group row + end** adds a bold `\multicolumn` group row followed by `\end{longtable}` and `\endgroup`.

## TXT files

TXT files use LaTeX colours and tools by default. The **LaTeX mode** button beside a TXT tab turns the extra
heading, note, equation, table and figure highlighting on or off.

## Font, size and zoom

Change the font family, size, colour and bold text in **Numenor Settings → Editor & LaTeX → Editor appearance**.
Zoom with Cmd/Ctrl + scroll or Cmd/Ctrl + = / −. These settings are remembered on this computer.
