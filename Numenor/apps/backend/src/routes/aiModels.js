import { catalog } from '../services/ai/catalog.js';
import { cancelInstall, discardInterruptedInstall, installModel, removeModel, stopRuntime } from '../services/ai/localModels.js';
import {
  cancelGeneration, checkApple, configureRemote, getAIStatus, selectProvider, setTaskProvider, testRemote, uninstall
} from '../services/ai/providers.js';
import { applyOrder, cliModels, getInlineChatStatus, inlineChat, rewriteSelection, setInlineChatSettings, setupTool } from '../services/ai/inlineChat.js';
import { suggestCitations } from '../services/ai/citations.js';
import { suggestLabel } from '../services/ai/labels.js';
import { getProjectRoot } from '../services/projectService.js';
import { isLocalRequest } from '../utils/authUtils.js';

export function registerAIModelRoutes(fastify) {
  fastify.addHook('preHandler', async (request, reply) => {
    const route = request.routeOptions.url ?? request.url;
    if (!/^\/api\/(?:ai|agent|llm|vision|plot|transfer)(?:[/?]|$)/.test(route)) return;
    const origin = request.headers.origin;
    const sameOrigin = !origin || origin === `http://${request.headers.host}` || origin === `https://${request.headers.host}`;
    if (!isLocalRequest(request) || !sameOrigin || request.headers['sec-fetch-site'] === 'cross-site') {
      return reply.code(403).send({ ok: false, error: 'AI settings and inference are available in the local editor.' });
    }
  });
  fastify.get('/api/ai', () => getAIStatus());
  fastify.post('/api/ai/action', async (req, reply) => {
    const { action, id, provider, ...input } = req.body || {};
    const entry = catalog.find((model) => model.id === id);
    try {
      switch (action) {
        case 'install':
          if (!entry) throw new Error('Unknown model.');
          installModel(entry);
          break;
        case 'remove':
          if (!entry) throw new Error('Unknown model.');
          await uninstall(entry, removeModel);
          break;
        case 'cancel-install': cancelInstall(); break;
        case 'discard-install': await discardInterruptedInstall(); break;
        case 'cancel-generation': cancelGeneration(); break;
        case 'select': await selectProvider(provider, id); break;
        case 'configure': await configureRemote(provider, input); break;
        case 'task': await setTaskProvider(input.task, provider); break;
        case 'apple-status': await checkApple(); break;
        case 'test': return { models: await testRemote(provider, input) };
        default: throw new Error('Unknown AI action.');
      }
      return getAIStatus();
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
  // Inline chat lines ("%%ai:" …) in the editor (services/ai/inlineChat.js).
  fastify.get('/api/ai/chat', () => getInlineChatStatus());
  // Models to choose from for a command-line tool (Claude's aliases; the models Codex lists for this account).
  fastify.get('/api/ai/chat/models', async (req) => ({ models: await cliModels(String(req.query?.tool ?? '')) }));
  fastify.post('/api/ai/chat/settings', async (req, reply) => {
    try {
      const body = req.body || {};
      if (body.check) return await getInlineChatStatus({ refresh: true });
      // "Set up" / "Turn off" for one command-line tool (claude, codex, gemini).
      if (typeof body.setup === 'string') {
        const setup = await setupTool(body.setup);
        return { ...(await getInlineChatStatus()), setup: { tool: body.setup, ...setup } };
      }
      if (typeof body.disable === 'string') {
        await setInlineChatSettings({ enabled: { [body.disable]: false } });
        return await getInlineChatStatus();
      }
      await setInlineChatSettings(body);
      return await getInlineChatStatus();
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
  fastify.post('/api/ai/chat', { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
    const { messages, file, context, projectId, provider } = req.body || {};
    const controller = new AbortController();
    // The page went away (or the user pressed Cancel): stop the CLI too.
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
    try {
      let projectRoot = '';
      if (typeof projectId === 'string' && projectId) {
        try { projectRoot = await getProjectRoot(projectId); } catch { projectRoot = ''; }
      }
      return await inlineChat({
        messages, provider, projectRoot,
        file: typeof file === 'string' ? file.slice(0, 300) : '',
        context: typeof context === 'string' ? context : ''
      }, controller.signal);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
  // "Ask AI" on selected text in the editor: returns the rewritten text (the editor shows it before replacing).
  fastify.post('/api/ai/rewrite', { bodyLimit: 1024 * 1024 }, async (req, reply) => {
    const { text, instruction, file, before, after } = req.body || {};
    const controller = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
    try {
      return await rewriteSelection({ text, spelling: req.body?.spelling === true, instruction, file: typeof file === 'string' ? file.slice(0, 300) : '', before, after }, controller.signal);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
  // "Apply" in the Ask AI window: an order carried out as edits to chosen files, returned for review (not written).
  fastify.post('/api/ai/apply', { bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
    const { order, selection, rewritten, sourceFile, files } = req.body || {};
    const controller = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
    try {
      return await applyOrder({ order, selection, rewritten, sourceFile, files }, controller.signal);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
  // Automatic labels: a short name for a \section{…} or an equation (services/ai/labels.js).
  fastify.post('/api/ai/label', { bodyLimit: 64 * 1024 }, async (req, reply) => {
    const controller = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
    try {
      const { kind, text, context } = req.body || {};
      return await suggestLabel({ kind, text, context }, controller.signal);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
  // \cite{ suggestions: which of the project's own sources fit this sentence (services/ai/citations.js).
  fastify.post('/api/ai/cite', { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
    const controller = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
    try {
      const { passage, sources } = req.body || {};
      return await suggestCitations({ passage, sources }, controller.signal);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
  fastify.addHook('onClose', async () => {
    const pendingInstall = cancelInstall();
    cancelGeneration();
    await Promise.all([pendingInstall, stopRuntime()]);
  });
}
