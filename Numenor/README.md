<p align="center">
  <img src="apps/frontend/public/numenor-logo.png" alt="Numenor logo" width="160">
</p>

# Numenor

A local LaTeX writing workspace: a project file tree, a code editor and a live PDF preview side by side,
with AI help for writing. It runs on your own computer — your projects stay in a local folder.

Numenor is also the second LaTeX editor inside
[Maziar](https://github.com/farhadsh1992/maziar-macos), the macOS paper-writing app it was built for,
but it runs perfectly well on its own.

## What it does

- **Look** — midnight-navy dark theme and warm off-white light theme with antique-gold accents (serif
  headings, monospaced source, white PDF paper in both). It follows the system appearance, or the app
  embedding it (Maziar sets `data-theme` on the page). Theme tokens live in `apps/frontend/src/app/theme.css`.
- **Colour styles** — besides Numenor's own navy and gold, a **Green** and a **Blue** "study notes" style
  (calm page, Georgia headings, a dark header band), each with a light and a dark look. Switch with the
  **Numenor | Green | Blue** pill on the Projects page and start page, or in the editor's Numenor Settings
  (Maziar: the Appearance menu). The choice is saved per browser, every open window follows it, and
  `?theme=green` / `?theme=blue` in the URL also works. It is applied before the first paint (`html[data-style]`).
- **Jelly Liquid Glass** — a fourth style (**Glass** in the pill): the window becomes translucent glass over a
  coloured backdrop, with springy "jelly" motion, pointer-following reflections and Numenor's gold accents. Customize
  it in the Projects page **Settings → Appearance** (live preview, 10 presets, your own presets with export/import,
  light/dark/scheduled appearance, transparency, blur, tint, gradient, reflection, refraction, borders, shadow,
  corner radius, jelly intensity and speed, OO-shee matching the glass). Respects Reduce Motion and Reduce
  Transparency.

- **Projects** — create projects from templates (ACL, CVPR, NeurIPS, ICML …), import a zip or an arXiv
  source, organize files and folders, upload images by drag-and-drop into any folder.
- **Project folders** — the Projects page shows where projects are stored; add more folders (e.g. one
  inside Google Drive, iCloud or Dropbox — detected automatically) or remove them, filter by folder, and
  choose where new projects go. Removing a folder only stops listing it; nothing is deleted.
- **Changes from other computers** — when a project lives in a synced folder (Google Drive, iCloud…) and
  is edited on another computer, the open editor picks up the new version within a few seconds (the
  cursor stays put), new and removed files appear in the file tree, and the Projects page refreshes when
  you return to it. If you had unsaved edits to that same file, nothing is overwritten: a bar asks whether
  to load the new version or keep yours.
- **Same project in two folders** — e.g. an old copy in this computer's own folder and the live one in a
  Google Drive folder: Numenor uses the most recently changed copy and says where the older one is (editor
  settings). The round **↻** next to each folder path on the Projects page (and next to the path in the
  editor settings) checks that folder again right away.
- **Move, download, delete** — **Move…** puts a project in another projects folder (moving it into a
  Google Drive folder uploads it to Google Drive; moving it out removes it from there); **Download**
  saves it as a .zip you can import again; **Delete** moves it to Trash (with Undo), and **Delete
  forever** in Trash removes it from disk.
- **Trash inside each project** — deleted files and folders go to **Trash** at the end of Project Files and can be put
  back complete (tags, comments, writing status). After **Empty Trash** they can still be put back for one day.
- **Locks** — right-click a file or folder → **Lock**: deleting, renaming, moving or unlocking it then asks for your
  lock password (Settings → General). Right-click also uploads files or a whole folder into the folder you clicked.
- **Compile and preview** — pdfLaTeX, XeLaTeX, LuaLaTeX, latexmk or Tectonic, with bibliography passes.
  BibTeX runs from the project folder like on Overleaf, so paths such as `\bibliography{./references}` work.
  The main file can be any `.tex` file, or a `.txt` / `.ltx` file that starts with `\documentclass` (as some
  Overleaf projects have); the choice is saved in the project, so it is the same for everyone.
  Opening a project compiles it and shows the PDF where you last left it. Edits save on their own a moment
  after you stop typing, and every 2 minutes the editor saves and recompiles if anything changed since the
  last compile (not while the window is hidden, or while a change from another computer is waiting for you).
- **Fast recompiles** — the helper files of the last compile are reused, so a normal recompile is one LaTeX pass, and
  temporary files stay out of the project folder.
- **Clear compile errors** — when a compile makes no PDF, a window explains the cause, the file and line, and how to
  fix it, also for mistakes LaTeX reports far from where they are (an unclosed `{` or `\begin{…}`).
- **PDF viewer** — keeps your page, position and zoom across recompiles; pinch or Cmd/Ctrl + scroll zooms
  around the pointer; fit width / fit page; Space + drag to pan. **Download PDF** asks where to save the
  file (a save dialog in Maziar and in Chrome/Edge; other browsers use their own download setting). It is also in
  the toolbar of the PDF opened in a separate window, which also has an **Outline** of the PDF (click a heading to
  go there; the section you are reading is highlighted; drag its edge to resize; cut-off titles show in full in a
  glass bubble on hover; needs `hyperref`) and its own Cmd/Ctrl + F search.
- **Links in the PDF** — click a citation to go to its reference, a page number after a reference (hyperref's
  `pagebackref`) to go to that page, and footnotes, the table of contents and web addresses too.
- **Source ↔ PDF (SyncTeX)** — the **→** button (or Cmd/Ctrl + Shift + J) shows the selected LaTeX in the
  PDF; **←** (or right-click the PDF → **Show in editor**, or Cmd/Ctrl-click) jumps from the PDF back to the right
  `.tex` file and line. Selecting text in the PDF never moves the editor by itself.
- **PDF right-click menu** — **Translate** (the selected text, with the AI model from Settings → AI & Models;
  pick the language in the popup, remembered), **Copy**, **Show in editor**, and the **OO-shee** actions (below).
  Select some text and right-click → **Show in PDF** to scroll the PDF to that part.
- **Inline chat (`%%?:`, `%%ai:`, `%%gpt:`)** — on a line of a `.tex` file type a command and your
  question, then press Enter. The command says who answers: `%%?:` the chatbot (the model set for it in AI &
  Models: local model, Apple, Ollama, OpenAI-compatible, Gemini — or Claude Code / Codex), `%%ai:` the agent
  (Claude Code with your own Claude account; it can read the project's files), `%%gpt:` the ChatGPT worker (the
  Codex CLI with your own ChatGPT account). The answer appears below as `%%?>` / `%%ai>` / `%%gpt>` comment
  lines, so the document still compiles. Ask for a change ("change all subsections into sections") and it
  proposes the edits with **Yes** / **No** buttons: Yes applies them, and either way the conversation is removed.
  A question line typed right under an answer follows up on it. Typing `%%` suggests the commands. Shift+Enter
  makes a normal new line. **Settings → Comments** changes the commands (each starts with `%%` and ends with a
  colon); the older `%%%chat:`, `%%%ai:`, `%%%chatgpt:` keep working. Settings → **Inline chat** shows whether
  Claude Code and Codex are installed and signed in. Only on the computer that owns the project.
  While OO-shee is on, these three go to OO-shee (each can be sent back to the inline chat in Settings → OO-shee →
  Commands).
- **OO-shee, the AI assistant** — a floating animated icon (Orbit Ring around the Númenor star, Sun, or a still
  Star; size, speed, glow, opacity, position and animations in **Settings → OO-shee → Appearance**) in the editor and
  in the PDF window turns into a frosted-glass ask box; once there is a conversation a sheet of glass grows up from it
  with the chat (accent bubbles for your messages, answers that type in word by word). The two windows share the
  conversation. The panel can be dragged, resized and minimised. Closing and reopening it starts a new chat; the history button
  opens the previous ones. Asked to change something throughout a file (figure paths, `[htbp]` → `[t!]`), it
  proposes every place as one diff to approve. It can also open in
  a separate window (Settings → OO-shee → Appearance → Open OO-shee in, or ⧉ in the panel). Answers use Markdown, KaTeX maths and highlighted
  LaTeX/BibTeX, with Copy / Insert / Replace on each code block.
  - **Providers:** the logo left of the ask box chooses the provider (two-finger scroll, Alt+↑/↓, click or the list):
    Apple Intelligence, Claude (Claude Code), OpenAI Codex, the Claude API (key in the macOS Keychain), the AI & Models
    providers (OpenAI-compatible, Gemini, Ollama, the built-in model, Gemini CLI) and custom OpenAI-compatible servers
    (LM Studio, llama.cpp, MLX …).
  - **Commands in the source:** `%%fix:`, `%%rewrite:`, `%%cite:`, `%%math:`, `%%latex:`, `%%explain:`,
    `%%translate:`, `%%summarize:`, `%%review:`, `%%search:`, `%%compile:`, `%%project:`, `%%claude:`, `%%codex:`,
    `%%gpt:`, `%%apple:`. They are LaTeX comments and run only on Enter, ⌘↩ (Settings → Shortcuts) or **▶ Run**.
    LaTeX answers come in a box with Insert below / Replace the text / Open in OO-shee.
  - **Suggestions while typing:** `%%` command menu, tasks that fit the cursor's place, and ghost text (Tab).
  - **Project knowledge:** hybrid retrieval over the project (BM25 + local vectors + exact LaTeX/label/citation
    matches + structure, optional embeddings), updated incrementally and kept on this computer. A LaTeX knowledge
    base (Wikibooks LaTeX/Mathematics, Overleaf's 30-minute guide, CTAN pages you add) is fetched only where
    robots.txt allows and is cited with its licence.
  - **Search:** academic search in arXiv, Crossref, OpenAlex, Semantic Scholar, PubMed and CTAN. Web search goes
    through SerpApi, Brave or Tavily with your key. BibTeX is only built from registry records (doi.org, arXiv) and
    never written by a model.
  - **PDF right-click → OO-shee:** Ask, Explain, Rewrite, Check grammar, Explain the equation, Find references,
    Improve the caption, Locate the source, Suggest corrections. SyncTeX maps the selection to its source.
  - **Approval:** every change is a diff to **Approve** / **Reject** / **Edit**. Applying saves a checkpoint first,
    and **Undo** restores it. Permissions (read, edit, create, compile, external queries) and privacy (local only,
    context limit, what was sent, prompt-injection guard) are in Settings → OO-shee.
  - **Project is Done** (✓ in the OO-shee header): a whole-project review covering compile log, references,
    citations, figures, captions, labels, TODOs, acronyms, terminology, notation, duplicated paragraphs,
    typography, spelling, grammar and an optional AI pass over the prose. The report has filters and approval one
    by one or in bulk, and exports to Markdown or JSON. Applying it saves a checkpoint, applies only the approved
    corrections, recompiles, names any new error next to the change that caused it, and can revert a file or
    everything.
- **Automatic labels** — finish a `\section{…}` line (also `\chapter`, `\subsection`, `\subsubsection`) or an
  `equation` / `multline` and Numenor adds `\label{sec:…}` / `\label{eq:…}` with a name the AI picks (model: AI & Models →
  Model for each task → **Automatic labels**; without AI, headings are named from their title and equations `eq:1`, …).
  Names are kept unique in the project; starred headings and `\nonumber` equations are skipped. Undo removes one;
  Settings → Editor → Automatic labels turns it off.
- **Chat & agent panel** — the model in use is shown above the message box and can be changed there (the same
  choice as AI & Models → AI chat & agent). Sending empties the message box. BibTeX in an answer is always shown clean — one field
  per line, indented with a tab, in a code block. **📎 Attach** (or drop / paste into the box) adds pictures, videos (sent as
  6 still frames), PDFs (their text), tables (CSV/TSV) and text or code files; pictures need a model that can see.
- **Help** — **Settings → Help** (in the editor, and in the Projects page settings) has a page for every part of
  Numenor, a search field and an **Ask about Numenor** box: hybrid search (SQLite full-text BM25 + vector similarity)
  finds the best help sections and the AI answers from them, with numbered references that open the source section
  (model: AI & Models → Model for each task → **Help questions**; without AI you still get the matching sections).
  The help index (`help-index.sqlite` in the state folder) rebuilds itself whenever the help pages (`docs/help/`) or
  this README change.
- **Check Spelling** — select one word and right-click → **Check Spelling**. The Ask AI model in Settings → AI & Models checks the word with nearby context. Click a correction or alternative to replace only that word.
- **Ask AI on selected text** — select text in the editor, right-click → **Ask AI** (first in the menu, in gold; or
  Cmd/Ctrl + Shift + I). The box under Ask AI in the menu takes a sentence for the AI ("add these points
  into it", "make it shorter"…); press Enter and the window opens with the AI following it.
  The top of the window shows the model in use; pick another there and it runs again with that model (the same
  choice as Settings → AI & Models → Ask AI, also used by Check Spelling). The window's **Apply box** (closed by
  default) takes an order for changing a project file — "add this citation to refs.bib"; type `file` + Tab to pick a
  file — and **Apply** turns it into small edits that open in the review view to accept or discard.
  A window shows the AI's rewrite, which you can edit, then **Copy**, **Replace text** (puts it in place of the
  selection) or **Rewrite** (again, optionally with an extra instruction such as "shorter"). The model and the
  instructions (default: a clear, professional academic style that keeps LaTeX commands, citations and math)
  are set in **Settings → AI & Models**. Only on the computer that owns the project.
- **Keyboard shortcuts** — **Settings → Shortcuts** changes them: Comment rules (Cmd/Ctrl + . — starts a `%%`
  comment and lists the comment rules), ask the agent (Cmd/Ctrl + I — starts a `%%ai:` line), ask the chatbot /
  ChatGPT (no key by default), Ask AI (Cmd/Ctrl + Shift + I), Save, comment lines, and Show in PDF. Saved per
  browser.
- **Settings are kept** — font, size, bold, text colour, PDF dimming, shortcuts, chat commands and
  language are saved on this computer (`ui-settings.json` in the state folder) as well as in the browser, so they
  survive Numenor starting on another port. Only these preferences are stored there (never keys, passwords or
  invite links); invited people can't read them, and they are never put in a project.
- **Dim PDF pages** — in the PDF's ⋯ menu and Settings → Editor & LaTeX: **−** / **+** lighten or darken the pages
  by 5% (0–60%), with the amount shown between them.
- **Clear selection** — selected text is highlighted on top of the coloured bands of tables, figures, equations and
  section headings, so a selection there is easy to see.
- **LaTeX command menus** — **Section**, **Format**, **List**, **Equation** and **Insert** above the text hold the common
  commands (`\chapter`, `\textcolor`, `align`, Greek letters, theorems, footnotes, …), with the package each one needs.
  Selected text is wrapped in the command. The same commands are suggested while typing.
- **Images in the editor** — click an image in the file list, or Cmd/Ctrl + click its `\includegraphics` path, to open it over
  the text with zoom, **Insert figure** and **Copy path**.
- **Path and citation suggestions** — `\includegraphics{` and `\input{` list full project paths (with a picture of images);
  `\cite{` finds sources by key, author, title or year. **✦ Ask AI which source fits this sentence** picks from your own
  `.bib` files, and **✦ Find new papers with OO-shee** looks for others.
- **Select a whole block** — right-click inside a table, equation, figure or (sub)section in the editor →
  **Select Table / Equation / Figure / Section** selects all of it (every enclosing section level is offered).
- **Search (Cmd/Ctrl + F)** — searches where you last clicked: in the source (`.tex`, `.txt`, `.bib` … with
  next / previous / replace) or in the compiled PDF (every match highlighted, the current one in orange,
  Enter / Shift + Enter to move, Esc to close; text selected in the PDF is searched right away).
- **Missing files** — if a compile can't find a file the document uses (an `\input`, an image, a `.bib` —
  say one was dragged into the wrong folder or deleted by mistake), a red box above the PDF names it and
  says what happened according to the project's history (moved where, or deleted, by whom and when), with
  **Move it back** for moved files and folders. Moving a file onto one that already exists is refused.
- **Problems panel** — errors and warnings with file and line; click one to jump there. Problem lines
  glow in the editor.
- **Tabs for open files** — every opened file gets a tab under the editor toolbar (raised pill for the current
  tab, drag to reorder, remembered per project). A single click in Project Files opens an italic *preview* tab that
  the next one replaces; double-click or typing keeps it. ⌘T (or the + groove) opens a file by name, ⌘W closes
  (asking Save / Don't Save / Cancel for unsaved changes, shown as a dot), ⌘⇧] / ⌘⇧[, ⌥⌘→ / ⌥⌘← and ⌘1–⌘9 move
  between tabs. Right-click a tab: Close, Close Others, Pin, Duplicate, Reveal in Finder, Copy Path; right-click the
  bar: stacked or scrolling tabs when they don't fit, only the current tab with counters, compact bar, tab style.
  Switching files saves the file you leave at once.
- **Editor** — LaTeX highlighting (`\chapter` headings get their own orange band, above the section colours), folding, autocompletion, Cmd/Ctrl + / to comment lines, `%%%` notes
  shown in bold green, zoom with Cmd/Ctrl + scroll or Cmd/Ctrl + = / −.
- **Tags** — Settings → Tags holds the project's tags (name, colour, description). Right-click a heading in either
  Outline to tag the section, or use the tag button next to a TXT file in Project Files; tags show as coloured chips,
  their description on hover, and clicking one in the Outline filters it. Saved in project.json.
- **Writing status** — use the trailing button on a TXT file in Project Files to mark it To do, In progress, or Done. The optional note and date live in project metadata and follow in-project renames and moves.
- **Source comments** — select text and choose **Add Comment** from the editor menu. The bottom-bar **Comments** button shows this file or the whole project, and note rows and gutter bubbles jump back to the passage. Comments live in project metadata.
- **LaTeX structure** — the file sidebar's **Outline** lists the whole project in reading order: the main file
  with every `\input` / `\include` / `\subfile` spliced in where it is included (other `.tex` files after it), and
  highlights the section the cursor is in. Clicking a section in another file opens that file there. Clicking a
  section shows it in both the editor and the compiled PDF (clicking a PDF
  bookmark also moves the editor); the **↑ / ↓** buttons in the Outline header go to the previous / next
  section. Headings are numbered like LaTeX numbers them (starred ones not, letters after `\appendix`), with a
  gold line between chapters — in the PDF window's outline too. Drag the divider above Outline to resize it, or open it in a floating window in Maziar.
- **Indentation** — Overleaf-style: environment content (figure, table, lists, …) and `.bib` entry fields are
  indented automatically on Enter, in inserted snippets and completions, and `\end{…}` moves back out as you type
  it. Tab / Shift+Tab indent and outdent; Cmd/Ctrl+Alt+\\ re-indents the selection. TXT files use LaTeX syntax colors and tools by default. The **LaTeX mode** button beside a TXT tab toggles extra heading, note, equation, table, and figure highlighting.
  Display equations and tables have gutter folds and right-click previews. **View in PDF** uses the
  last compiled PDF for project macros and complex table formatting. Use **Insert → Insert Table**
  to choose the number of data rows and columns and add an optional header. **Insert → Longtable group row + end**
  adds a bold `\multicolumn` group row followed by `\end{longtable}` and `\endgroup`.
- **LaTeX editor settings** — under **Numenor Settings → Editor / LaTeX**, control heading, equation,
  table, and note styling, equation and table folds and previews, and the Outline independently.
  Comment headings such as `%%h1/g> Experiments` support sizes `h1` through `h5` and green, red,
  blue, purple, and orange (`g`, `r`, `b`, `p`, `o`). Use `%%h2/>` for the normal editor text color.
  **Numenor Settings → Comments** sums these rules up, next to the inline chat commands.
- **Suggestions while typing** — `%%` lists the inline chat commands, every heading marker and the `%%%` note; `\ref{` (and `\eqref`,
  `\cref`, …) lists the labels of all project files; `\cite{` (and `\citep`, `\citet`, …, also after a comma)
  lists the keys of the project's `.bib` files with author and year; `\label{` proposes a name from its place
  (`fig:`, `tab:`, `eq:`, `sec:` plus words of the caption or heading); `\includegraphics{`, `\input{`, `\include{`
  and `\bibliography{` list the full path of every matching file.
- **AI & Models** — open **Numenor Settings → AI & Models** to configure a provider. Click the glowing star
  in the editor toolbar to open **Chat**. AI starts Off. Choose a managed Qwen3 model, Apple's system model, Ollama, an OpenAI-compatible endpoint
  such as a llama.cpp server, or Gemini. Provider selection and remote connection tests are explicit.
  Credentials are stored in macOS Keychain. Re-enter credentials from older Numenor releases here.
  **Model for each task** lets each part of Numenor use its own model (Ask AI, the inline chatbot, the AI chat
  and agent, search and translation, figures, template transfer, automatic labels); by default each follows the active provider.
  Every task can also use a command-line tool signed in with your own account: **Claude Code**, **Codex** (ChatGPT),
  the **Gemini CLI** (Google) or **Muse Code** (Meta's `muse`, run read-only with `muse exec`). Pictures (figures) are handed to the tool as files; the agent answers directly
  instead of making tool calls. Numenor never stores these sign-ins — each person who installs it signs in to
  their own tools. **Set up** next to each tool (Settings → AI & Models → **Command-line tools**, and Settings →
  Inline chat) checks that it is installed and signed in on this computer, asks it a short test question and turns
  it on; if something is missing it says what, with the Terminal commands to copy. Claude Code offers its model
  aliases and Codex the models your ChatGPT account can use (`codex debug models`); if Codex's own default model
  isn't available to the account, Numenor picks a listed one by itself. Codex runs with a chosen thinking effort
  (default medium) and without the user's Codex MCP servers.
  **Turn off** stops Numenor from using it. (Claude Code and Codex start on; the Gemini CLI and Muse Code start off.
  Muse Code has no sign-in check, so a missing sign-in shows up the first time it answers.)
- **Managed models** — on Apple Silicon with macOS 14+, **Download & Install** prepares the pinned
  [llama.cpp runtime](https://github.com/ggml-org/llama.cpp/releases/tag/b6500) and verifies a Qwen3
  GGUF model before installation. Files live in Application Support. The catalog lists download size.
  The model uses additional memory while running, starts on demand at 2,048 tokens of context, and
  unloads after two idle minutes. Interrupted downloads can be retried. Removing the active model
  switches AI Off. Apple Foundation Models requires macOS 26+ and an available Apple Intelligence model.
  Standalone Numenor uses the macOS Swift tools to prepare its Keychain and Apple Intelligence helper.
- **Share a project with people** — **Share** in the editor's top bar: add each person by name and
  email, choose **Can edit** or **Can view**, and they get their own link (copied, or sent with
  **Email**; set up **Email invites** once in the Share dialog — Gmail, Outlook, iCloud or any SMTP server,
  with an app password kept only on this computer in `mail-settings.json` — and Numenor emails each person
  their link itself when you invite them). Each person also gets an **8-character access code** (shown next to
  their name, included in the email and in the copied text; **New code** replaces it). The link alone opens
  nothing: in a browser the code is asked each time the link is opened (the sign-in lasts 12 hours in that
  tab), while their own Numenor asks once and remembers it. Ten wrong codes lock that link for 15 minutes. The list shows who has access and when they last opened it; change anyone's rights or
  **remove their access** at any time — their link stops working at once, even in an open editor. Sharing
  goes through a public link (Cloudflare Tunnel if `cloudflared` is installed, else ngrok if you have an
  ngrok account token, else localtunnel) while Numenor runs. Invited people only ever reach that one
  project — not your other projects, your folders or your AI key. Temporary tunnel addresses change each
  time sharing starts; under **Same link every time** in the Share dialog, paste the fixed address your free
  ngrok account includes (dashboard.ngrok.com/domains) and links keep working after a restart (saved in
  `share-settings.json` in the state folder). If sharing was on when Numenor stopped (a restart, an update,
  quitting Maziar), it starts again by itself; only **Stop sharing** turns it off for good.
- **See who's here** — everyone who has the project open shows in the editor's top bar (initials and name
  in a coloured ring; hover for their access and the file they're in). Their cursor in the text has the
  same colour and their name on it, and the owner joins live editing automatically as soon as someone else
  is in. Click someone's name to jump to them: Numenor opens the file they're in and scrolls to their
  cursor, which flashes.
- **Shared with me** — on the Projects page, click **Add shared link** (left sidebar) and paste an invite
  someone sent you with its access code (asked only this once); the project stays listed under Shared with me, showing whether its owner's computer is reachable; **Open** opens it in the owner's Numenor.
- **Copies in Google Drive, SharePoint and other folders** — **Copies** in the editor's top bar keeps the
  project copied into any number of folders: a Google Drive folder, a SharePoint / Teams library or
  OneDrive (synced to the Mac by the OneDrive app — in SharePoint click **Sync** or **Add shortcut to My
  files**), Dropbox, iCloud or any other folder. Every save (yours or an invited person's) and every new PDF
  updates all copies a few seconds later, and the cloud apps upload them with the account they're signed
  in with — Numenor stores no cloud passwords. A copy only removes files it put there itself, so other
  files in a shared folder are left alone. Kept per computer in `sync-targets.json` in the state folder.
- **Version and updates** — the version (e.g. *Beta 1.0.5*) is shown at the bottom of the Projects page.
  Numenor checks GitHub when it opens and every few hours; when a newer version is there it shows
  **Update available**, and **Update now** downloads it (`git pull` in a git clone, otherwise the source
  archive), installs, rebuilds and restarts — projects and settings are not touched. Every update published
  to GitHub raises the version.
- **History** — every save, by you or by the people you share with, is recorded per project
  (`.numenor-history/` inside the project): who changed which file, when, and the exact lines added and
  removed, with **Restore** for any version.
- **PDF in its own window** — the pop-out button in the PDF toolbar moves the preview into a separate
  window and gives the editor the full width; sync, compile and "Back to editor" work from both windows.
  Helper windows (PDF, chat, outline, Workspace AI) close when the window that opened them closes; inside
  Maziar, closing the main window quits Maziar and closes all Numenor windows.
- **Cmd/Ctrl+S saves and compiles** — the open file is saved first, then the PDF is compiled.
- **Spelling and grammar** — LaTeX-aware (commands, math, citations and paths are skipped). This uses
  macOS's own checker and is available when Numenor runs inside Maziar. **Spelling** in the bottom bar
  turns red when there are mistakes; click it for the list (word, suggestions, line — click to jump),
  your spelling vocabulary, and *Turn off spelling*. Right-click an underlined word → *Add to spelling
  vocabulary* to treat it as correct from then on (kept on this computer in `spell-vocabulary.json`).

## MAX Agentic integrations

Use the [MAX Agentic setup guide](docs/MAX-Agentic.md) to connect Numenor projects and Maziar's reference library. Use **Numenor Settings → MCP access** to approve clients and **Tasks** to review proposed changes.

## Requirements

- Node.js 18 or newer (with npm)
- A TeX distribution for compiling: TeX Live / MacTeX (recommended, includes `latexmk` and `synctex`)
  or Tectonic
  - macOS: `brew install --cask mactex` · Ubuntu/Debian: `sudo apt-get install texlive-full`

## Run it

```bash
git clone https://github.com/farhadsh1992/numenor.git
cd numenor
npm install
npm run build
npm start
```

Then open <http://localhost:8787>. On macOS, open **Settings → LaTeX compilers** to check
which engines Numenor can use. With Homebrew available, **Install MacTeX** installs the full
TeX Live distribution without the GUI apps and macOS requests administrator authorization.
**Install Tectonic** installs Tectonic separately. Use **Refresh compiler status** after a
manual installation.

For development with hot reload use `npm run dev`
(frontend on <http://localhost:5173>, backend on 8787).

## Configuration

Set these as environment variables before `npm start` (all optional):

| Variable | Meaning |
|---|---|
| `NUMENOR_DATA_DIR` | Where projects are stored (default `./data`) |
| `PORT` | Server port (default `8787`) |
| `NUMENOR_HOST` | Address to listen on (default `0.0.0.0`; `127.0.0.1` = this computer only) |
| `NUMENOR_MINERU_API_BASE`, `NUMENOR_MINERU_TOKEN` | MinerU service for PDF → LaTeX template transfer |
| `NUMENOR_TUNNEL` | Start a share link at launch: `auto`, `cloudflared`, `ngrok` or `localtunnel` (or use the Collab tab) |
| `NUMENOR_COLLAB_TOKEN_SECRET` | Secret for signing invite links (default: a random one created per install) |
| `NUMENOR_STATE_DIR` | Where per-computer sharing state lives (`invites.json`, `shared-with-me.json`); default: the data folder |
| `NUMENOR_OWNER_NAME` | Your name in project history (default: `Owner`) |
| `NUMENOR_UPDATE_REPO` | GitHub repository updates come from (default `farhadsh1992/numenor`) |
| `NUMENOR_CLAUDE_CLI`, `NUMENOR_CODEX_CLI`, `NUMENOR_GEMINI_CLI`, `NUMENOR_MUSE_CLI` | Paths to the `claude` / `codex` / `gemini` / `muse` command-line tools for inline chat, Ask AI and any task set to them (default: found automatically) |
| `NUMENOR_SUPERVISED` | `1` = after an update, exit with code 75 and let the app running Numenor (Maziar) restart it |

OO-shee needs no environment variables. Its settings (Settings → OO-shee) are kept per computer in
`ooshee-settings.json` next to the other AI settings. Its API keys (Claude API, web search, custom endpoints,
embeddings) go into the macOS Keychain (on other systems they are kept only in memory, until the server
stops). Conversations, checkpoints, reviews and the knowledge-base cache are kept per
computer in `<NUMENOR_STATE_DIR>/ooshee/`, never inside a project.

The AI endpoint, key and model can also be entered in the Settings panel in the browser. Older
`OPENPRISM_*` variable names still work.

## Project layout

```
apps/frontend   React + Vite interface (editor, PDF viewer, panels)
apps/backend    Fastify server: projects, compile, SyncTeX, AI, collaboration
templates       Conference templates
```

## Credits and license

Numenor is a modified version of OpenPrism by OpenDCAI and contributors, used under the MIT License.
See [LICENSE](LICENSE). The Numenor changes are by Farhad Shadmand and are released under the same
license.
