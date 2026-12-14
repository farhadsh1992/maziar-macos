# Prompt: Overleaf sync for Numenor (Overleaf Git + Overleaf ↔ GitHub)

> Status: **not built yet.** Settings → "Overleaf & GitHub sync" only describes it (marked "not active yet").
> Give this file to Claude Code to start the work. Build `docs/github_sync.md` **first**: this feature reuses
> its Git engine (per-project clone, commit/push/pull, conflict handling, Keychain tokens).

---

## The task

Make it possible for one person to work on a project in **Numenor** while others in the group work on the
same project in **Overleaf**. Changes made on either side must reach the other side without anyone copying
files by hand. Two ways, both chosen per project in Numenor's Settings:

1. **Overleaf Git (direct).** Numenor talks to the Overleaf project's own Git address.
2. **Through GitHub.** The Overleaf project is linked to a GitHub repository (Overleaf's GitHub sync), and
   Numenor syncs with that same GitHub repository (the feature from `docs/github_sync.md`).

Real-time co-editing with Overleaf is not possible (Overleaf has no public live-editing API). This is file
sync: a few seconds to a few minutes behind, with conflicts handled safely.

Read first: `Numenor/CLAUDE.md` (layout, security model, publishing), `apps/backend/src/services/syncService.js`
("Keep a copy in…", the closest existing feature), `apps/backend/src/routes/projects.js` (the file write path,
`keepReplacedVersion`, `recordEdit`), `services/historyService.js`, `services/projectEvents.js`,
`services/collab/docStore.js`, and `scripts/native-ai/main.swift` (Keychain helper).

## Option 1 — Overleaf Git

Facts about Overleaf's Git integration (check the current Overleaf docs again before building; they change):

- Every Overleaf project has a Git URL: `https://git.overleaf.com/<project-id>`. The id is the last part of
  the project's web address `https://www.overleaf.com/project/<project-id>`. Let the user paste either.
- Authentication: user name `git`, password = an **Overleaf Git authentication token** (Overleaf → Account
  Settings → Git integration → Generate token). Account passwords no longer work.
- It is a **paid (premium) Overleaf feature.** Say so in the UI; show Overleaf's error text if it refuses.
- Only one branch (`master`). No force-push. A push is rejected if Overleaf has changes you don't have yet:
  pull (merge) first, then push. Some files Overleaf won't accept (very large files, symlinks); show which.

What to build:

- **Settings → Overleaf & GitHub sync → (this project) → "Connect to Overleaf (Git)":** fields for the
  Overleaf project link and the Git token (with a "How do I get a token?" link to Overleaf's help page),
  a **Test** button (`git ls-remote`), then **Connect**.
- **First connection** must handle the "middle of a project" cases (show this as a clear choice, never guess):
  - *Overleaf has the work, Numenor is new* → "Import from Overleaf": clone into a new Numenor project.
  - *Numenor has the work, Overleaf is new/empty* → push Numenor's files. A new Overleaf project already has a
    `main.tex`: ask whether Numenor's main file replaces it.
  - *Both have work* → show a list of files that differ and let the user choose per file (or "keep Numenor's
    for all" / "keep Overleaf's for all"). The version not chosen is kept in Numenor's history, never lost.
- **Sync rhythm:** pull when the project opens, then every 2 minutes while it is open (setting: 1–15 min;
  don't poll Overleaf faster), and **Sync now** in the editor's top bar. Push a few seconds after saves
  (debounced via `projectEvents.projectChanged`, like `syncService`), always fetch + merge before pushing.
- **Applying pulled changes** goes through Numenor's normal write path so history records them (author:
  "Overleaf") and, in collab mode, through the Yjs doc (`docStore`) — never write files behind a live doc.
- **Conflicts** (both sides changed the same lines): don't push, don't overwrite. Keep the local text, save the
  Overleaf version via `keepReplacedVersion`/history, and show a banner: "This file was changed in Overleaf and
  here — Compare / Keep mine / Keep Overleaf's". After the choice, commit and push.
- **Status** in the top bar: synced ✓ / syncing / waiting to push (offline) / conflict / error, with the last
  sync time. Errors in plain words ("Overleaf refused the token", "Overleaf needs a premium plan for Git").
- **Main file:** if Overleaf's project uses a different main file, offer to set Numenor's `mainFile` to match.

## Option 2 — Through GitHub

- Overleaf side (done by someone with Overleaf premium, once): Overleaf menu → **Sync → GitHub → Link** to a
  repository (Overleaf can create a new one, or the repository Numenor created can be imported there).
- Numenor side: the project uses the GitHub sync from `docs/github_sync.md` with that repository.
- Overleaf does **not** sync with GitHub on its own: someone in Overleaf presses **Pull GitHub changes into
  Overleaf** / **Push Overleaf changes to GitHub** (Overleaf menu → Sync → GitHub). The Numenor UI must say
  this plainly, and show when the GitHub repo last received a commit from Overleaf.
- Settings offers "Link with an Overleaf project through GitHub": pick/create the repository, then show the
  steps to do in Overleaf (with the repository name to choose there).

## Shared rules (both options)

- **Where Git lives:** not inside the project folder (it may be in Google Drive, where a `.git` folder gets
  corrupted). Use a per-computer clone in `STATE_DIR/git/<projectId>/` and mirror files between it and the
  project folder, like `syncService` does. Never mirror `.compile/`, `.numenor-history/`, `project.json`,
  `.DS_Store` (and the PDF only if the user ticks "include PDF").
- **Tokens:** in the macOS Keychain through the native helper (`scripts/native-ai/main.swift` only allows the
  providers `openai`, `gemini`, `ollama` today — add `overleaf` and `github`, rebuild the helper; Maziar ships
  it as `NumenorAI`). Never write a token into `.git/config`, a remote URL, a log, or an API response. Pass it
  to `git` with a short-lived `GIT_ASKPASS` script or `-c http.extraHeader=…` via environment variables.
- **Security:** every route that connects, syncs or reads settings is owner-only: `isLocalRequest`, and keep
  these routes outside `/api/projects/:id/` (that prefix is reachable by invited people). Invited people's
  edits still sync, because they go through the same save path.
- **Git binary:** use `/usr/bin/git` (Xcode Command Line Tools). If missing, show how to install it.
- **Per-computer settings** (which project is linked, intervals) go in `STATE_DIR/git-sync.json`; the link
  itself (Overleaf project id, no token) may also be stored in `project.json` so another Mac can offer to
  reconnect.

## Testing

- You can't use a real Overleaf premium account. Test against a local bare repository
  (`git init --bare /tmp/fake-overleaf.git`) that imitates Overleaf: only `master`, reject non-fast-forward
  pushes. Script both sides editing (including the same line) and check no text is ever lost.
- `node --check` every backend file; type-check the frontend from a scratch copy (see `Numenor/CLAUDE.md`);
  verify the Settings UI in a browser against a scratch server.
- Update `README.md` (feature list + env vars), `maziar/README.md`'s Numenor section, and replace the
  "not active yet" text in Settings with the real controls.
