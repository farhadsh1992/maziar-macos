# Outline and document structure

Keywords: outline, section numbers, numbering, chapter line, structure, table of contents, sections, headings, navigate, jump, input, include, subfile, bookmarks

## The Outline

The **Outline** in the file sidebar lists the whole project in reading order: the main file with every `\input`,
`\include` and `\subfile` placed where it is included, and other `.tex` files after it. The section the cursor is in is
highlighted.

Headings carry their numbers as LaTeX gives them (1, 1.1, 1.1.1 — counted from chapters when the document has
them). Starred headings such as `\section*{Acknowledgments}` have none, and after `\appendix` the numbering
switches to letters (A, A.1, …). A gold line separates the chapters (the sections, in a document without
chapters). The PDF window's outline shows the same numbers and gold lines.

## Jumping with the Outline

Click a section to go there: if it is in another file, that file opens at the section. The section is also shown
in the compiled PDF, and clicking a PDF bookmark moves the editor. The **↑ / ↓** buttons in the Outline header go to
the previous / next section.

## Resizing or floating the Outline

Drag the divider above the Outline to make it taller or shorter. In Maziar it can also open in a floating window.
Turn the Outline on or off in **Settings → Editor & LaTeX**.
