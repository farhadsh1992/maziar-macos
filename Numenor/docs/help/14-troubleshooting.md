# Troubleshooting and common questions

Keywords: problem, error, not working, fails, broken, help, why, can't, cannot, blank, stuck, slow, FAQ, fix

## The PDF doesn't appear or the compile fails

When there is no PDF, a window names the most likely cause, its file and line, and the fix (click **Compile failed**
in the bottom bar to open it again). Open the **Problems** panel (bottom bar) for all errors with file and line, and the LOG for the full compile log. Check that
a TeX compiler is installed (**Projects page → Settings → LaTeX compilers**) and that the right main file and engine
are chosen (XeLaTeX or LuaLaTeX for documents using `fontspec`). A compile that runs forever (often an unclosed
environment) stops after 3 minutes; fix the source and compile again.

## PDF pages turn white

Pages that lose their picture, for example when the computer is short of memory, are drawn again within a few
seconds. If a page stays white, scroll away and back. You don't need to compile again.

## "File not found" for an image, \input or .bib

Look at the red box above the PDF: it names the missing file and, from the history, says whether it was moved (with
**Move it back**) or deleted.

## The AI buttons say "Choose an AI model" / nothing answers

AI starts Off. Choose a provider in **Settings → AI & Models**, or a model for that task under **Model for each task**.
A command-line tool (Claude Code, Codex, Gemini CLI, Muse Code) must be installed, signed in and turned on with **Set up**
in **Settings → Inline chat**.

## ChatGPT (Codex) doesn't answer

Open **Settings → AI & Models → Command-line tools** and click **Set up** (or **Check again**) next to Codex: it asks a
test question and reports the real problem. "Can't use the model …" means the model in Codex's settings isn't available
for your ChatGPT account — pick one in the **Model** list (Set up does this by itself when no model is chosen). "Not
signed in" means run `codex login` in Terminal. Very slow answers: set **Thinking effort** to Low or Medium. Numenor runs
Codex without your Codex MCP servers, so their sign-in messages don't matter here.

## Claude Code, Gemini CLI or Muse Code doesn't answer

Click **Set up** next to the tool: it checks the installation and sign-in and asks a test question, and shows the
Terminal commands to install or sign in if something is missing (`claude auth login`, `gemini`, `muse`).

## The AI can't see my picture

Local models and Apple's model can't read pictures. Choose a remote model that can see, or a command-line tool
(Claude Code, Codex, Gemini CLI), for "AI chat & agent".

## An invited person can't open the link

They need the 8-character access code too (shown next to their name in Share). Your computer must be on, Numenor must
be running and sharing must be on. After ten wrong codes the link is locked for 15 minutes. Temporary tunnel links change
when sharing restarts — set **Same link every time** to avoid that.

## A bar says the file changed on another computer

The project is in a synced folder and was edited elsewhere while you had unsaved changes. Choose **load the new
version** or **keep yours**; nothing is overwritten without asking.

## An unwanted \label was added

Press Cmd/Ctrl + Z right away, or turn automatic labels off in **Settings → Editor & LaTeX → Automatic labels**.

## My settings went back to the defaults

Settings are saved on this computer and in the browser. If you opened Numenor from another browser or computer, its
settings are separate.
