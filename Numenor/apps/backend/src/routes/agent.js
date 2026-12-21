import { nextProjectStep, projectAgentRequest } from '../services/projectAgent.js';
import { isLocalRequest } from '../utils/authUtils.js';
import { callOpenAICompatible } from '../services/llmService.js';
import { runToolAgent } from '../services/agentService.js';
import { taskProvider } from '../services/ai/providers.js';
import { getLang, t } from '../i18n/index.js';
import { BIBTEX_STYLE_RULE, formatBibtexInText } from '../utils/bibFormat.js';

// Files attached in the chat / agent panel. The browser has already turned them into what a model can read:
// pictures (and frames taken from a video) as image data URLs, and text, tables, code and PDF text as text.
const imageData = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
function readAttachments(value) {
  const images = [];
  const texts = [];
  let textBudget = 200_000;
  for (const item of Array.isArray(value) ? value.slice(0, 12) : []) {
    const name = typeof item?.name === 'string' ? item.name.replace(/[\r\n]/g, ' ').slice(0, 200) : 'attachment';
    if (item?.kind === 'image' && typeof item.data === 'string' && imageData.test(item.data) && images.length < 8) {
      images.push({ name, url: item.data });
    } else if (item?.kind === 'text' && typeof item.data === 'string' && textBudget > 0) {
      const body = item.data.slice(0, textBudget);
      textBudget -= body.length;
      texts.push(`Attached file "${name}"${body.length < item.data.length ? ' (cut short)' : ''} (read-only):\n<<<\n${body}\n>>>`);
    }
  }
  return { images, texts };
}

/** The user's message as text, or as text + pictures when images are attached. */
function userContent(text, { images, texts }) {
  const full = [text, ...texts, images.length ? `Attached pictures: ${images.map((image) => image.name).join(', ')}` : '']
    .filter(Boolean).join('\n\n');
  if (!images.length) return full;
  return [{ type: 'text', text: full }, ...images.map((image) => ({ type: 'image_url', image_url: { url: image.url } }))];
}

export function registerAgentRoutes(fastify) {
  fastify.post('/api/agent/project-step', { bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send({ error: 'Only the project owner can use Agent tools.' });
    const parsed = projectAgentRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid project Agent request.' });
    try {
      return { step: await nextProjectStep(parsed.data) };
    } catch (error) {
      return reply.code(422).send({ error: `Agent could not produce a valid tool action: ${error.message}` });
    }
  });

  fastify.post('/api/agent/run', { bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    const lang = getLang(req);
    const {
      task = 'polish',
      prompt = '',
      selection = '',
      content = '',
      mode = 'direct',
      projectId,
      activePath,
      compileLog,
      interaction = 'agent',
      history = []
    } = req.body || {};
    const attached = readAttachments(req.body?.attachments);

    if (interaction === 'chat') {
      const safeHistory = Array.isArray(history)
        ? history.filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string')
        : [];
      const system = [
        'You are a helpful academic writing assistant.',
        'This is chat-only mode: do not propose edits, patches, or JSON.',
        'Respond concisely and helpfully.',
        BIBTEX_STYLE_RULE
      ].join(' ');
      const user = [
        prompt ? `User Prompt: ${prompt}` : '',
        selection ? `Selection (read-only):\n${selection}` : '',
        selection ? '' : (content ? `Current File (read-only):\n${content}` : ''),
        compileLog ? `Compile Log (read-only):\n${compileLog}` : ''
      ].filter(Boolean).join('\n\n');

      const result = await callOpenAICompatible({
        messages: [{ role: 'system', content: system }, ...safeHistory, { role: 'user', content: userContent(user, attached) }],
      });

      if (!result.ok) {
        return {
          ok: false,
          reply: t(lang, 'llm_error', { error: result.error || 'unknown error' }),
          suggestion: ''
        };
      }

      return { ok: true, reply: formatBibtexInText(result.content || ''), suggestion: '' };
    }

    // A command-line tool (Claude Code, Codex, Gemini CLI, Muse Code) can't make the agent's tool calls: answer directly instead.
    const cliAssistant = ['claude', 'codex', 'gemini-cli', 'muse-code'].includes(await taskProvider('assistant'));
    if (mode === 'tools' && !cliAssistant && !['polish', 'debug_compile', 'explain_equation'].includes(task)) {
      const withFiles = [prompt, ...attached.texts].filter(Boolean).join('\n\n');
      const toolResult = await runToolAgent({ projectId, activePath, task, prompt: withFiles, selection, compileLog, lang });
      return toolResult && typeof toolResult.reply === 'string' ? { ...toolResult, reply: formatBibtexInText(toolResult.reply) } : toolResult;
    }

    const system =
      ['debug_compile', 'compile_summary'].includes(task)
        ? 'Diagnose the supplied LaTeX compile excerpt. Return JSON with a concise reply and an empty suggestion.'
        : task === 'autocomplete'
        ? [
            'You are an autocomplete engine for LaTeX.',
            'Only return JSON with keys: reply, suggestion.',
            'suggestion must be the continuation text after the cursor.',
            'Do not include explanations or code fences.'
          ].join(' ')
        : [
            'You are a LaTeX writing assistant for academic papers.',
            'Return a concise response and a suggested rewrite for the selection or full content.',
            'Output in JSON with keys: reply, suggestion.',
            BIBTEX_STYLE_RULE
          ].join(' ');

    const user = [
      `Task: ${task}`,
      mode === 'tools' ? 'Mode: tools (use extra reasoning)' : 'Mode: direct',
      prompt ? `User Prompt: ${prompt}` : '',
      ['debug_compile', 'compile_summary'].includes(task) ? `Compile log excerpt:\n${String(compileLog || selection).slice(-2500)}`
        : selection ? `Selection:\n${selection}` : '',
      ['debug_compile', 'compile_summary'].includes(task) || selection ? '' : `Full Content:\n${content}`
    ].filter(Boolean).join('\n\n');

    const result = await callOpenAICompatible({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent(user, attached) }
      ],
    });

    if (!result.ok) {
      return {
        ok: false,
        reply: t(lang, 'llm_error', { error: result.error || 'unknown error' }),
        suggestion: ''
      };
    }

    let reply = '';
    let suggestion = '';
    try {
      // Some models wrap the JSON in a ```json fence or a sentence: read the {...} inside.
      const raw = result.content.trim();
      const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
      const body = fenced ? fenced[1] : raw;
      const parsed = JSON.parse(body.startsWith('{') ? body : body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1));
      reply = parsed.reply || '';
      suggestion = parsed.suggestion || '';
    } catch {
      reply = result.content;
    }

    return { ok: true, reply: formatBibtexInText(reply), suggestion };
  });
}
