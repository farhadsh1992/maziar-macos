# Installing, updating and running Numenor

Keywords: install, requirements, Node.js, npm, TeX Live, MacTeX, Tectonic, run, start, port, update, version, upgrade, environment variables, configuration, Maziar, standalone

## Requirements

- Node.js 18 or newer (with npm). Node.js 22 or newer makes Help search use its built-in SQLite database.
- A TeX distribution for compiling: TeX Live / MacTeX (recommended; includes latexmk and synctex) or Tectonic.

## Install and run on your own

```bash
git clone https://github.com/farhadsh1992/numenor.git
cd numenor
npm install
npm run build
npm start
```

Then open http://localhost:8787. For development with hot reload use `npm run dev`.

## Inside Maziar

Maziar (the macOS paper-writing app) includes Numenor as its second LaTeX editor and starts it by itself, with its own
settings for theme, spelling language and AI. Nothing needs to be installed except TeX.

## Updates

Numenor checks GitHub when it opens and every few hours. When a newer version exists it shows **Update available**;
**Update now** downloads and installs it, rebuilds and restarts. Projects and settings are not touched. The version is
shown at the bottom of the Projects page.

## Configuration (environment variables)

All optional: `NUMENOR_DATA_DIR` (where projects are stored), `PORT` (default 8787), `NUMENOR_HOST` (`127.0.0.1` =
this computer only), `NUMENOR_STATE_DIR` (per-computer state), `NUMENOR_OWNER_NAME` (your name in the history),
`NUMENOR_TUNNEL` (start a share link at launch), `NUMENOR_CLAUDE_CLI` / `NUMENOR_CODEX_CLI` / `NUMENOR_GEMINI_CLI` /
`NUMENOR_MUSE_CLI` (paths to the command-line tools), `NUMENOR_UPDATE_REPO` (where updates come from). The README
lists them all.
