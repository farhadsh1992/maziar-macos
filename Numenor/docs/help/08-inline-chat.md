# Inline chat in the source (%%?:, %%ai:, %%gpt:)

Keywords: inline chat, comment chat, %%?:, %%ai:, %%gpt:, chatbot, agent, ChatGPT, Codex, Claude Code, question in the document, commands, prefixes

## Ask a question inside the document

On a line of a `.tex` file type a command and your question, then press Enter:

- `%%?:` — the chatbot (the model set for "Inline chatbot" in AI & Models).
- `%%ai:` — the agent: Claude Code with your own Claude account; it can read the project's files.
- `%%gpt:` — the ChatGPT worker: the Codex CLI with your own ChatGPT account.

The answer appears below as `%%?>` / `%%ai>` / `%%gpt>` comment lines, so the document still compiles. Shift+Enter
makes a normal new line. Typing `%%` suggests the commands. Cmd/Ctrl + I starts a `%%ai:` line.

## Asking for changes

Ask for a change ("change all subsections into sections") and the answer proposes the edits with **Yes** / **No**
buttons: Yes applies them; either way the conversation is removed. A question typed right under an answer follows up
on it.

## Changing the commands

**Settings → Comments** changes the commands (each starts with `%%` and ends with a colon). The older `%%%chat:`,
`%%%ai:`, `%%%chatgpt:` keep working. **Settings → Inline chat** shows whether Claude Code, Codex, the Gemini CLI and
Muse Code are installed and signed in. Inline chat works only on the computer that owns the project.
