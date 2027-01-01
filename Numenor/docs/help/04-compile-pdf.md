# Compiling and the PDF

Keywords: links in PDF, clickable citation, click reference, back reference, pagebackref, hyperref, PDF window outline, bookmarks, search in PDF, compile, build, save and compile, Cmd+S, Ctrl+S, close window, windows close, pdflatex, xelatex, lualatex, latexmk, tectonic, bibtex, biber, bibliography, PDF, preview, zoom, download, synctex, jump, problems, errors, warnings, missing file, dim, dark PDF, window

## Compile

Press **Compile**. Numenor runs pdfLaTeX, XeLaTeX, LuaLaTeX, latexmk or Tectonic (choose the engine in the menu
next to Compile in the top bar), with the bibliography passes (BibTeX or Biber). BibTeX runs from the project folder like on Overleaf, so
paths such as `\bibliography{./references}` work. A compile stops after 3 minutes, and starting a new compile stops
the one still running (useful when a document loops forever, for example because of an unclosed environment).

## Make compiling faster

Numenor keeps LaTeX's helper files from the last good compile, so a normal recompile needs one LaTeX pass. The first
compile after a restart, a new citation, or a change that moves many page numbers takes longer. For a large project:

- Close apps you don't need: when the computer runs out of memory, every compile slows down a lot.
- Put a `%` in front of the `\input{…}` lines of chapters you aren't working on, and remove it for the final PDF.
- Keep images close to the size they are printed at, and save PNG files without transparency.

## Save and compile with Cmd+S

**Cmd+S** (Ctrl+S on Windows/Linux) saves the open file and then compiles, so the PDF always shows what you
just saved. (Saving comes first because the compile reads the files on disk.) The **Save** button only saves.
It works wherever you last clicked: in the text, in the PDF, or in the PDF's own window (the editor window then saves
and compiles, and the new PDF appears in the PDF window).
You can change the key in Settings → Shortcuts ("Save and compile").

## Installing a TeX compiler

Numenor needs TeX Live / MacTeX or Tectonic. On macOS open **Settings → LaTeX compilers** (Projects page settings)
to see which engines are available. With Homebrew, **Install MacTeX** installs full TeX Live (macOS asks for an
administrator password) and **Install Tectonic** installs Tectonic. Use **Refresh compiler status** after
installing by hand. On Ubuntu/Debian: `sudo apt-get install texlive-full`.

## The PDF viewer

It keeps your page, position and zoom across recompiles. Pinch or Cmd/Ctrl + scroll zooms around the pointer;
there are fit-width and fit-page buttons; Space + drag pans. **Download PDF** asks where to save the file (in
Maziar and in Chrome/Edge; other browsers use their download setting).

## Links in the PDF

With `\usepackage{hyperref}` in the document, links in the PDF can be clicked: a citation goes to its entry in the
references, and footnote marks, `\ref` numbers and the table of contents go to their target. Web addresses open in a
new window. Cmd/Ctrl-click still shows the place in the editor.

To list, after each reference, the pages that cite it (as in CVPR papers), load it as
`\usepackage[pagebackref,breaklinks,colorlinks]{hyperref}`. Click one of those page numbers to go to that page.

## PDF in its own window

The pop-out button in the PDF toolbar moves the preview into a separate window and gives the editor the full width.
Compile, Cmd/Ctrl + S (save and compile), SyncTeX, Download and "Back to editor" work from both windows.

**Outline**, the first button on the left of that window's toolbar, shows the PDF's outline beside it (open or closed is remembered). Click a
heading to go to it in the PDF; while you read, the section you are in is highlighted (its parent headings in
bold) and stays in view in the list. Chapters and sections start closed: the ▸ arrow opens one, ▾ closes it.
What you open or close is remembered for each project, also after compiling again. Headings are numbered (1, 1.1, …) and a gold line
separates the chapters; headings such as Abstract or References get no number. The outline comes from the PDF's
bookmarks, so the document needs `\usepackage{hyperref}`. Drag the outline's right edge to make it wider or
narrower (double-click the edge for the default width). Rest the pointer on a heading whose title is cut off and its
full title floats out in a glass bubble.

Cmd/Ctrl + F (or the magnifier button) searches the PDF in that window: every match is highlighted, Enter /
Shift + Enter moves between them, Esc closes the search.

The extra windows belong to the editor that opened them: closing the editor (or leaving it for the Projects page)
closes its PDF, chat and outline windows too. Closing the Projects page closes its Workspace AI window. Inside Maziar,
closing a project's window closes everything it opened, and closing Maziar's main window quits Maziar and closes every
Numenor window with it.

## Dim (darken) the PDF pages

In the PDF's ⋯ menu and in **Settings → Editor & LaTeX**: **−** and **+** make the pages lighter or darker in 5% steps
(0–60%), with the amount shown between them — handy for reading at night.

## Jump between source and PDF (SyncTeX)

- **→** (or Cmd/Ctrl + Shift + J, or right-click → **Show in PDF**) shows the cursor's text in the PDF.
- **←**, right-click in the PDF → **Show in editor**, or Cmd/Ctrl-click in the PDF jumps to the right file and line.
  In both right-click menus these items carry a gold **→** badge.
- A flashing gold **➜** marks the spot for a few seconds: in front of the found line in the PDF (Show in PDF), and at
  the start of the line in the editor (Show in editor).
Selecting text in the PDF never moves the editor by itself.

## PDF right-click menu

**Translate** the selected PDF text (with the AI model for "Search & translation"; pick the language in the popup,
it is remembered), **Copy**, **Show in editor**.

## Problems panel

The **Problems** panel in the bottom bar lists errors and warnings with file and line; click one to jump there.
Lines with problems glow in the editor.

## When the compile fails and there is no PDF

A window explains what went wrong: the cause, the file and line (with that part of the source), and how to fix it.
**Go to line** opens the place in the editor, **Full log** shows everything LaTeX wrote, and **Ask AI to fix it** sends
the error to the agent. Mistakes that LaTeX notices late, such as a `{` or a `\begin{…}` that is never closed, are
traced back to the line where they start.

If the automatic compile (every 2 minutes) fails, a small notification appears in the corner instead; **Show details**
opens the window. After closing it, click **Compile failed** in the bottom bar to open it again.

## Missing files

If a compile can't find a file the document uses (an `\input`, an image, a `.bib`), a red box above the PDF names
it and says what happened according to the project's history — moved where, or deleted, by whom and when — with
**Move it back** for moved files and folders.
