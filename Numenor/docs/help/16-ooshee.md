# OO-shee, the AI assistant

Keywords: OO-shee, chat history, history button, previous chats, new chat, change all, replace everywhere, figure paths, htbp, assistant, AI assistant, separate window, popup window, pop out, floating icon, orbit ring, sun, star, chat panel, ask box, glass, options, jump to latest, provider, Apple Intelligence, Claude, Codex, %%fix:, %%rewrite:, %%cite:, %%math:, %%latex:, %%explain:, %%translate:, %%summarize:, %%review:, %%search:, %%compile:, %%project:, ghost text, autocomplete, RAG, retrieval, knowledge base, web search, arXiv, Crossref, BibTeX, Project is Done, review, proofreading, approve, checkpoint, undo, revert

## What OO-shee is

OO-shee is Númenor's assistant. It knows the project: the open file, the selection, the other chapters, the
bibliography, the compile log and the PDF. Its icon floats in the editor and in the PDF window. Click the icon to open
the chat. The PDF window continues the conversation you have in the editor.

OO-shee works only on the computer that owns the project, not for invited people. It **never changes a file without
your approval**. Each change it suggests is shown as a diff with **Approve**, **Reject** and **Edit**. Applying a
change first saves a checkpoint, so **Undo** can put the files back.

## The icon

Settings → OO-shee → Appearance:

- **Style:** Orbit Ring (a gold ring around the Númenor star), Sun, or a still Star.
- **Colours, size, animation speed, glow and opacity.**
- **Position:** which corner.
- **Fade when not in use.**
- **Animations:** off keeps the icon still.
- **Show in the LaTeX editor / Show in the PDF window.**

The icon shows what OO-shee is doing:

| What you see | What it means |
|---|---|
| A brighter ring | listening |
| Faster orbiting | thinking |
| Particles | searching or reading the project |
| Pulses | preparing an edit |
| A segmented ring | compiling |
| A gold glow | waiting for your approval |
| A flash | done |
| A red pulse | an error |

The icon also stays still when macOS asks to reduce motion.

## OO-shee in a separate window

OO-shee can open in its own window instead of a panel over the page. The window can sit beside the editor or on
another screen.

- **Always:** Settings → OO-shee → Appearance → **Open OO-shee in** → **A separate window**. Clicking the icon then
  opens the window, or brings it to the front if it is already open. The PDF right-click menu, inline
  **Open in OO-shee** and the shortcut that opens OO-shee also go to the window.
- **Once:** **⧉** in the panel's header moves the panel into a window. The setting stays as it was.

The window shares the conversation with the editor and the PDF window. Insert, Replace, opening files and compiling
work as they do in the panel, through the editor window. The window closes when the editor window closes.

## The chat panel

Clicking the icon turns it into the ask box, a frosted-glass capsule ("Ask OO-Shee"). When there is a conversation, a
sheet of glass grows up from the box with the chat inside. Its top fades into the page. The chat is at most 60% of the
window's height until you resize it. Your messages show as tinted bubbles on the right. OO-shee's answers are plain
text across the full width and type in word by word; click an answer to show all of it at once. When you scroll up, a
round **⌄** button above the box jumps back to the newest message.

- **Header (the small glass bar on top):** drag it to move the panel. Drag the bottom-right corner to resize it. **−**
  minimises the panel and **⤢** makes it larger. **⧉** opens OO-shee in a separate window instead.
- **New chat:** closing OO-shee and opening it again starts a new chat, and so does **+**. If an answer is still being
  written when you close it, the chat is kept so you don't lose the answer. **−** (minimise) also keeps the chat.
- **Chat history:** the clock button in the header, or in the empty ask box, opens the history window. It lists your
  previous chats by day. Click one to continue it, or rename or delete it. A search box appears when there are more
  than five chats.
- **The box:** Enter sends and Shift+Enter makes a new line. While an answer is being written, Esc or the red button
  stops it. Drop files on the box to attach them; they show as chips above it.
- **⌄ in the box:** shows or hides the options below. A small dot on it means an option differs from the default. The
  options also show which provider answers, and whether it is on this Mac or external (an external provider also puts
  an orange ring around its logo).
- **📎 Attach:** attaches files.
- **Context:** Automatic, the selection and open file, or the whole project (agent).
- **Mode:** Automatic, Academic writing, LaTeX expert, Mathematics, Research, Citations, Proofreader, Project reviewer,
  Compilation debugger or Project agent.
- **Reasoning:** Fast, Standard or Deep reasoning.
- **RAG and Web:** turn project retrieval and web search on or off for the next questions.

Answers render Markdown, mathematics (KaTeX) and highlighted LaTeX/BibTeX code. Each code block has **Copy**,
**Insert** (at the cursor) and **Replace** (the selection). Below an answer:

- its sources (`file:line`, documentation pages, papers);
- the steps the agent took;
- which provider answered, and what was sent to it.

## Asking for a change in a file

Say what to change and name the file, for example:

- "Change the address of the figures from Figures/ to ../assets/figures2/ in 11-evaluation.txt"
- "Change htbp to t! for all tables and figures in 11-evaluation.txt"

You don't need the folder name if only one file has that name. If you name no file, OO-shee uses the open one. It
changes every matching place in one go and shows them together as one diff. Nothing is written until you press
**Approve**. If a suggested change doesn't fit the file, OO-shee tries once more by itself; if that fails too, it says
that nothing was changed.

## Choosing the AI provider

The logo left of the ask box is the provider:

- Scroll over it with two fingers, or press Alt+↑/↓, to step through the providers.
- Click it for a list. Automatic means the first ready provider in your order.

Settings → OO-shee → AI Providers lists the providers:

- **Apple Intelligence:** on this Mac.
- **Claude:** Claude Code, signed in with your Claude account.
- **OpenAI Codex:** signed in with your ChatGPT account.
- **Claude API:** needs an API key from the Anthropic Console, kept in the macOS Keychain.
- **OpenAI-compatible, Gemini, Ollama, the built-in local model and the Gemini CLI:** set up in Settings → AI & Models.
- **Your own servers:** add custom OpenAI-compatible endpoints for LM Studio, llama.cpp, MLX and similar.

**Test** sends a short real question. A provider that isn't ready says what it needs.

A Claude or ChatGPT subscription does not by itself give API access. OO-shee uses the official command-line tools you
signed in to, or an API key you add.

## Commands in the source

Type a command on its own line, then press Enter (or ⌘↩, or click **▶ Run**). Commands are LaTeX comments, so the
document still compiles, and nothing runs until you ask.

| Command | What it does |
|---|---|
| `%%fix:` | fixes the text below or the compile error |
| `%%rewrite:` | rewrites the paragraph below |
| `%%cite:` | verified references and BibTeX |
| `%%math:` | writes mathematics |
| `%%latex:` | tables, figures, TikZ, … |
| `%%explain:` | explains the text below |
| `%%translate:` | translates the text below |
| `%%summarize:` | summarises the section below |
| `%%review:` | reviews the section below |
| `%%search:` | searches the web and the literature |
| `%%compile:` | explains the last compile errors |
| `%%project:` | a task across the whole project |
| `%%claude:` / `%%codex:` / `%%gpt:` / `%%apple:` | asks that provider |

With a selection, a command works on the selection.

The answer appears as comment lines below the command:

- **A suggested change** gets **Yes / No** buttons.
- **LaTeX** comes in a box with **Insert below**, **Replace the text**, **Open in OO-shee** and **Dismiss**.

Settings → OO-shee → Commands can turn commands off and choose what happens with LaTeX: ask each time, insert below, or
open in OO-shee.

`%%ai:`, `%%?:` and `%%gpt:` go to OO-shee while it is on. Each one can be sent back to the older inline chat in
Settings → OO-shee → Commands.

## Suggestions while you type

- Typing `%%` lists the commands.
- After a command, OO-shee suggests tasks that fit the place. For example, under a figure it offers to improve the
  caption, and after a compile error it offers to fix it. It also suggests instructions you used before.
- Grey ghost text completes the line. Tab accepts it and Esc drops it.
- In the menu, ↑/↓ choose and Enter or Tab inserts.

The run key can be changed in Settings → Shortcuts ("Run the OO-shee command", "Open OO-shee"). Settings → OO-shee →
Intelligent Autocomplete turns each kind of suggestion on or off and sets the delay and the number shown.
**Suggestions come from** this computer (instant and private) or the active AI provider.

## PDF actions

Select text in the PDF (docked or in its own window) and right-click. Under **OO-shee** you can choose:

- Ask, Explain, Rewrite, Check grammar, Explain the equation;
- Find references, Improve the caption, Locate the source, Suggest corrections.

SyncTeX finds the LaTeX source of the selection, so a suggested change is made in the `.tex` file. As always, it only
happens after you approve it.

## Project retrieval and the LaTeX knowledge base

OO-shee searches the project with hybrid retrieval and sends only the passages a question needs. The search combines
word search (BM25), local similarity vectors, exact matches of labels, citation keys and LaTeX commands, and section or
file names. Optional embeddings from a server you choose can be added in Settings → OO-shee → Adaptive RAG. The index
updates itself when files change, and it stays on this computer.

The LaTeX knowledge base answers LaTeX questions from documentation that is downloaded once and kept on this computer.
By default it holds Wikibooks "LaTeX/Mathematics" (CC BY-SA 4.0) and Overleaf "Learn LaTeX in 30 minutes". You can add
CTAN package manuals or other pages in Settings → OO-shee → Knowledge Base. A page is fetched only when the site's
robots.txt allows it, and answers link to their sources.

## Web search, papers and BibTeX

- **Academic search:** arXiv, Crossref, OpenAlex, Semantic Scholar, PubMed and CTAN. No key is needed. Turn each one on
  or off in Settings → OO-shee → Academic Research.
- **Web search:** needs an API key for SerpApi (Google results), Brave Search or Tavily, kept in the Keychain. Set it in
  Settings → OO-shee → Web Search. Google's own Custom Search API no longer takes new customers, so it isn't offered.

OO-shee never invents papers, authors, years, DOIs or BibTeX:

- Each BibTeX entry comes from the registry's own record (a DOI resolved at doi.org, or the arXiv API) and says where it
  was checked.
- An entry a model wrote by itself is removed.
- Several entries come in one block, ready to approve into your `.bib` file.

## Project is Done (the completion review)

Click ✓ in the OO-shee header (or type `%%project: Project is Done`). OO-shee checks every file for:

- compile errors and warnings;
- cross-references, citations and the bibliography;
- figures, captions and labels;
- TODOs and placeholders;
- acronyms, terminology and notation;
- duplicated paragraphs and typography;
- spelling and grammar (macOS, inside Maziar);
- with the AI pass on, the prose: grammar, clarity, repetition and unsupported claims.

The report groups the issues by category and severity. You can filter by severity, category, file, status and text.
For each issue you can:

- **Approve** or **Reject** it, or **Edit** the correction.
- Approve in bulk: all spelling, all grammar, all shown, or all.
- Export the report as Markdown or JSON.

**Apply approved corrections** then:

1. saves a checkpoint;
2. writes only the approved corrections;
3. shows the diffs and recompiles;
4. names any new compile error with the change near it.

You can revert a single file or all of them. OO-shee checks writing, LaTeX and references. It does not check whether
the science is right or original.

## Permissions, privacy and limits

**Permissions.** Settings → OO-shee → Permissions decides what OO-shee may do on its own and what asks first:

- reading files;
- editing and creating files (always shown as a proposal);
- compiling;
- sending a query outside this computer.

When a request needs your approval, the panel shows **Allow once**, **Allow for this request** and **Deny**.

**Privacy.** Settings → OO-shee → Privacy and Security:

- **Local only:** only Apple Intelligence, Ollama, the built-in model and servers on this computer, with no web or
  academic search.
- **Most context sent per request:** the most text a request may send.
- **Say what was sent to an external provider:** shows, under each answer, what went to which provider.
- **Prompt-injection guard:** text from files, PDFs and web pages is marked as data, and lines in it that look like
  instructions are removed.

The whole project is never uploaded. A request sends only the passages it needs.

**Advanced** sets the answer length, the timeout, the agent's maximum steps and an optional daily token limit, and
shows today's usage.
