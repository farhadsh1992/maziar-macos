# Maziar — development prompts

The prompts used to drive each development phase of Maziar, kept verbatim so the reasoning behind a
feature can be traced back to what was asked. Phases 1–9 predate this file and weren't recorded here.

---

## Phase 10 — OpenPrism editor: file management, PDF navigation and editing

Update the OpenPrism editor to improve project file management, PDF navigation, and editing:

1. Fix image uploads
   * Allow users to upload images directly into any project folder or subfolder.
   * Support drag-and-drop uploads and a file picker.
   * Show uploaded images in the project tree and make them available to LaTeX through their relative paths.
   * Display clear upload errors when an operation fails.
2. Preserve the PDF position after compilation
   * Keep the current page, scroll position, and zoom level when the PDF refreshes after compilation.
   * Avoid returning to the first page after every compilation.
   * If the document changes significantly, restore the closest valid position.
3. Add bidirectional LaTeX–PDF navigation
   * Implement SyncTeX support so users can jump from a location in the LaTeX editor to the corresponding position in the PDF.
   * Allow users to jump from the PDF back to the corresponding source file and line.
   * Open the correct source file automatically when the project contains multiple `.tex` files.
   * Highlight the destination briefly and provide clear mouse gestures or shortcuts for both directions.
4. Improve PDF zoom and movement
   * Provide smooth scrolling, responsive panning, and mouse-based zooming, similar to Overleaf.
   * Support trackpad pinch-to-zoom and Ctrl/Cmd + mouse wheel, keeping the zoom focused around the pointer.
   * Include zoom-in, zoom-out, fit-to-width, and fit-to-page controls.
   * Let users resize the editor and PDF panels by dragging the divider.
   * Preserve normal scrolling when the zoom modifier is not pressed.
5. Show LaTeX errors and warnings
   * Display compilation errors and warnings in a clear, collapsible panel.
   * Include the source filename, line number, and a readable message whenever available.
   * Clicking an error should open the relevant file and highlight the affected line.
   * Mark reported errors in the editor and keep the full compilation log accessible.
6. Add spelling and grammar checking
   * Check natural-language text while respecting LaTeX syntax.
   * Exclude commands, equations, citation keys, labels, file paths, and code blocks.
   * Underline issues and offer suggestions with options to ignore a suggestion or add a word to a dictionary.
   * Provide controls to enable or disable checking and select the document language.

Inspect the existing implementation first, then implement these improvements using the current app
architecture. Verify the complete workflow with a project containing multiple source files, nested
image folders, and several PDF pages. Confirm that uploads, compilation, position preservation,
source–PDF navigation, zoom controls, error links, and grammar suggestions work together.

### Status

Done (2026-11-20). Shipped as `Sources/Maziar/Resources/OpenPrism/maziar-openprism.patch`, applied by
`OpenPrismServer` on start, plus the `MaziarSpell` helper target. Verified in a browser against a test
project (main.tex + two `\input` chapters, images in `figures/plots/` and `figures/photos/2024/`, 4–5
PDF pages): nested drag-and-drop and picker uploads, upload error message, uploaded images compiling by
relative path, position kept across recompiles and clamped when the PDF shrank, pointer-anchored zoom,
fit modes, divider resize, SyncTeX both ways across files with highlight, error links opening the right
file and line, and spelling/grammar suggestions with LaTeX excluded. See README → "OpenPrism editor
improvements (Phase 10)".

--------------------
# Phase 11: 
# Make LaTeX headings, equations, tables, and notes easier to find in Numenor

Implement these features in my existing Numenor Xcode project. Numenor is a macOS LaTeX editor based on OpenPrism. I want to scan long research papers quickly, navigate between headings, and read equations and tables while editing.

First inspect the existing source editor, LaTeX tokenizer or parser, theme system, folding, Outline, PDF preview, and local Settings. Reuse the existing editor and its APIs. Apply all styling and previews as editor decorations so they preserve the source text, line numbers, and compiled output.

## 1. Style LaTeX section headings

Give each heading level a distinct visual treatment:

- `\section{...}` — Bold, high-contrast title with a thin gold gutter marker and a subtle full-width background tint. Add a little vertical space above the heading if the editor supports it without disrupting scrolling or cursor placement.
- `\subsection{...}` — Semibold title with a thinner, muted slate-blue gutter marker.
- `\subsubsection{...}` — Semibold title at the regular editor size with a plain background.

Keep the LaTeX commands and braces visible and editable. Support starred forms such as `\section*{Acknowledgments}`, optional short titles, nested braces, and multiline titles. Use the parser or tokenizer to ignore commands inside comments, verbatim environments, and code blocks. Support both the light and dark themes.

## 2. Highlight, fold, and preview display equations

- Give display math blocks a subtle blue-gray background and a thin vertical rule. Support `equation`, `equation*`, `align`, `align*`, `gather`, `gather*`, and `\[...\]`.
- Add a gutter fold control for multiline blocks. Use an existing `\label` in the folded summary, for example `Equation · eq:rag-maxsim`. For an unlabeled block, use `Equation · 4 lines`.
- Keep inline math within the normal text flow and give it subtle syntax highlighting. While a display block is unfinished, keep any decoration local so an unmatched delimiter cannot tint or fold the rest of the file.
- Add **Preview Equation** to the editor context menu when the cursor is inside a display equation. Render that equation in a compact strip below its source with a close control. Reuse a local renderer if available, or integrate a local renderer such as KaTeX. If a command or project macro cannot be rendered, show a short message and direct the user to the compiled PDF.

## 3. Highlight, fold, preview, and insert tables

- Give table source blocks a subtle border or gutter accent that is visually distinct from equations. Recognize `table`, `table*`, `tabular`, `tabular*`, `tabularx`, and `longtable`.
- When a `table` wrapper contains a tabular block, style and fold it as one table. Support standalone tabular blocks as well.
- Use the caption and label in the fold summary where available. For example, `Table · Retrieval Results · tab:results`. Fall back to a short summary such as `Table · 8 lines`.
- Add **Preview Table** to the editor context menu inside a table. Show a read-only grid below the source for supported table syntax, including simple rows, columns, headers, and captions. Handle escaped cell separators correctly. If a table uses unsupported formatting or custom macros, provide a **View in PDF** action. Keep the preview closed by default.
- Add an **Insert Table** action to the existing insertion toolbar or menu. Reuse any existing snippet system. Let the user choose rows, columns, and whether to include a header, then insert editable LaTeX at the cursor.

## 4. Add styled comment headings

Recognize this optional Numenor convention on standalone LaTeX comment lines, after any leading indentation:

```latex
%%h1/g> Experiments
%%h2/r> Results to verify
%%h3/b> Recall@10 analysis
%%h4/p> Dataset notes
%%h5/o> Check before submission
```

Use `%%h<level>/<color>> <heading text>` as the format. For example, in `%%h1/g> Experiments`, `h1` selects the largest heading size and `g` selects green.

| Level | Display size |
|---|---|
| `h1` | Largest and bold |
| `h2` | Large and bold |
| `h3` | Medium and semibold |
| `h4` | Slightly above normal and semibold |
| `h5` | Normal editor size and semibold |

| Color code | Heading color |
|---|---|
| `g` | Green |
| `r` | Red |
| `b` | Blue |
| `p` | Purple |
| `o` | Orange |

- Apply the selected size, weight, and color to the heading text. Keep the marker, such as `%%h1/g>`, visible, editable, and muted.
- Use theme-appropriate shades for both light and dark mode. Preserve line spacing, cursor placement, line numbering, and scrolling when the heading font size increases.
- Keep ordinary `%` comments, regular `%%` comments, and invalid markers styled as normal comments. Ignore markers shown inside verbatim or code environments.
- These lines are LaTeX comments. Preserve the exact source on save and keep the notes out of the compiled PDF. Keep them separate from the document heading hierarchy in Outline.

## 5. Connect document headings to Outline

- Show `\section`, `\subsection`, and `\subsubsection` as an indented tree.
- Clicking a heading should jump to its source. Moving the cursor into the section body should highlight the enclosing heading in Outline.
- Support `.tex` files and `.txt` files explicitly set to **LaTeX mode**. Reuse the existing language-mode setting where possible. My project uses `main.txt` and section files such as `04-retrieval-augmented-generation-rag.txt`. Support those files without requiring renames.

## 6. Add local Editor settings

In **Settings → Editor → LaTeX**, add independent switches:

- **Highlight section headings**
- **Highlight equations**
- **Enable equation folding**
- **Enable equation preview**
- **Highlight tables**
- **Enable table folding**
- **Enable table preview**
- **Style comment headings**
- **Show LaTeX Outline**

Save these preferences locally on the current Mac. Apply changes immediately and retain them after relaunch. Keep the **Insert Table** action available independently of table highlighting and preview.

When a preview setting is turned off, close any open preview of that type and hide its context-menu action. When folding is turned off for equations or tables, expand blocks of that type. Turning off styling should restore the normal source appearance while preserving the source text and any other enabled features.

## 7. Verify in the existing editor

Use a sample document with starred and multiline section headings, an optional short title, commented-out headings, labeled and unlabeled equations, an unfinished equation, a labeled table with a caption, and a standalone `tabular`. Include one unsupported table or equation to verify the PDF fallback. Test all five comment heading levels and colors, plus a normal `%` comment, an invalid marker, and a marker inside a verbatim example.

Check light and dark mode, `.tex` files, and `.txt` files in LaTeX mode. Toggle each setting, relaunch the app, and verify that preferences persist. Confirm that folding, previews, and Outline navigation preserve typing, selection, undo, source line numbers, scrolling, compilation, and source-to-PDF navigation.

Run the relevant Xcode build and checks. Report what changed, where the controls are, and any editor or preview limitations you verified.







# Phase 12:
# Add AI model management to Numenor

Implement **Settings → AI & Models** in my existing Numenor macOS Xcode project. I want to select a local model, click **Download & Install**, and have Numenor prepare it automatically. After installation, I should be able to use it, switch to another model, or remove it to reclaim disk space.

First inspect the current Settings UI, persistence, app sandbox and distribution configuration, and any existing AI or HTTP client code. Reuse the app’s architecture and theme. Implement and verify the complete workflow in the app.

## 1. Default state and provider settings

On a fresh installation, set the active provider to **Off**. Launching Numenor or opening Settings must never start a model download, start an inference runtime, or contact an AI provider. Editing and PDF compilation must work with AI off.

In **Settings → AI & Models**, show these choices:

| Provider | Settings and actions |
|---|---|
| Off | Disable AI. Keep installed models available for later use. |
| Local models | Browse the catalog, download and install a model, select an installed model, and remove installed models. |
| Apple Foundation Models | Show availability on the current Mac. Allow selection when Apple Intelligence and the system model are available. System model installation and removal remain in macOS settings. |
| Ollama endpoint | Enter a local or self-hosted Ollama URL, test the connection, and choose an installed model from that server. |
| OpenAI-compatible endpoint | Enter a base URL and model ID, with an API key field where required. Support a `llama.cpp` server, including one hosted on my EVO-X2. |
| Gemini API | Enter an API key, choose an available model, and test the connection. Identify this as cloud inference and link to pricing and data-use terms. |

Save API keys in macOS Keychain. Keep provider switching explicit. If a local model is unavailable, show its status and a recovery action. Any switch to a remote provider requires the user to select it.

## 2. Local model catalog

Start with these catalog entries. Verify the exact artifact identifiers, sizes, compatibility, and license for the runtime you choose.

| Model | Suggested role |
|---|---|
| Qwen3 0.6B, 4-bit | Smallest option for simple text actions |
| Qwen3 1.7B, 4-bit | Recommended starting model for an 8 GB Mac |
| Qwen3 4B Instruct, 4-bit | Optional larger model for more demanding writing and diagnostics |

For each model, show its name, quantization, download size, installed state, and license link. Label download size separately from runtime memory use. Show **Download & Install** for available models, and **Use model** and **Remove** for installed models.

Keep the catalog data-driven so I can add further models later. Treat the 8 GB recommendation as a starting point. Benchmark it with Numenor and the PDF preview open.

## 3. Download, install, switch, and remove

- **Install:** Start only after the user clicks **Download & Install**. Check disk space and runtime compatibility, prepare the local inference runtime if needed, and download the selected artifact. Show progress, cancellation, and retry. Verify the artifact against a pinned checksum before marking it installed.
- **Use:** Let the user activate any installed model without downloading it again. After a successful first install, make the model easy to activate from the same screen.
- **Switch:** Allow multiple installed models, with one active model at a time. Release the previous model when switching. Offer **Remove current model and install another** as a space-saving workflow, with clear confirmation before deletion.
- **Remove:** Stop or unload the model first, delete its app-managed files, and update Settings. If the removed model was active, change the provider to **Off**. Keep the actions and files of independently managed Ollama servers separate from Numenor’s model management.
- **Recover:** Handle network interruptions, insufficient space, cancellation, app relaunch, and partial downloads. Use staged downloads so an interrupted install cannot appear as an installed model.

Use a supported local inference approach that fits Numenor’s existing signing, sandbox, and distribution model. Store Numenor-managed assets in application support storage. Keep the UI responsive throughout installation and removal.

## 4. Keep local inference lightweight

Start the active model on demand, run one request at a time, and begin with a 2,048-token context for the recommended 8 GB configuration. Unload the model after inactivity. Add a status indicator for loading, ready, generating, and unavailable, plus a way to cancel generation.

Give the editor’s AI features one shared connection to the active provider. If **Polish selection**, **Explain equation**, or **Diagnose compile error** already exist, wire them to this setting. Pass only the selection or log excerpt relevant to the requested action. Clearly identify when an active provider sends content off-device. Keep this task focused on model management and provider integration.

## 5. Verify the complete workflow

Verify a fresh launch with AI off and zero models installed. Complete one real local-model install, activate it, run a short inference request, switch models, and remove the active model. Check that Settings reflects each change and that removal reclaims the model’s storage.

Also verify cancel and retry, interrupted downloads after relaunch, insufficient space, and remote connection failures. Confirm that editing and PDF compilation still work with AI off. Run the relevant Xcode build and report which workflows you verified and which require a specific Mac, server, or API key to test.

final increses version into Beta 1.2.0 and update github

----------------------------
## [Done] phase 14:
Add per-file writing status tags to the Project Files sidebar in my existing Numenor macOS LaTeX editor. Apply this feature to `.txt` files only. Inspect the existing file tree, theme styles, and project metadata first, then implement the feature using the app’s existing architecture.

## 1. File row design

Keep the existing TXT badge on the left and the filename in the center. Reserve a small, consistently aligned slot at the far right for the status button. Keep the current active-file highlight and make sure long filenames do not push the status button out of view.

Use these statuses and SF Symbols:

- To do — `clock`, a muted slate outline clock.
- In progress — `play.circle.fill`, an antique gold circle with a play triangle. Use Numenor’s existing gold accent or `#D9B779` as a starting point.
- Done — `checkmark.circle.fill`, a green circle with a checkmark.
- No status — keep the slot visually empty until the user hovers over the row or navigates to it with the keyboard. Then reveal a subtle “Set status” button.

Make the icons legible in both light and dark mode. Each file can have one status. Statuses are set manually and are independent of PDF compilation.

## 2. Hover to view

When the pointer rests on a status icon, show a read-only tooltip with the status name. For “To do” and “In progress,” also show the saved date and note if present. Format the date using the user’s locale, omit empty fields, and allow the note to wrap.

Make the same information available to keyboard and VoiceOver users. Hovering or focusing the button must leave the status unchanged.

## 3. Click the tag button to edit

The trailing status button is the only control for setting, editing, or clearing a tag. Clicking it opens a compact popover anchored to that file row. Clicking the filename still opens the file as usual. Keep existing right-click file actions, with status editing available only through the trailing button.

In the popover:

- Show “To do,” “In progress,” and “Done” with their icons. Clearly indicate the current selection.
- When “To do” or “In progress” is selected, show an optional multiline Note field and an optional Date picker with a “Clear date” action.
- Include “Save,” “Cancel,” and “Clear status.” Save commits the status, note, and date together. Cancel or Escape closes the popover and discards unsaved edits. “Clear status” removes the saved status, note, and date.
- Preserve the note and date when switching between “To do” and “In progress.” When the file is marked “Done,” hide those details in the popover and tooltip, but retain them so they reappear if the file is moved back to “To do” or “In progress.”

## 4. Persistence

Store the status, note, and date in project metadata without changing the contents of the `.txt` file. Reuse the existing persistence mechanism and stable file identity where available. The tag and its details must follow the file when it is renamed or moved within the same project.

Existing files without a status should remain untagged. Existing status records without a note or date should load with those fields empty.

## 5. Verification

Build and run the existing Xcode scheme. In both light and dark mode, verify that:

- An untagged `.txt` file can be tagged through its trailing button, and files of other types have no status control.
- Hover shows the saved status, note, and date without changing them. The popover supports keyboard navigation, and Cancel or Escape discards edits.
- Switching statuses preserves or hides the note and date as specified. Clear status removes all three saved values.
- The tag survives reopening the project and follows the file after a rename or move.
- Opening files, drag-and-drop, the active-file highlight, and existing context menu actions still work.

Report the files changed, the checks completed, and anything you could not verify.

---------------------------------------------------

# [done] Phase 15:
# Phase 15: Add a Comments button to Numenor’s bottom status bar

Move the **Comments** button from the top toolbar shown in the mockup to the bottom status bar, immediately after **Spelling**. Reuse the status bar’s existing spacing and typography. Use a speech-bubble icon, the label **Comments**, and a thin amber border. Keep the border visible in both light and dark mode.

## Comments popover

- Clicking **Comments** opens a popover above the button. Keep the editor selection and commented passage visible.
- When I select text and choose **Add Comment** from the editor’s context menu, open the same popover with a short quote of the selected text and a field for the note.
- Include **This File** and **Project** filters. Each row shows the note, its source line, and the filename when viewing project-wide comments.
- Clicking a note opens its file if needed, scrolls to the anchored passage, and highlights it. Use a subtle amber highlight in the editor and a speech-bubble marker in the gutter. Keep comments and highlights out of the LaTeX source and compiled PDF.

## Animate the button border when a note is selected

- When I select a specific note from the popover or click its gutter marker, send a short, brighter amber light around the full perimeter of the **Comments** button. Make it travel clockwise once, then return to the normal border.
- Aim for about **one second per pass**. If I select another note before the pass finishes, restart the animation for the new selection.
- Keep the animation on the border. The button label, icon, size, and status bar layout should stay steady.
- Trigger the animation when a specific note is selected. Opening the list or switching between **This File** and **Project** should leave the border steady.
- Respect macOS **Reduce Motion**. In that mode, briefly brighten the entire border with no traveling effect.

## Verify

Select a note in the current file and one in another file. Confirm that both jump to and highlight the correct text and trigger one border pass. Check the same behavior from a gutter marker. Verify that the button sits immediately after **Spelling**, that the popover fits above it in a narrow window, and that the border works in light mode, dark mode, and Reduce Motion. Run the Xcode build and report what you verified.

- we can change size of outline to can more space from Project Files in numenor editor, it also can seprate in window that we click it to alaway show in top of all window. 


# [done] Phase 16
# Add a Comments button to Numenor’s bottom status bar

Move the **Comments** button from the top toolbar shown in the mockup to the bottom status bar, immediately after **Spelling**. Reuse the status bar’s existing spacing and typography. Use a speech-bubble icon, the label **Comments**, and a thin amber border. Keep the border visible in both light and dark mode.

## Comments popover

- Clicking **Comments** opens a popover above the button. Keep the editor selection and commented passage visible.
- When I select text and choose **Add Comment** from the editor’s context menu, open the same popover with a short quote of the selected text and a field for the note.
- Include **This File** and **Project** filters. Each row shows the note, its source line, and the filename when viewing project-wide comments.
- Clicking a note opens its file if needed, scrolls to the anchored passage, and highlights it. Use a subtle amber highlight in the editor and a speech-bubble marker in the gutter. Keep comments and highlights out of the LaTeX source and compiled PDF.

## Animate the button border when a note is selected

- When I select a specific note from the popover or click its gutter marker, send a short, brighter amber light around the full perimeter of the **Comments** button. Make it travel clockwise once, then return to the normal border.
- Aim for about **one second per pass**. If I select another note before the pass finishes, restart the animation for the new selection.
- Keep the animation on the border. The button label, icon, size, and status bar layout should stay steady.
- Trigger the animation when a specific note is selected. Opening the list or switching between **This File** and **Project** should leave the border steady.
- Respect macOS **Reduce Motion**. In that mode, briefly brighten the entire border with no traveling effect.

## Verify

Select a note in the current file and one in another file. Confirm that both jump to and highlight the correct text and trigger one border pass. Check the same behavior from a gutter marker. Verify that the button sits immediately after **Spelling**, that the popover fits above it in a narrow window, and that the border works in light mode, dark mode, and Reduce Motion. Run the Xcode build and report what you verified.

In final, update version and publish in github. 



# phase 
keep defult latex mode turn on , latex mode just turn on halight , latex always should show with other color to be different from normal text. 
for command with pur % change color into #9E3D05 , 

extend history save for month/week , we select in local setting of numenor  

halight for figure too, for figure use green 


# phase 17:
# Fix Workspace AI chat colors in Numenor

In my existing Numenor macOS Xcode project, fix the message colors in the **Workspace AI** window. Apply the same styling to the **Chat** and **Draft a LaTeX project** agent conversations.

In the screenshot, my message appears as pale text on a nearly white bubble in dark mode, and the AI response is gold. I want gold text with a light-blue highlight for **my messages**, and white or black text for **AI responses** depending on the theme.

## Message styling

| Element | Dark mode | Light mode |
|---|---|---|
| My message text | Bright gold | Deep gold with enough contrast against the bubble |
| My message bubble | Translucent light-blue tint over the dark surface | Soft light-blue fill |
| AI response text | White | Black |
| AI response background | Existing dark conversation surface | Existing light conversation surface |

- Use a soft light-blue highlight for my message bubble. In dark mode, keep the tint translucent enough that the gold text is easy to read.
- Apply the AI response color to Markdown paragraphs, headings, lists, and streaming text. Keep links identifiable and code blocks readable in both themes.
- Make sure text in the message composer and its placeholder are also readable in both themes.

## Implementation and verification

Inspect the shared message renderer and Markdown styling to find what causes the white bubble and gold AI text. Use Numenor’s existing theme and shared colors so Chat and the project agent stay consistent. Ensure the Workspace AI window follows Numenor’s selected appearance, including when the macOS appearance differs.

Test with the Workspace AI window open while switching between dark and light mode. Send a message in Chat and the project agent, and check both streaming and completed responses. Verify that a reply containing bullets, a link, and a code block remains readable. Run the Xcode build and report what you verified.



# phase 18
# Give Numenor Agent project tools and fix editor chat colors

Implement two changes in my existing Numenor macOS Xcode project. Give Agent the tools to carry out project edits, and make my messages readable in the editor’s Chat and Agent panels.

First inspect the current Agent execution flow, project and file APIs, figure import, editor buffers, and theme system. Reuse the same operations that Numenor’s manual controls use. The screenshot shows the current problems: Agent describes the files it would create, and my message appears as pale text in a nearly white box.

## 1. Let Agent work with real projects, folders, files, and figures

Expose these actions to Agent as structured tools with validated arguments and results:

| Tool | What it should do |
|---|---|
| List project files | Inspect the current project tree and identify the active compilation root. |
| Read file | Read the current editor buffer if the file has unsaved changes. |
| Create project | Use Numenor’s existing New Project workflow and open the created project. If no name or template is provided, use the existing defaults and let me edit them in the project creation form. |
| Create folder | Create a folder inside the active project and refresh Project Files. |
| Create file | Create a `.txt`, `.tex`, `.bib`, or other supported project file with the requested content. Check for an existing file first. |
| Edit file | Apply a targeted edit through the editor or project API. Preserve unsaved changes and make the result reviewable. |
| Import figure | Use Numenor’s existing figure import flow to copy a file I selected, attached, or dropped into the project. Return the actual project-relative path so Agent can insert a working `\includegraphics` reference. |
| Compile project | Run Numenor’s existing compiler when requested and report the actual result and any relevant errors. |

Agent mode should execute these tools when I ask it to make changes. Show the outcome in the conversation, with clickable links to files it created or edited. Chat mode should answer questions and draft content. Keep file mutations in Agent mode.

Use the active project or the destination I select for a new project. Keep file operations inside that project and respect macOS file access. If I ask Agent to import a figure without supplying one, open the existing file picker and continue after I select it. If an import or edit fails, show which step failed and which prior changes succeeded. Use the app’s existing review flow before overwriting an existing file or replacing a large block of content.

## 2. Execute a multi-step request in order

Support requests like:

> Make three `.txt` files for Sections 1, 2, and 3, link them to `main.txt`, and add anything missing.

For this request, Agent should:

1. Inspect the project, `main.txt`, and any existing section files. Reuse the project’s existing section folder or create `sections/` if one is needed.
2. Create `sections/section1.txt`, `sections/section2.txt`, and `sections/section3.txt`. Use existing section titles and content when available. If a section has no source content, add a clear LaTeX comment marking what still needs to be written.
3. Update `main.txt` with the actual relative paths, in order, inside the document body:

   ```latex
   \input{sections/section1.txt}
   \input{sections/section2.txt}
   \input{sections/section3.txt}