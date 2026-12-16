// Help (Settings → Help on the Projects page and in the editor): the help pages, hybrid search over them, and
// questions answered by the AI from them. Pages and search are readable by invited people too (they are the
// same text as on GitHub); asking uses the owner's AI, so only this computer may ask.
import { helpArticles, searchHelp } from '../services/help/helpIndex.js';
import { askHelp } from '../services/help/helpAsk.js';
import { isLocalRequest } from '../utils/authUtils.js';

export function registerHelpRoutes(fastify) {
  fastify.get('/api/help/articles', async () => helpArticles());

  fastify.get('/api/help/search', async (req) => {
    const query = typeof req.query?.q === 'string' ? req.query.q : '';
    const matches = await searchHelp(query, 10);
    return { matches: matches.map(({ text, ...rest }) => ({ ...rest, snippet: text.slice(0, 280) })) };
  });

  fastify.post('/api/help/ask', { bodyLimit: 64 * 1024 }, async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send({ error: 'Only the project owner can ask the AI.' });
    const controller = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
    try {
      return await askHelp({ question: req.body?.question, history: req.body?.history }, controller.signal);
    } catch (error) {
      // No AI (or it failed): still give the matching help sections.
      const matches = await searchHelp(String(req.body?.question ?? ''), 5).catch(() => []);
      return reply.code(400).send({ error: error.message, matches });
    }
  });
}
