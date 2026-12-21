# Outline and document structure

Keywords: tags, tag, label sections, filter outline, describe tag, outline, section numbers, numbering, chapter line, structure, table of contents, sections, headings, navigate, jump, input, include, subfile, bookmarks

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

## Tags on sections and TXT files

Each project has its own list of tags, made in **Settings → Tags**: a name, a colour and a description (for example
"draft — first version, not checked"). Click **+ New tag**, type the name and description, and pick a colour; a tag
removed from the list comes off every section and file that had it.

- **Sections:** right-click a heading in the Outline — or in the PDF window's outline — and tick the tags it
  should carry. They show as coloured chips after the title, in both Outlines. Rest the pointer on a chip to read
  the tag's description.
- **Filter:** click a chip in the editor's Outline to show only the sections with that tag; click it again (or ×)
  to show them all.
- **TXT files:** the tag button next to a TXT file in Project Files ticks tags for the whole file; they show next to
  its name.

Tags are saved in the project (project.json), so they travel with it and people you share it with see them. A
section's tags belong to its title in its file: renaming the heading leaves them behind, while renaming or moving
the file keeps them. In the PDF window a bookmark is matched to a section by its title.
