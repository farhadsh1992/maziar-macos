# Setting up AI and models

Keywords: AI, LLM, model, provider, setup, configure, Ollama, OpenAI, Gemini, Qwen, local model, Apple Intelligence, Foundation Models, API key, endpoint, Keychain, task, Claude Code, Codex, ChatGPT, Gemini CLI, Muse Code, command-line tools, CLI, sign in, off

## Turning AI on

AI starts **Off**. Open **Numenor Settings → AI & Models** (in the editor) and choose a provider:

- **Managed local model** — a Qwen3 model Numenor downloads and runs itself (Apple Silicon, macOS 14+).
- **Apple Foundation Models** — Apple's on-device model (macOS 26+ with Apple Intelligence available).
- **Ollama** — models you run with Ollama on this or another computer.
- **OpenAI-compatible endpoint** — OpenAI or any compatible server, such as a llama.cpp server.
- **Gemini** — Google's models with an API key.

Choosing a provider and testing a remote connection are explicit buttons. Keys are kept in the macOS Keychain,
never in a project.

## Managed local models

**Download & Install** prepares the pinned llama.cpp runtime and verifies the Qwen3 model before installing it; the
list shows the download size. The model starts when needed (2,048 tokens of context) and unloads after two idle
minutes. An interrupted download can be retried. Removing the active model switches AI Off.

## A different model for each task

**AI & Models → Model for each task** lets each part of Numenor use its own model: Ask AI (and Check Spelling), the
inline chatbot, AI chat & agent, search & translation, figures & images, template transfer, automatic labels and
Help questions. "Active provider" follows the main choice. The Ask AI window and the chat & agent panel show their
model at the top, and you can change it there too.

## Using Claude Code, Codex (ChatGPT), Gemini CLI or Muse Code with your own account

Every task can also use a command-line tool signed in with **your own** account: **Claude Code** (Claude),
**Codex** (ChatGPT), the **Gemini CLI** (Google) or **Muse Code** (Meta). Numenor never stores these sign-ins —
each person who installs Numenor signs in to their own tools. **Set up** next to a tool (in **Settings → AI & Models
→ Command-line tools**, and in **Settings → Inline chat**) checks that it is installed and signed in on this computer,
asks it a short test question and only then turns it on; if something is missing it says what, with the Terminal
commands to copy. **Turn off** stops Numenor from using it. Claude Code and Codex start
on; the Gemini CLI and Muse Code start off. With a command-line tool the agent answers directly instead of making
tool calls, and pictures are handed to the tool as files.

## Choosing the model of a command-line tool

When a tool is on, its row shows a **Model** field: Claude Code offers Sonnet, Opus and Haiku; Codex lists the models
your ChatGPT account can use (from Codex itself); for the Gemini CLI and Muse Code type a model name or leave it empty
for the tool's default. Codex also has **Thinking effort** (Low, Medium — recommended —, High, or Codex's own setting):
higher is slower. If Codex's own default model can't be used with your account, Set up (or the first request) picks a
model from the list by itself and shows it in the Model field.

## Who can use the AI

Only the person whose computer runs Numenor (the project owner). People you share a project with can edit and
compile, but they can't use your AI models or keys.
