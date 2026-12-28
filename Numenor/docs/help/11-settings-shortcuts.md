# Settings, appearance and shortcuts

Keywords: settings, preferences, theme, dark mode, light, colour style, green, blue, glass, liquid glass, jelly, transparency, blur, presets, language, shortcuts, keyboard, keys, hotkeys, change shortcut, font, saved settings, Overleaf, GitHub, MCP

## Numenor Settings (in the editor)

Open **Settings** in the editor's top bar. The tabs are:

- **General** — colour style, where this project is saved (Show in Finder, Copy path, check the folder again)
  the interface language and the lock password (owner only; see Projects and folders → Lock files and folders).
- **Editor & LaTeX** — editor appearance (font, size, colour, bold), PDF dimming, automatic labels, and the LaTeX
  highlighting / folding / preview / Outline switches.
- **Comments** — the inline chat commands and the comment heading rules.
- **Tags** — this project's tags: a name, a colour and a description each (see Outline → Tags).
- **Shortcuts** — change the keyboard shortcuts.
- **AI & Models** — providers, models, the model for each task and the Ask AI instructions (owner only).
- **Inline chat** — set up Claude Code, Codex, the Gemini CLI and Muse Code (owner only).
- **Overleaf & GitHub** — describes the planned Overleaf and GitHub sync; it is **not active yet**.
- **Help** — these help pages and the Ask box.

## Settings on the Projects page

The gear on the Projects page opens **Settings** with **LaTeX compilers** (check and install TeX), **MCP access** and
**Help**.

## Keyboard shortcuts

Defaults (change them in **Settings → Shortcuts**; Mod = Cmd on a Mac, Ctrl elsewhere):

| Action | Default |
|---|---|
| Comment rules (start a `%%` comment) | Mod + . |
| Ask the agent (start a `%%ai:` line) | Mod + I |
| Ask the chatbot / ChatGPT | no key by default |
| Ask AI on the selected text | Mod + Shift + I |
| Save and compile | Mod + S |
| Comment / uncomment lines | Mod + / |
| Show the cursor in the PDF | Mod + Shift + J |
| Search | Mod + F |
| Zoom the editor | Mod + = / − or Mod + scroll |

Tab keys (fixed): Mod + T new tab, Mod + W close tab, Mod + Shift + ] / [ or Mod + Option + → / ← next / previous
tab, Mod + 1 … 9 tab 1 … 8 and the last tab. See *Tabs* in the editor help.

## Look: themes and colour styles

Numenor has a midnight-navy dark theme and a warm off-white light theme with gold accents; it follows the system
appearance (or Maziar's). Besides Numenor's own style there are **Green** and **Blue** "study notes" styles, each with a
light and a dark look, and **Jelly Liquid Glass**: switch with the **Numenor | Green | Blue | Glass** pill on the
Projects page and start page, or in the editor's settings (in Maziar: the Appearance menu). Every open window follows
the choice.

## Jelly Liquid Glass

**Glass** turns the whole window into soft, translucent glass over a coloured backdrop. The top bar, the panels, the
project list, dialogs, menus and OO-shee are glass of different thickness. The editor text and the PDF sit on the
densest glass, so they stay sharp. Numenor's gold stays on buttons and highlights. Buttons lean toward the pointer,
press into the glass and settle with a small wobble; dialogs and menus grow out of what opened them; a soft
reflection follows the pointer.

Open the customizer from the Projects page **Settings → Appearance → Customize Jelly Liquid Glass…**, or with **✎**
next to the style pill while Glass is on. Changes show at once, in a live preview and in every open window.

- **Presets:** Adaptive Glass (Numenor's navy and gold, light or dark with the app; the default), Crystal Clear,
  Light Liquid Glass, Dark Liquid Glass, Frosted Glass, Midnight Glass, Champagne Glass, Aurora Glass, Obsidian Glass,
  and Custom Glass (any change you make lands here).
- **My presets:** **Save as preset…** keeps the current glass under a name. Each saved preset can be updated with the
  current settings, renamed, duplicated or deleted. **Export…** saves them to a JSON file and **Import…** brings them
  back (on this or another computer). **Restore defaults** goes back to Adaptive Glass and keeps your presets.
- **Appearance:** Automatic (the system's or Maziar's light/dark), Light, Dark, or Scheduled (dark and light from
  times you choose).
- **Glass:** transparency, thickness, tint colour and intensity, reflection, refraction, and dynamic reflections
  (follow the pointer).
- **Background:** blur, colour saturation, darkness, brightness, and the gradient tint (two to six colours).
- **Edges:** border colour, thickness and opacity, shadow intensity, corner radius.
- **Jelly motion:** jelly intensity and animation speed. Small controls move more than large surfaces.
- **OO-shee:** match the window glass, or keep OO-shee's own glass.

With **Reduce Motion** turned on in macOS the glass stays still, and with **Reduce Transparency** it becomes solid.
A web page can't show the desktop behind the window, so the glass floats over its own backdrop instead.

## Language

Change the interface language with the language menu on the Projects page or in **Settings → General → Language**.

## Your settings are remembered

Font, size, bold, text colour, PDF dimming, shortcuts, chat commands and language are saved on this computer (as well
as in the browser), so they survive Numenor starting on another port. Only these preferences are stored — never keys,
passwords or invite links — and they are never put in a project or shown to invited people.

## MCP access (MAX Agentic)

**Settings → MCP access** (Projects page) approves MCP clients such as MAX Agentic, and a project's **Tasks** panel
reviews the changes they propose. See the MAX Agentic pages in Help for the setup.
