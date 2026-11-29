import { randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { STATE_DIR } from '../config/constants.js';
import { isLocalRequest } from '../utils/authUtils.js';
import { agentClientSettings, agentProjectOwner, agentProjectTool, connectAgentClient } from '../services/agenticProjects.js';
import { numenorTools } from '../../../../scripts/agentic-tools.mjs';

export async function registerAgenticRoutes(fastify) {
  await fs.mkdir(STATE_DIR, { recursive: true });
  const tokenFile = path.join(STATE_DIR, 'max-agentic.token');
  try { await fs.writeFile(tokenFile, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const expected = Buffer.from('Bearer ' + (await fs.readFile(tokenFile, 'utf8')).trim());
  const toolNames = new Set(numenorTools.map((tool) => tool.name));

  const local = async (request, reply) => {
    if (!isLocalRequest(request)) return reply.code(403).send({ error: 'Local access only.' });
    reply.header('Cache-Control', 'no-store');
  };

  const bridgeOnly = async (request, reply) => {
    await local(request, reply);
    if (reply.sent) return;
    const given = Buffer.from(request.headers.authorization ?? '');
    if (request.headers.origin || expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return reply.code(403).send({ error: 'Invalid MCP credentials.' });
    }
  };

  const ownerOnly = async (request, reply) => {
    await local(request, reply);
    if (reply.sent) return;
    const origin = request.headers.origin;
    if (request.headers.authorization || request.headers['x-numenor-owner'] !== 'review' ||
        ((origin || request.method === 'POST') && origin !== `${request.protocol}://${request.headers.host}`)) {
      return reply.code(403).send({ error: 'Open the local Numenor editor.' });
    }
  };

  fastify.post('/api/max-agentic/connect', { preHandler: bridgeOnly, bodyLimit: 4096 }, (request) =>
    connectAgentClient(request.body?.client ?? {}));

  fastify.get('/api/max-agentic/settings', { preHandler: ownerOnly }, () => agentClientSettings());
  fastify.post('/api/max-agentic/settings', { preHandler: ownerOnly, bodyLimit: 50_000 }, (request) =>
    agentClientSettings(request.body ?? {}));

  fastify.post('/api/max-agentic/tool', { preHandler: bridgeOnly, bodyLimit: 200_000 }, async (request, reply) => {
    const { name, args } = request.body ?? {};
    if (!toolNames.has(name) || !args || typeof args !== 'object' || Array.isArray(args)) {
      return reply.code(400).send({ error: 'Invalid tool or arguments.' });
    }
    return agentProjectTool(name, args, request.body?.client ?? {});
  });

  fastify.get('/api/max-agentic/owner/:projectId', { preHandler: ownerOnly }, (request) =>
    agentProjectOwner(request.params.projectId));

  fastify.post('/api/max-agentic/owner/:projectId', { preHandler: ownerOnly, bodyLimit: 200_000 }, async (request, reply) => {
    const { action, ...input } = request.body ?? {};
    if (!['share', 'draft', 'revise', 'approve', 'reject'].includes(action)) {
      return reply.code(400).send({ error: 'Invalid owner action.' });
    }
    return agentProjectOwner(request.params.projectId, action, input);
  });
}
