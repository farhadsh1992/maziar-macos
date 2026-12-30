# CLAUDE.md — Numenor

Guidance for Claude Code when working in `maziar/Numenor/`. (The repo-wide `CLAUDE.md` two levels up still
applies; this file covers Numenor only.)

## What it is

Numenor is a local LaTeX workspace (Overleaf-style): project file tree, CodeMirror editor, live PDF preview,
SyncTeX, AI help, sharing with invited people, history. It is a heavily extended fork of
[OpenPrism](https://github.com/OpenDCAI/OpenPrism) (MIT).

- **This folder is the single source of truth.** It is tracked in the maziar repo
  (`github.com/farhadsh1992/maziar-macos`) and mirrored to `github.com/farhadsh1992/numenor`.
  **Never edit the numenor repo directly** — the next sync overwrites it.
- It runs on its own (`npm start`) **and** inside Maziar (the macOS app), which copies this folder into
  `~/Library/Application Support/Maziar/Numenor/app` and starts it (see "Inside Maziar" below).

## GitHub repositories

- **Maziar** (this folder's parent, the source of truth): https://github.com/farhadsh1992/maziar-macos (public)
- **Numenor** (mirror of this folder, published by `push-numenor.sh`): https://github.com/farhadsh1992/numenor/ (public)

Both are public: anything committed under `Numenor/` ends up in both. Private drafts in this folder (`Docs2/`,
`docs/develops/`, `docs/000-develop.md`, `docs/linkedin-post.md`) are listed in `Numenor/.gitignore` so they stay local.
The drive is exFAT: the maziar repo uses `core.fileMode false` (otherwise every file shows as 644 → 755), and macOS
`._*` files are ignored in both `.gitignore` files.

## Publishing (do this every time Numenor changes and the user wants it pushed)

1. Commit in the maziar repo (`git -C maziar …`, end the message with the Co-Authored-By line).
2. Run `maziar/scripts/push-numenor.sh`. It: clones numenor, mirrors this folder, **raises the version**
   (`package.json` + `package-lock.json`, e.g. Beta 1.0.17 → 1.0.18, via `scripts/bump-version.mjs`) unless
   it was already raised by hand, commits that bump in maziar, pushes maziar, then commits + pushes numenor.
3. The maziar working tree must be clean first (the script refuses otherwise).

Version = root `package.json` `version` + `releaseLabel` ("Beta"). Installed copies compare it with
GitHub's `package.json` and offer **Update** (`services/updateService.js`, `app/UpdateNotice.tsx`).
`node scripts/bump-version.mjs [x.y.z]` sets it by hand (keeps the lockfile in step so npm doesn't rewrite it).

## Layout

```
apps/backend/src/        Fastify server (ESM, plain JS — no TypeScript, no tests)
  index.js               routes + auth preHandler + static frontend + listen (retries after an update)
  config/constants.js    DATA_DIR, STATE_DIR, PORT, secrets, OWNER_NAME
  routes/                one file per area (projects, compile, collab, invites, share, mail, sync, update,
                         presence, folders, sharedWithMe, history, spell, synctex, compilerSetup
                         (checks for / installs a TeX compiler, local-only), …)
  services/              logic (projectService, compileService, historyService, syncService,
                         updateService, missingFiles, inviteService, mailService, shareService, tunnel,
                         collab/docStore + tokenService, projectEvents, …)
  utils/authUtils.js     isLocalRequest / remoteRequestAllowed — the security boundary (read it first)
apps/frontend/src/       React + Vite + TypeScript
  app/EditorPage.tsx     the editor (~6.7k lines; most features live here)
  app/ProjectPage.tsx    Projects page;  app/ShareDialog.tsx, SyncDialog.tsx, UpdateNotice.tsx, PdfViewer.tsx,
                         CompilerSetup.tsx …
  app/theme.css          Numenor's theme (tokens `--nm-*`); append new styles here, use the tokens
  app/glass/             Jelly Liquid Glass style: glassSettings.ts (settings, presets, --lg-* variables, spring
                         easing, pointer reflections; localStorage `numenor-glass-v1`, a synced pref) and
                         GlassCustomizer.tsx; CSS at the end of theme.css. Green/Blue rules must use
                         `:root:is([data-style="green"], [data-style="blue"])`, never bare `:root[data-style]`
  api/client.ts          every backend call (`request` = throws on HTTP error, `maziarRequest` = JSON errors)
  latex/                 diagnostics (log parser, reads the LAST pass only), spell, language
templates/               conference templates
docs/                    Install-Numenor-on-Mac.tex/.pdf (XeLaTeX)
scripts/bump-version.mjs
```

## Build, run, check

- Dependencies: `npm install` (root, workspaces). Build UI: `npm run build`. Run: `npm start` (port 8787).
- The real `maziar/Numenor/` has **no `node_modules`** — don't install there. Test in a scratch copy:
  `rsync -a --exclude node_modules --exclude apps/frontend/dist --exclude data Numenor/ <scratch>/numenor-view/`,
  `npm install` once, then run with `PORT=8796 NUMENOR_HOST=127.0.0.1 NUMENOR_DATA_DIR=… NUMENOR_STATE_DIR=…
  node apps/backend/src/index.js` (start it with the preview/background tools, never block on it).
- **After every frontend rebuild, restart the server**: it caches the built asset names at startup and
  otherwise serves a blank page.
- Type-check from the scratch copy: `cd apps/frontend && ../../node_modules/.bin/tsc --noEmit -p .`.
  **EditorPage.tsx has 10 old type errors** (lines nobody touched) — only new errors matter.
- Backend: `node --check <file>` on every touched file (no build step catches typos).
- Verify UI changes in the browser pane against the scratch server, and API changes with `curl`.
- **Testing as an invited person:** any request from localhost counts as the *owner*. To be a guest you need a
  non-local request: run the scratch server with `NUMENOR_HOST=0.0.0.0` and open it via the Mac's LAN IP, or
  via a tunnel. Get a session pass with `POST /api/collab/unlock {token, code}` and open
  `/collab?session=<pass>` — don't type access codes into pages served from a tunnel host.
- Don't leave a scratch tunnel running: free ngrok allows one session per account and the user's Maziar
  shares on the same account.

## Inside Maziar (things that break silently)

- `maziar/Sources/Maziar/NumenorServer.swift` copies this folder into the app bundle (`build_app.sh`), then
  into Application Support when its digest changes, runs `npm install` only if `package-lock.json` changed,
  `npm run build`, and starts `node apps/backend/src/index.js` on a free port from 8787 with env:
  `NUMENOR_HOST=127.0.0.1`, `NUMENOR_DATA_DIR`, `NUMENOR_STATE_DIR`, `NUMENOR_OWNER_NAME`,
  `NUMENOR_COLLAB_TOKEN_SECRET`, `MAZIAR_SPELL_HELPER`, `NUMENOR_AI_HELPER`, `NUMENOR_SUPERVISED=1`.
- The editor owns **Settings → AI & Models**. `services/ai/` stores settings and model files in
  Application Support. The bundled `NumenorAI` executable handles Keychain and Apple Foundation Models
  over standard input and output. New installations begin with AI Off.
- Self-update under Maziar exits with **code 75**; Maziar restarts it. Standalone, the server re-spawns itself.
- `Views/NumenorView.swift` (`NumenorTheme.pageScript`) injects JS that keys off Numenor's **CSS class names**
  (dark mode, greeting, opening projects in windows). Renaming those classes can break the embedding.
- Maziar's web view (`ScholarBrowserView.swift`) implements `alert`/`confirm`/`prompt`; without that, every
  `window.confirm` silently returned false (e.g. "remove person" did nothing).
- Windows: `ScholarBrowserView`'s coordinator remembers which web view opened each popup (`popupOpeners`) and closes a
  window's popups when it closes (editor window → its PDF/chat/outline windows). `MainWindowLifecycle.swift` quits
  Maziar when its last main window closes. In the page, `app/closeWithOpener.ts` closes a helper window whose
  `window.opener` is gone (works in a plain browser too); EditorPage also posts `nm-pdf:editor-closed` on unmount.
- Stored names still say `openPrism` (`maziar.openPrism.*`, Drive `op-<id>.zip`) on purpose — don't rename.

## Data and per-computer state

- A project = a folder `<projects folder>/<id>/` with `project.json` (name, fileOrder, `mainFile`, tags…),
  its files, `.numenor-history/` (index.json + one JSON per edit; travels with the project) and `.compile/`
  (build output, `last/` kept for SyncTeX; never synced or copied).
- Projects folders: `DATA_DIR` plus extra folders listed in `DATA_DIR/.numenor-folders.json` (e.g. inside
  Google Drive). **The same project id can exist in several folders** (an old copy from Maziar's own Drive
  sync + the live Google Drive copy): `getProjectCopies`/`getProjectRoot` pick the most recently changed
  copy. Always resolve projects through `getProjectRoot`, never `path.join(DATA_DIR, id)`.
- `STATE_DIR` (per computer, never in the synced projects folder): `invites.json`, `shared-with-me.json`,
  `share-settings.json` (fixed ngrok domain, `resume` = restart sharing after a restart/update),
  `mail-settings.json` (mode 0600, app password — never returned by the API), `spell-vocabulary.json`,
  `sync-targets.json` + `sync-manifests/` (Copies).
- Deleting in the editor = `services/projectTrash.js` `moveToTrash` → `<project>/.numenor-trash/<id>/` (item + info.json
  with its tags/comments/locks); never `fs.rm` a project file. Emptying only sets `emptiedAt`: it can be put back for
  24 h (`GRACE_MS`), then `listTrash` removes it. `discardDocs` (docStore) stops live documents from writing a deleted
  file back. UI: `app/ProjectTrash.tsx`. Tests: `node --test test/safety.test.js` in `apps/backend`.
- Locks = `project.json` `locks` + the hashed password in `STATE_DIR/lock-password.json` (`services/lockService.js`). Any
  route that deletes, renames or moves must call `lockRefusal`; in the UI wrap the call in `useLockPassword().run`
  (`app/LockPassword.tsx`), which asks for the password and retries.
- Change events: `historyService.recordEdit/recordEvent` and a finished compile call
  `projectEvents.projectChanged` → `syncService` updates the project's Copies a few seconds later.

## Security model (read before adding any route)

- `isLocalRequest(req)` = loopback socket, no proxy headers, localhost Host. Everything else is remote and needs
  a token. Invite links carry `op2.` tokens (identify the invite only); the 8-character access code turns one
  into a 12-hour `ops.` session pass (`/api/collab/unlock`; 10 wrong codes → 15-minute lock).
- `remoteRequestAllowed` lets an invited person reach **anything under `/api/projects/<their id>/…`**
  (view-only: GET only), plus a few listed routes. So a new project-scoped route is guest-reachable by
  default: if it touches this computer (folders, Finder, settings, mail, updates, copies) put it outside
  `/api/projects/:id/` or check `isLocalRequest` explicitly, like `location`, `reveal`, `sync`, `update`.
- Never return secrets (mail password, tokens of other people, the collab secret) from an API.

## Compile pipeline (`services/compileService.js`)

- pdflatex/xelatex/lualatex: the first compile is draft pass → BibTeX/Biber → draft pass → full pass (+1 if page numbers
  still moved); later ones start from the last good compile's helper files (`services/buildCache.js`: .aux, .toc, .bbl …)
  and repeat only while those change, so usually one pass. A fatal error with reused files retries once from nothing.
  latexmk/tectonic run once. Tests: `node --test test/compileSpeed.test.js` in `apps/backend` (needs pdflatex).
- Builds run in the system's temporary folder (`numenor-build-<uid>/`), never in the project (it may be in Google
  Drive); only the finished PDF and SyncTeX data go to `.compile/last/`.
- `PdfViewer.tsx` keeps bitmaps only near the view, frees canvases by setting their size to 0 (WebKit needs that), and
  redraws pages whose bitmap was wiped (`isWiped`). Don't keep a canvas per page: long PDFs then turn white.
- **BibTeX runs with the project as its working folder** (`openout_any=a`, reading the `.aux` from the build
  folder) so `\bibliography{./references}` works like on Overleaf.
- A compile is limited to 3 minutes (`NUMENOR_COMPILE_TIMEOUT_SEC`), and a new compile of the same project
  stops the running one (`replaced`) — documents with an unclosed environment can make TeX loop forever.
- The main file can be any `.tex`, or a `.txt`/`.ltx` starting with `\documentclass` (Overleaf imports);
  the choice is saved in `project.json` `mainFile` (`PUT /api/projects/:id/main-file`).
- No PDF → `services/compileFailure.js` explains one cause (title, file, line, excerpt, fix) from the full log and the source;
  shown by `app/CompileFailure.tsx` (window; corner notice when `compile('background')`). Project files may be `.txt`, so
  every log regex must accept `.txt` as well as `.tex`. Tests: `node --test test/compileFailure.test.js` in `apps/backend`.
- `services/missingFiles.js` names files LaTeX/BibTeX couldn't open and, from the history, whether they were
  moved (where) or deleted — shown above the PDF with "Move it back". `rename` refuses to overwrite.

## Frontend conventions

- Text goes through `t('…')` (react-i18next). Older keys are Chinese strings from OpenPrism; new text uses
  plain English keys.
- Live editing is Yjs (`collab/provider.ts`, backend `collab/docStore.js`). In collab mode the server's
  Yjs doc owns the text — don't write files around it. Presence (`routes/presence.js`) and cursor colours
  are keyed by identity (`'owner'` / `'invite:<id>'`) via `colorForKey`, so the top-bar ring matches the cursor.
- The editor polls `/api/projects/:id/stat` every 4 s to pick up files changed outside Numenor (Google Drive
  from another computer); with unsaved edits it asks instead of overwriting, and autosave pauses.
- Inline chat commands (`%%?:`, `%%ai:`, `%%gpt:`) are configurable (Settings → Comments,
  `latex/chatPrefixes.ts`, localStorage); always match chat lines through `chatPatterns()`, never a fixed regex —
  the old `%%%chat:`/`%%%ai:`/`%%%chatgpt:` must keep working. Settings → Shortcuts (`app/shortcuts.ts`) feeds a
  `Prec.highest` keymap compartment in EditorPage; Save (Cmd+S = save, then compile), Mod-/ and Mod-Shift-J live there, not in the static keymap.
- AI calls name a task (`providerCompletion(payload, signal, task)`, `callOpenAICompatible({ task })`,
  `activeChatModel(task)`; ids in `services/ai/providers.js` `aiTasks`) so Settings → AI & Models → "Model for
  each task" can route it — to a model provider or a CLI (`claude`, `codex`, `gemini-cli`, `muse-code`: `inlineChat.js`
  `cliCompletion` turns the chat request into one prompt, images into files; agent tool mode falls back to direct
  in `routes/agent.js`). CLI Set up (`inlineChat.js` `setupTool`) runs a real test question through `askTool` before
  turning a tool on; `cliModels` lists Claude aliases / `codex debug models`; Codex runs with `-c mcp_servers={}` and
  `codexEffort`, and `askCodexWithSettings` retries a model error with a listed model and saves it. `cliError` reads
  Codex's `ERROR: {json}` lines and ignores MCP-server lines (an MCP server asking for its own sign-in once looked like "not signed in").
  Ask AI on selected text = `POST /api/ai/rewrite` (`inlineChat.js` `rewriteSelection`,
  `app/AskAIWindow.tsx`; its model bar is `TaskModelPicker` from `app/AIModels.tsx`, the same dropdown as Settings).
  The chat & agent panel has the same picker (task `assistant`) and attachments: `app/chatAttachments.ts` turns files
  into image data URLs (video → frames) or text (PDF via pdfjs) in the browser; `routes/agent.js` `readAttachments`
  sends them as `image_url` parts / text. Automatic labels = `latex/autoLabels.ts` (CodeMirror plugin, only the
  author's own typing) → `POST /api/ai/label` (`services/ai/labels.js`, task `labels`).
- Owner preferences in localStorage are also saved to `STATE_DIR/ui-settings.json` (`src/uiSettings.ts`, backend
  `routes/uiSettings.js`, local only) because localStorage is per port and Maziar may start Numenor on another one.
  `main.tsx` loads them before importing the app (`boot.tsx`). A new preference key must be added to BOTH lists
  (frontend `SYNCED`, backend `allowed`); never add secrets or tokens.
- Cmd/Ctrl+F searches the pane clicked last: CodeMirror's panel (themed in theme.css) or the PDF
  (`PdfViewer.find`, highlights as page-relative percentages so they survive zoom).
- File tabs: `app/FileTabBar.tsx` draws the bar (widths, stacked/hidden modes, menus, ⌘T quick open, tab keys in a
  window capture listener); EditorPage owns `openTabs` (per project via `rememberRead/Write('tabs')`) and decides how a
  file opened next becomes a tab through `tabIntentRef` ('preview' default = tree single click and jumps, 'keep',
  'select'). Only text files become tabs. `openFile` calls `flushBeforeSwitch` first: autosave's 1.5 s timer is
  cancelled by a switch, so the file being left is written right away. Tab colours/styles = `--nm-tab-*` tokens and
  `[data-tab-style]` in theme.css; bar settings in localStorage `numenor-tabs-v1` (synced pref).
- PDF window (`PdfWindowPage.tsx`): `PdfOutlinePanel` (outline items carry `top` from the hyperref /XYZ destination;
  `PdfViewer.onViewPosition` + `scrollToPoint` drive the current-section highlight and jumps; headings are folded
  by default and the opened ones are kept per project by title path, `latex/outlineFolds.ts`, synced pref
  `numenor-pdf-outline-open-v1`) and `PdfFindBar`
  (its own Cmd/Ctrl+F). The docked PDF's find bar still lives in EditorPage. Save and compile (the `save` shortcut)
  there posts `nm-pdf:save-compile`; the editor runs `saveAndCompileRef`, as its own window-level key listener does
  when the text editor isn't focused.

## OO-shee (the AI assistant)

User docs: `docs/help/16-ooshee.md`.

**Backend: `services/ooshee/`.** Each file starts with a header comment; read it first.

| File | Role |
|---|---|
| `settings.js` | `ooshee-settings.json` in the AI directory; every field is validated and falls back to its default |
| `credentials.js` | Keychain through `nativeAI`, provider 'openai' + a SHA-256 scope; no new helper actions, because Maziar's bundled helper lags behind |
| `providers.js` | one adapter per provider; adding a provider = adding an adapter |
| `agent.js` | intent → router → retrieval/tools → synthesis → validation, plus the JSON step-protocol agent |
| `editRequests.js` | recognises "change X to Y in file Z", finds the files, picks the lines to send (whole file or every relevant line), parses edit blocks |
| `tools.js` | zod schemas, permission levels |
| `changes.js` | proposals, checkpoints, apply, undo |
| `review.js` | Project is Done |
| `project.js` / `retrieval.js` | incremental index, hybrid search |
| `knowledge.js` | documentation cache, robots.txt |
| `research.js` | web and academic search; BibTeX only from registries |

Routes are in `routes/ooshee.js`:

- Every route is owner-only (`isLocalRequest`) and sits outside `/api/projects/`, so guests never reach it.
- `ask`, `continue` and `review` stream NDJSON (`stage` / `result` / `error` lines).

Per-computer state is in `STATE_DIR/ooshee/`: `conversations/`, `checkpoints/`, `reviews/`, `knowledge/`.

**Rules that keep it honest:**

- Nothing writes a project file except `changes.js` `applyProposals` / `applyIssueEdits`, called from an approval
  route.
- Paused agent runs (approval needed) live in memory (`pausedRuns`) and are lost on restart.
- The CLI prompt suffix in `services/ai/inlineChat.js` must not say "do not edit files" without saying how to propose
  changes. With that wording Claude Code described changes instead of proposing them.
- A model's own BibTeX is stripped (`validateAnswer`).
- An edit's `find` must occur once, unless it has `all: true` or the request itself says all/every (`everywhere`).
  `agent.js` retries once when an edit doesn't fit or none is proposed, then says "Nothing was changed".
  Tests: `node --test test/oosheeEdits.test.js` in `apps/backend` (fake OpenAI-compatible server).
- A chat is stored with its first question, so there are no empty chats. `closePanel()` starts a new one unless an
  answer is pending; the PDF and OO-shee windows continue the remembered chat.

**Frontend: `app/ooshee/`.**

| File | Role |
|---|---|
| `api.ts` | all calls, and the NDJSON reader |
| `bridge.ts` | the editor bridge, served over `BroadcastChannel('numenor-ooshee:<project>')` so the PDF window can insert, open files and compile through the editor; `openOOshee` / `onOOsheeRequest`, `reportActivity` / `onActivity` |
| `OOshee.tsx` | launcher and panel; place `'window'` fills OO-shee's own window, and `appearance.openIn === 'window'` hands requests to it |
| `../OOsheeWindowPage.tsx` | the `/ooshee-window/:projectId` page (remote bridge, `serveRequests`, closes with its opener) |
| `ChatHistory.tsx` | history window: previous chats by day, search, rename, delete |
| `OOsheeIcon.tsx` | canvas icon and its states |
| `ProviderWheel.tsx` | provider logo and list |
| `providerLogos.ts` | provider logo paths (Simple Icons, CC0), generated from the npm package — regenerate, don't hand-edit |
| `Markdown.tsx` | KaTeX and the LaTeX/BibTeX highlighter |
| `ProposalCard.tsx` | one proposed change |
| `ReviewReport.tsx` | the Project is Done screen |
| `OOsheeSettings.tsx` | Settings → OO-shee tab |
| `pdfActions.ts` | PDF right-click actions |
| `suggestions.ts` | commands, tasks, instruction history |

Inline commands are in `latex/oosheeInline.ts`, a CodeMirror extension wired into EditorPage:

- `runOOsheeInlineRef` writes a pending line, asks, then shows Yes/No (the inline chat's `proposeEdits`) or the result
  box.
- Routed `%%ai:` / `%%?:` / `%%gpt:` are recognised through `chatPatterns()` (`inlineChat.ts` `setExtraChatLines`)
  and handled by the inline chat's Enter.
- The default Run key is `oosheeRun` (Mod-Enter) in `app/shortcuts.ts`.

`numenor-ooshee-panel-v1` and `numenor-ooshee-history-v1` are synced preferences.

To try it end to end, use a scratch multi-chapter project with planted problems: typos, a missing `\label`, an
undefined macro, an unknown `\cite`, a duplicated paragraph. Restore it from a clean copy afterwards.

## Help (Settings → Help) — keep it current

- In-app Help = `docs/help/*.md` (one page per topic: `# Title`, a `Keywords:` line, `##` sections — each `##`
  section is one search result) + the README feature list / Requirements / Run / Configuration + `docs/MAX-Agentic*.md`.
  `docs/help/00-README.md` explains the format and is not shown.
- Backend `services/help/helpIndex.js`: splits the sources into sections, stores them in SQLite
  (`STATE_DIR/help-index.sqlite`, `node:sqlite`, FTS5 table `chunks_fts` + vectors + idf) and searches hybrid:
  BM25 (question words, and their synonyms at lower weight) + cosine similarity of local hashed TF-IDF vectors
  (stemmed words, word pairs, letter trigrams) + section-heading matches, fused with Reciprocal Rank Fusion.
  The index rebuilds itself when any source's digest changes (checked at most every 3 s) — no restart. Without
  `node:sqlite` (Node < 22) the same index lives in memory with a JS BM25. Add help vocabulary to `SYNONYM_GROUPS`
  when users would ask in words the pages don't use.
- `services/help/helpAsk.js`: top 7 sections → the `help` task's model answers only from them, citing `[n]`; a
  question whose words are mostly unknown to the help (another language) is first turned into English keywords by
  the same model. Routes `routes/help.js`: `GET /api/help/articles`, `GET /api/help/search` (guests may read both),
  `POST /api/help/ask` (owner only). Frontend `app/HelpCenter.tsx` (editor Settings → Help tab; Projects page
  Settings → Help window).
- **Every feature change updates Help too:** edit the matching `docs/help/` page (or add one) in the same commit as
  the code and the README. Never document something that isn't built; check menu names against the code.

## Keep in step

- Update `README.md` (feature list, env vars) **and the matching `docs/help/` page** whenever a feature changes.
- `maziar/README.md` has a Numenor section; `docs/Install-Numenor-on-Mac.tex` explains install, sharing and
  access codes — rebuild the PDF with XeLaTeX if you change it.
