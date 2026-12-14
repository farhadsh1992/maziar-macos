# Prompt: GitHub for every Numenor project (Git address, private/public repositories, push on save)

> Status: **not built yet.** Settings → "Overleaf & GitHub sync" only describes it (marked "not active yet").
> Give this file to Claude Code to start the work. Build this **before** `docs/ovearleaf_sync.md`, which
> reuses the Git engine made here.

---

## The task

1. **Connect a GitHub account** to Numenor once (in Settings), and turn GitHub on or off.
2. **Every project gets a Git address:** a Git repository that holds its files and history, whatever folder
   the project lives in (Numenor's data folder, another folder, Google Drive, …).
3. **Create the GitHub repository from Numenor**, private or public, and keep it up to date: every save is
   committed and pushed.
4. **Ask at the right moments:** when a project is created or uploaded (new project, template, zip upload,
   arXiv import, "Import from Overleaf"), suggest "Also keep it on GitHub? Private / Public / Not now". If the
   user accepts, Numenor creates the repository and starts pushing.
5. **Turn it on in the middle of a project** too, from Settings, for any existing project.

Read first: `Numenor/CLAUDE.md` (layout, security model, per-computer state, publishing),
`apps/backend/src/services/syncService.js` (the closest existing feature: debounced mirroring of a project),
`apps/backend/src/routes/projects.js` (create/import routes, the write path), `services/historyService.js`,
`services/projectEvents.js`, `services/collab/docStore.js`, `app/SyncDialog.tsx`, `app/ProjectPage.tsx`,
and `scripts/native-ai/main.swift` (Keychain helper).

## 1. Connecting a GitHub account

- Preferred: **GitHub OAuth device flow** (Numenor shows a code, the user opens github.com/login/device and
  approves; no secret is stored in Numenor). It needs a registered GitHub OAuth App's client id — ask the user
  to create one (or to provide one) and put the client id in config (`NUMENOR_GITHUB_CLIENT_ID`). Scope: `repo`
  (needed for private repositories).
- Fallback: paste a **personal access token** (classic with `repo`, or fine-grained with Contents: write and
  Administration: write so it can create repositories).
- If the `gh` CLI is installed and signed in (`gh auth status`), offer "Use the GitHub CLI's account".
- Store the token in the macOS **Keychain** through the native helper (`scripts/native-ai/main.swift`
  only allows `openai`, `gemini`, `ollama` today — add `github`; Maziar bundles the helper as `NumenorAI`).
  Never return it from an API, never write it into `.git/config`, a remote URL or a log.
- Settings shows: signed in as `<login>` (from `GET https://api.github.com/user`), **Sign out**, and the
  defaults below. Maziar could later show the same status in Settings → Accounts (like the AI CLI tools).

## 2. A Git address for every project

- Each project gets a per-computer Git clone in `STATE_DIR/git/<projectId>/` (NOT a `.git` inside the project
  folder: Google Drive and other cloud folders corrupt `.git`). Files are mirrored between the project folder
  and the clone like `syncService` does. Never commit `.compile/`, `.numenor-history/`, `project.json`,
  `.DS_Store`, `node_modules/`; the PDF only if "include PDF" is ticked. Use `.git/info/exclude`, not a
  `.gitignore` the user didn't ask for.
- Commits: one per save burst (debounce ~10 s after the last save, via `projectEvents.projectChanged`), with a
  message like "Edit main.tex, refs.bib — Farhad" (author from `OWNER_NAME` or the invited person's name from
  history; committer "Numenor").
- **Optional, phase 2:** Numenor itself serves each project over Git smart HTTP
  (`/git/<projectId>.git` via `git http-backend`), so the project can be cloned with
  `git clone http://127.0.0.1:<port>/git/<id>.git` — owner-only by default; through a share link only with a
  valid session pass and only if the owner allows it. Pushes to it must go through Numenor's write path
  (history, Yjs doc), never straight into the project folder.
- Settings shows the project's Git address(es): the GitHub URL (`https://github.com/<owner>/<repo>`, with a
  Copy button and the `git clone` command) and, if phase 2 exists, the local one.

## 3. Creating the repository and pushing

- `POST https://api.github.com/user/repos` with `{ name, private, description: "LaTeX project from Numenor" }`.
  Name from the project name (slugified, ≤ 100 chars); if it is taken (HTTP 422), suggest `name-2`, … and let
  the user edit it. Also allow "Use an existing repository" (pick from `GET /user/repos`).
- **Public repositories need a clear warning** before creating: everything is visible to everyone, including
  LaTeX comments (`%`), `%%%` notes and `%%%chat:` / `%%%ai:` conversations, and the full history.
- First push: an initial commit with the current files (turning it on mid-project). Optional: "Include
  Numenor's edit history as commits" (replay `.numenor-history/` entries as commits with their authors and
  times).
- Push after every commit. Offline or failing → keep commits locally, retry with backoff, show "waiting to
  push". Always fetch + merge before pushing; never force-push.
- **Pulling:** fetch when the project opens and every few minutes while it is open; apply incoming changes
  through Numenor's write path (history author "GitHub", Yjs doc in collab mode). Conflicts: never lose text —
  keep local, keep the incoming version in history (`keepReplacedVersion`), show "Compare / Keep mine / Keep
  GitHub's", then commit and push.

## 4. Suggest on new or uploaded projects

- After creating or importing a project (all routes in `routes/projects.js` that make a project, and their
  dialogs in `ProjectPage.tsx`), if GitHub is connected and "Ask when I create or upload a project" is on,
  show: "Keep this project on GitHub too? **Private** (default) / **Public** / **Not now**", plus
  "Don't ask again". Accept → create the repository, first push, show the link.
- Settings defaults: ask on new projects (on/off), default visibility (Private/Public), include PDF (off).

## 5. Settings UI (owner only)

- Settings → **Overleaf & GitHub sync**:
  - GitHub account: connect / signed in as … / sign out.
  - This project: GitHub off/on, repository link + Copy + clone command, Private/Public badge, last push time,
    **Sync now**, **Stop syncing** (keeps the repository), "Make private/public" (via `PATCH /repos/…`, with
    the same public warning).
  - Info: turning it on in the middle of a project (first commit = current files; optional history), and how
    to connect Overleaf (see `docs/ovearleaf_sync.md`).
- Top bar: a small status (synced ✓ / pushing / waiting to push / conflict / error).

## Rules

- **Security:** connect/sync/settings routes are owner-only (`isLocalRequest`) and must live outside
  `/api/projects/:id/` (that prefix is reachable by invited people). Invited people's saves still get pushed
  (they go through the same save path), but they can't see or change GitHub settings or tokens.
- Use `/usr/bin/git`; if missing, explain how to install the Xcode Command Line Tools.
- Per-computer state in `STATE_DIR/git-sync.json` (which projects sync where, last push, queue). The repository
  URL (no token) may also go in `project.json` so another Mac opening the project can offer to reconnect.
- The project may be open on two Macs (Google Drive): both push to the same repository — the fetch + merge
  rule makes that safe; test it.

## Testing

- Don't create real GitHub repositories without asking the user. Test Git with a local bare repository
  (`git init --bare`) as the remote, and the GitHub REST calls against a small fake server (or record and mock
  the responses).
- Scenarios: new project → private repo; upload zip → prompt; turn on mid-project; two saves in a burst = one
  commit; offline → queue → push later; remote change → pulled into the editor (also in collab mode); same
  line changed on both sides → conflict banner, no text lost; token revoked → clear error.
- `node --check` every backend file; type-check the frontend from a scratch copy; verify the UI in a browser
  against a scratch server (see `Numenor/CLAUDE.md`).
- Update `README.md`, `maziar/README.md`'s Numenor section, and replace the "not active yet" text in Settings.
