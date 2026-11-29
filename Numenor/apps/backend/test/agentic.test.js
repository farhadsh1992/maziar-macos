import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';

const root = await mkdtemp(path.join(tmpdir(), 'numenor-agentic-'));
process.env.NUMENOR_DATA_DIR = path.join(root, 'projects');
process.env.NUMENOR_STATE_DIR = path.join(root, 'state');
process.env.NUMENOR_OWNER_NAME = 'Fixture Owner';
const { registerAgenticRoutes } = await import('../src/routes/agentic.js');
const app = Fastify();
const passphrase = 'fixture owner passphrase';
const origin = 'http://localhost:80';
let auth;
const identity = { key: 'a'.repeat(64), label: 'MAX Agentic' };

before(async () => {
  for (const id of ['shared', 'hidden']) {
    const directory = path.join(process.env.NUMENOR_DATA_DIR, id);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'project.json'), JSON.stringify({ id, name: id }));
    await writeFile(path.join(directory, 'main.tex'), `Hybrid retrieval for ${id}`);
  }
  await symlink(path.join(process.env.NUMENOR_DATA_DIR, 'hidden', 'main.tex'),
    path.join(process.env.NUMENOR_DATA_DIR, 'shared', 'external.tex'));
  await registerAgenticRoutes(app);
  auth = 'Bearer ' + await readFile(path.join(process.env.NUMENOR_STATE_DIR, 'max-agentic.token'), 'utf8');
});

after(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
});

function owner(action, input = {}, headers = {}, id = 'shared') {
  return app.inject({ url: '/api/max-agentic/owner/' + id, method: action ? 'POST' : 'GET',
    headers: { host: 'localhost:80', 'x-numenor-owner': 'review', ...(action ? { origin } : {}), ...headers },
    ...(action ? { payload: { action, passphrase, ...input } } : {}) });
}

function call(name, args = {}, headers = {}) {
  return app.inject({ method: 'POST', url: '/api/max-agentic/tool',
    headers: { authorization: auth, ...headers }, payload: { name, args, client: identity } });
}

function settings(payload) {
  return app.inject({ url: '/api/max-agentic/settings', method: payload ? 'POST' : 'GET',
    headers: { host: 'localhost:80', 'x-numenor-owner': 'review', ...(payload ? { origin } : {}) },
    ...(payload ? { payload: { ...payload, passphrase } } : {}) });
}

function connect(client = identity) {
  return app.inject({ method: 'POST', url: '/api/max-agentic/connect',
    headers: { authorization: auth }, payload: { client } });
}

async function result(request) {
  const response = await request;
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

test('scoped MCP reads, previews, decisions, drafts, and retry handling', async () => {
  const projectId = 'shared';
  assert.equal((await call('numenor_list_projects')).statusCode, 403);
  const registration = await result(connect());
  assert.equal(registration.status, 'pending');
  assert.equal((await result(settings())).clients[0].label, 'MAX Agentic');
  assert.equal((await call('numenor_project', { projectId })).statusCode, 403);
  assert.equal((await call('numenor_list_projects', {}, { authorization: 'Bearer wrong' })).statusCode, 403);
  assert.equal((await owner('share', { shared: true, timeZone: 'Europe/Lisbon' }, { origin: 'https://foreign.example' })).statusCode, 403);
  assert.equal((await owner(undefined, {}, { origin: 'https://foreign.example' })).statusCode, 403);
  assert.equal((await owner('share', { shared: true, timeZone: 'Europe/Lisbon' }, { authorization: auth })).statusCode, 403);
  await result(owner('share', { shared: true, timeZone: 'Europe/Lisbon' }));
  assert.equal((await owner('share', { shared: false, timeZone: 'Europe/Lisbon', passphrase: 'incorrect passphrase' })).statusCode, 403);
  const permissions = { action: 'client', id: registration.id, projects: [projectId] };
  await result(settings({ ...permissions, status: 'denied', canPropose: false }));
  assert.equal((await result(connect())).status, 'denied');
  assert.equal((await call('numenor_list_projects')).statusCode, 403);
  await result(settings({ ...permissions, status: 'approved', canPropose: false }));
  assert.equal((await call('numenor_propose', { projectId, requestId: 'blocked' })).statusCode, 403);
  const other = await result(connect({ key: 'b'.repeat(64), label: 'MAX Agentic' }));
  assert.notEqual(other.id, registration.id);
  assert.equal(other.status, 'pending');
  await result(settings({ ...permissions, status: 'approved', canPropose: true }));
  assert.deepEqual((await result(call('numenor_list_projects'))).projects.map((item) => item.id), [projectId]);
  assert.equal((await call('numenor_project', { projectId: 'hidden' })).statusCode, 404);
  assert.equal((await call('numenor_search_project', { projectId: 'hidden', query: 'hybrid' })).statusCode, 404);
  assert.equal((await call('numenor_project', { projectId }, { 'x-forwarded-for': '203.0.113.99' })).statusCode, 403);
  const matches = await result(call('numenor_search_project', { projectId, query: 'hybrid' }));
  assert.deepEqual(matches.files.map((item) => item.path), ['main.tex']);

  const request = { projectId, requestId: 'paper-note', changes: [{ fields: {
    title: 'Review hybrid retrieval note', dueDate: '2020-01-01', effortMinutes: 90, priority: 'high',
    source: 'Maziar paper PaperA, note NoteA, page 1'
  } }] };
  const [proposal, retried] = await Promise.all([result(call('numenor_propose', request)), result(call('numenor_propose', request))]);
  assert.equal(proposal.id, retried.id);
  assert.equal(proposal.changes[0].before, null);
  assert.equal((await result(owner())).tasks.length, 0);
  const decision = { proposalId: proposal.id, previewVersion: proposal.previewVersion };
  assert.equal((await call('numenor_approve', decision)).statusCode, 400);
  assert.equal((await owner('approve', decision, { authorization: auth })).statusCode, 403);
  await Promise.all([result(owner('approve', decision)), result(owner('approve', decision))]);
  const overview = await result(owner());
  assert.equal(overview.tasks.length, 1);
  assert.equal(overview.tasks[0].source, request.changes[0].fields.source);
  const project = await result(call('numenor_project', { projectId }));
  assert.deepEqual(project.progress.overdue.map((task) => task.id), [overview.tasks[0].id]);
  const applied = await result(call('numenor_proposal_status', { projectId, proposalId: proposal.id }));
  assert.equal(applied.decidedBy, 'Fixture Owner');
  assert.equal(applied.outcome.savedTasks[0].id, overview.tasks[0].id);
  const taskId = overview.tasks[0].id;
  const prepare = (requestId, fields) => result(call('numenor_propose', { projectId, requestId, changes: [{ taskId, fields }] }));
  const rejected = await prepare('reject', { status: 'done' });
  await result(owner('reject', { proposalId: rejected.id, previewVersion: 1 }));
  assert.equal((await result(owner())).tasks[0].status, 'todo');

  const stale = await prepare('stale', { priority: 'low' });
  const work = await result(call('numenor_propose', { projectId, requestId: 'weekly',
    changes: [{ taskId, fields: { status: 'in-progress' } }],
    plan: { startDate: '2026-11-30', days: 7, workingHours: [{ date: '2026-11-30', start: '09:00', end: '10:00' }] }
  }));
  assert.equal(work.plan.status, 'draft-only');
  assert.equal(work.plan.timeZone, 'Europe/Lisbon');
  assert.ok(work.plan.conflicts.some((issue) => issue.remainingMinutes === 30));
  const updated = await result(owner('revise', { proposalId: work.id, previewVersion: 1,
    changes: [{ taskId, fields: { status: 'in-progress' } }],
    plan: { startDate: '2026-11-30', days: 7, workingHours: [{ date: '2026-11-30', start: '09:00', end: '12:00' }] }
  }));
  assert.equal(updated.proposals.find((record) => record.id === work.id).plan.blocks[0].end, '10:30');
  assert.equal((await owner('approve', { proposalId: work.id, previewVersion: 1 })).statusCode, 409);
  await result(owner('approve', { proposalId: work.id, previewVersion: 2 }));
  assert.equal((await owner('approve', { proposalId: stale.id, previewVersion: 1 })).statusCode, 409);
  const workOutcome = await result(call('numenor_proposal_status', { projectId, proposalId: work.id }));
  assert.equal(workOutcome.outcome.savedWorkBlocks, false);
  assert.equal(workOutcome.outcome.savedTasks[0].dueDate, '2020-01-01');

  const rename = await result(call('numenor_propose', { projectId, requestId: 'rename', projectFields: { name: 'Renamed project', tags: ['reference'] } }));
  assert.equal((await result(call('numenor_project', { projectId }))).project.name, projectId);
  await result(owner('approve', { proposalId: rename.id, previewVersion: 1 }));
  assert.equal(JSON.parse(await readFile(path.join(process.env.NUMENOR_DATA_DIR, 'shared/project.json'), 'utf8')).name, 'Renamed project');
  await result(owner('approve', { proposalId: rename.id, previewVersion: 1 }));

  const revoked = await prepare('revoke', { status: 'done' });
  await result(owner('share', { shared: false, timeZone: 'Europe/Lisbon' }));
  assert.equal((await call('numenor_project', { projectId })).statusCode, 404);
  await result(owner('share', { shared: true, timeZone: 'Europe/Lisbon' }));
  assert.equal((await call('numenor_project', { projectId })).statusCode, 404);
  await result(settings({ ...permissions, status: 'approved', canPropose: true }));
  assert.equal((await owner('approve', { proposalId: revoked.id, previewVersion: 1 })).statusCode, 409);
  assert.equal((await result(owner())).tasks[0].status, 'in-progress');
  const stillPending = await prepare('off', { status: 'done' });
  await result(settings({ action: 'toggle', enabled: false }));
  assert.equal((await result(connect())).status, 'off');
  assert.equal((await call('numenor_list_projects')).statusCode, 403);
  assert.equal((await owner('approve', { proposalId: stillPending.id, previewVersion: 1 })).statusCode, 409);
  await result(settings({ action: 'toggle', enabled: true }));
  assert.equal((await result(connect())).status, 'approved');
  assert.equal((await owner('approve', { proposalId: stillPending.id, previewVersion: 1 })).statusCode, 409);
});
