<!-- Not a help page: notes for whoever edits these files. -->
# About these help pages

Numenor's in-app **Help** (Settings → Help) is built from:

- every `*.md` file in this folder except this one, in file-name order;
- the feature list and the Requirements / Run / Configuration sections of `../../README.md`;
- `../MAX-Agentic.md` and `../MAX-Agentic-Remote-Setup.md`.

The backend (`apps/backend/src/services/help/`) splits them into sections, stores them in a SQLite index
(`help-index.sqlite` in the state folder) and rebuilds that index by itself whenever any of these files
changes — no restart needed. So when a feature is added or changed: update `README.md` (as always) and the
matching page here, or add a new page. Start each page with `# Title`, one `Keywords:` line, then `##`
sections; each `##` / `###` section becomes one search result, so keep sections focused.
