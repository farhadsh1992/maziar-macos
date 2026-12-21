# AI writing tools

Keywords: Ask AI, instruction, tell the AI, prompt, add to text, extend, rewrite, improve, polish, paraphrase, replace, spelling, check spelling, synonym, alternative word, chat, agent, attach, image, video, PDF, table, CSV, file, upload, automatic labels, label name

## Ask AI on selected text

Select text, then right-click → **Ask AI** (gold, first in the menu) or press Cmd/Ctrl + Shift + I. A window shows the
AI's rewrite, which you can edit. **Rewrite** (left) asks again, optionally with an extra instruction such as
"shorter"; **Copy** and **Replace text** (right) copy it or put it in place of the selection. While the AI works, a
gold light runs around the text box. The model is shown at the top of the window and can be changed there. The
default instructions ask for a clear, professional academic style that keeps LaTeX commands, citations and math;
change them in **Settings → AI & Models → Ask AI**.

## Telling the AI what to do with the selection

Under **Ask AI** in the right-click menu there is a box: type what you want before sending, for example "add these
points into it: …", "make it shorter", "turn it into a list" or "translate to German", then press Enter (or ➤).
Right-clicking **Ask AI** itself also jumps to that box. The Ask AI window opens with your sentence, the AI follows
it (it takes priority over the default instructions), and you can edit the sentence there and press **Rewrite** to
try again. Clicking **Ask AI** with an empty box gives the normal rewrite.

## Check Spelling (one word, with the AI)

Select one word, right-click → **Check Spelling**. The Ask AI model checks the word in its sentence and suggests a
correction (if it is misspelled) and up to three alternative words that fit. Click a suggestion to replace the word.

## The chat & agent panel

Click the glowing star in the editor toolbar. **Chat** answers questions about your document (it reads the current
file or the selection). **Agent** has tasks — Polish, Rewrite, Structure, Translate (the selection, the file or the whole
project), Search arXiv (papers with BibTeX entries) and Custom — and proposes edits as a diff you accept or reject. In
tools mode it can work across the project's files (and add a figure you attach). The model in use is shown above the message box and
can be changed there (the same choice as AI & Models → AI chat & agent). Sending a message empties the message box,
ready for the next one.

BibTeX in an answer (ask the chat for a citation, or use Search arXiv) is always shown clean: each entry in a code
block, one field per line, every field indented with a tab — ready to copy into your `.bib` file.

## Attaching files in chat and agent

Click **📎 Attach** above the message box, or drop or paste files into it:

- **Pictures** are sent to the model (scaled down). They need a model that can see — most remote models and the
  Claude / Codex / Gemini command-line tools; the local models can't.
- **Videos** are sent as 6 still frames spread over the video.
- **PDFs** are sent as their text (first 40 pages). A scanned PDF has no text — attach its pages as pictures.
- **Tables** (CSV, TSV) and **text or code files** (.tex, .bib, .txt, .md, .json …) are sent as text. Save Excel
  sheets as CSV first.
In agent tools mode only text files are read; a picture there is added to the project as a figure.

## Automatic labels

When you finish a heading line (`\chapter`, `\section`, `\subsection`, `\subsubsection`) and move off it, or leave an
`equation` / `multline` environment, Numenor adds `\label{sec:…}` / `\label{eq:…}` (also `ch:`, `subsec:`,
`subsubsec:`). The AI picks the name (choose its model in **Model for each task → Automatic labels**); without AI,
headings are named from their title and equations `eq:1`, `eq:2` …. Names stay unique in the project. Starred
headings, `\nonumber` / `\notag` equations and `align`-type environments are left alone, and only your own typing
triggers it. Cmd/Ctrl + Z removes a label you don't want; **Settings → Editor & LaTeX → Automatic labels** turns it off.
