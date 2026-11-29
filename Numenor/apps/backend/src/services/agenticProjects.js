import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { STATE_DIR, OWNER_NAME } from '../config/constants.js';
import { getProjectRoot } from './projectService.js';
import { updateProjectMetadata } from './projectMetadata.js';
import { projectChanged } from './projectEvents.js';
import { listFilesRecursive, readJson } from '../utils/fsUtils.js';

const filename = path.join(STATE_DIR, 'max-agentic-projects.json');
const statuses = ['todo', 'in-progress', 'blocked', 'done'];
const priorities = ['low', 'normal', 'high'];
const taskKeys = ['title', 'description', 'status', 'priority', 'dueDate', 'effortMinutes', 'dependsOn', 'source'];
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
let queue = Promise.resolve();

function fail(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

function transaction(work) {
  const job = queue.then(async () => {
    let state;
    try { state = await readJson(filename); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      state = { grants: [], projects: [], proposals: [] };
    }
    const result = await work(state);
    if (result.save) {
      await fs.mkdir(STATE_DIR, { recursive: true });
      const temp = filename + '.' + randomUUID();
      try {
        await fs.writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
        await fs.rename(temp, filename);
      } finally {
        await fs.rm(temp, { force: true });
      }
    }
    return result.value;
  });
  queue = job.catch(() => {});
  return job;
}

async function project(id) {
  if (typeof id !== 'string' || !id || id.length > 255) fail('Invalid project ID.');
  const root = await getProjectRoot(id).catch(() => fail('Project is unavailable.', 404));
  const meta = await readJson(path.join(root, 'project.json'));
  if (meta.trashed) fail('Project is unavailable.', 404);
  return { root, meta, public: { id, name: meta.name, tags: meta.tags ?? [], openPath: `/editor/${encodeURIComponent(id)}` } };
}

function grantFor(state, id) {
  const grant = state.grants.find((entry) => entry.projectId === id);
  if (!grant) fail('Project is unavailable or has not been shared with MAX Agentic.', 404);
  return grant;
}

function tasksFor(state, id) {
  return state.projects.find((record) => record.id === id)?.tasks ?? [];
}

function validDate(value) {
  const date = new Date(value);
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function cleanText(value, max) {
  if (typeof value !== 'string' || value.length > max) fail(`Expected text of at most ${max} characters.`);
  return value.trim();
}

function taskWithChanges(before, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => !taskKeys.includes(key))) fail('Unknown or invalid task field.');
  const task = {
    id: before?.id ?? randomUUID(), title: '', description: '', status: 'todo', priority: 'normal',
    dueDate: null, effortMinutes: null, dependsOn: [], source: '', ...before, ...input
  };
  task.title = cleanText(task.title, 200);
  task.description = cleanText(task.description, 4000);
  task.source = cleanText(task.source, 1000);
  if (!task.title || !statuses.includes(task.status) || !priorities.includes(task.priority) ||
      (task.dueDate !== null && !validDate(task.dueDate)) ||
      (task.effortMinutes !== null && (!Number.isInteger(task.effortMinutes) || task.effortMinutes < 1 || task.effortMinutes > 10080)) ||
      !Array.isArray(task.dependsOn) || task.dependsOn.length > 50 ||
      task.dependsOn.some((id) => typeof id !== 'string' || !idPattern.test(id))) fail('Invalid task fields.');
  task.dependsOn = [...new Set(task.dependsOn)];
  return task;
}

function applyPreview(tasks, changes) {
  const result = new Map(tasks.map((task) => [task.id, task]));
  for (const { before, after } of changes) {
    if (JSON.stringify(result.get(after.id) ?? null) !== JSON.stringify(before)) fail('The target task changed. Prepare a fresh proposal.', 409);
    result.set(after.id, after);
  }
  const visited = new Set();
  const visiting = new Set();
  function check(id) {
    if (visiting.has(id)) fail('Task dependencies contain a cycle.');
    if (visited.has(id)) return;
    const task = result.get(id);
    if (!task) fail('Dependencies must refer to tasks in this project.');
    visiting.add(id);
    task.dependsOn.forEach(check);
    visiting.delete(id);
    visited.add(id);
  }
  result.forEach((task) => check(task.id));
  return [...result.values()];
}

function previewChanges(tasks, input = [], previous = []) {
  if (!Array.isArray(input) || input.length > 30) fail('Provide at most 30 task changes.');
  const edited = new Set();
  const changes = input.map((change) => {
    if (!change || typeof change !== 'object' || Array.isArray(change)) fail('Invalid task change.');
    const { taskId, fields } = change;
    const before = taskId ? tasks.find((task) => task.id === taskId) ?? null : null;
    if (taskId && !before && !previous.some((change) => !change.before && change.after.id === taskId)) fail('Task is unavailable.', 404);
    const after = taskWithChanges(before, fields);
    if (taskId && !before) after.id = taskId;
    if (edited.has(after.id)) fail('A task can appear only once in a proposal.');
    edited.add(after.id);
    return { before, after };
  });
  applyPreview(tasks, changes);
  return changes;
}

function projectPreview(meta, fields) {
  if (fields == null) return null;
  if (typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length ||
      Object.keys(fields).some((key) => !['name', 'tags'].includes(key))) fail('Choose a project name or tags.');
  const before = { name: meta.name, tags: meta.tags ?? [] };
  const after = { ...before };
  if (Object.hasOwn(fields, 'name')) {
    after.name = cleanText(fields.name, 200);
    if (!after.name) fail('Project name cannot be empty.');
  }
  if (Object.hasOwn(fields, 'tags')) {
    if (!Array.isArray(fields.tags) || fields.tags.length > 30) fail('Provide up to 30 tags.');
    after.tags = [...new Set(fields.tags.map((tag) => cleanText(tag, 80)).filter(Boolean))];
  }
  if (JSON.stringify(before) === JSON.stringify(after)) fail('The project fields are unchanged.');
  return { before, after };
}

function staleProject(proposal, meta) {
  return Boolean(proposal.projectChange &&
    JSON.stringify(proposal.projectChange.before) !== JSON.stringify({ name: meta.name, tags: meta.tags ?? [] }));
}

function committedProposal(proposal, meta, openPath) {
  if (!proposal.projectChange || !Array.isArray(meta.maxAgenticProjectReviews)) return proposal;
  const receipt = meta.maxAgenticProjectReviews.find((record) => record.id === proposal.id);
  if (!receipt) return proposal;
  return { ...proposal, status: 'approved', decidedAt: receipt.decidedAt, decidedBy: receipt.decidedBy,
    outcome: { savedProject: { id: proposal.project.id, ...proposal.projectChange.after }, savedTasks: [], savedWorkBlocks: false, openPath } };
}

function today(timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts();
  const take = (type) => parts.find((part) => part.type === type).value;
  return `${take('year')}-${take('month')}-${take('day')}`;
}

function summary(tasks, date) {
  const done = new Set(tasks.filter((task) => task.status === 'done').map((task) => task.id));
  const active = tasks.filter((task) => !done.has(task.id));
  return {
    asOf: date, total: tasks.length, completed: done.size,
    overdue: active.filter((task) => task.dueDate && task.dueDate < date),
    blockers: active.filter((task) => task.status === 'blocked' || task.dependsOn.some((id) => !done.has(id)))
  };
}

function makePlan(tasks, input, timeZone) {
  const { startDate, days, workingHours } = input ?? {};
  if (!validDate(startDate) || ![1, 7].includes(days) || !Array.isArray(workingHours) || !workingHours.length || workingHours.length > 50) {
    fail('Give a startDate, days (1 or 7), and available workingHours.');
  }
  const end = new Date(Date.parse(startDate) + days * 86400000).toISOString().slice(0, 10);
  const minute = (value) => {
    if (value === '24:00') return 1440;
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) fail('Use local times in HH:MM format.');
    const [h, m] = value.split(':').map(Number);
    return h * 60 + m;
  };
  const time = (value) => [Math.floor(value / 60), value % 60].map((n) => String(n).padStart(2, '0')).join(':');
  const slots = workingHours.map((slot) => {
    if (!slot || typeof slot !== 'object') fail('Invalid working-hours interval.');
    const { date, start, end: finish } = slot;
    if (!validDate(date) || date < startDate || date >= end || minute(start) >= minute(finish)) fail('Working hours must be inside the requested planning period.');
    return { date, start: minute(start), end: minute(finish) };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  if (slots.some((slot, i) => slots[i - 1]?.date === slot.date && slots[i - 1].end > slot.start)) fail('Working hours contain overlapping intervals.');
  const completed = new Set(tasks.filter((task) => task.status === 'done').map((task) => task.id));
  const pending = tasks.filter((task) => task.status !== 'done').map((task) => ({ task, remaining: task.effortMinutes ?? 60 }))
    .sort((a, b) => (a.task.dueDate ?? '~').localeCompare(b.task.dueDate ?? '~') ||
      priorities.indexOf(b.task.priority) - priorities.indexOf(a.task.priority));
  const blocks = [];
  const conflicts = [];
  for (const slot of slots) {
    while (slot.start < slot.end) {
      const entry = pending.find(({ task, remaining }) => remaining && task.status !== 'blocked' && task.dependsOn.every((id) => completed.has(id)));
      if (!entry) break;
      const { task } = entry;
      const finish = slot.start + Math.min(entry.remaining, slot.end - slot.start);
      blocks.push({ taskId: task.id, title: task.title, date: slot.date, start: time(slot.start), end: time(finish), dueDate: task.dueDate });
      if (task.dueDate && slot.date > task.dueDate && !conflicts.some((item) => item.taskId === task.id)) {
        conflicts.push({ taskId: task.id, reason: 'Some planned work falls after the due date.' });
      }
      entry.remaining -= finish - slot.start;
      slot.start = finish;
      if (!entry.remaining) completed.add(task.id);
    }
  }
  for (const { task, remaining } of pending) {
    if (remaining) conflicts.push({ taskId: task.id, remainingMinutes: remaining,
      reason: task.status === 'blocked' || task.dependsOn.some((id) => !completed.has(id)) ? 'Blocked or waiting on a dependency.' : 'Insufficient available work time.' });
  }
  return { status: 'draft-only', timeZone, startDate, days, workingHours, blocks, conflicts, assumptions: [
    'Only supplied working hours are available. Calendar events are not consulted.',
    'Tasks with no effort estimate use 60 minutes. Work can be split across available intervals.',
    'Times are local wall-clock times. Task due dates are separate. Work blocks are not saved to a calendar.'
  ] };
}

function revision(tasks) { return createHash('sha256').update(JSON.stringify(tasks)).digest('hex'); }

function proposalFor(state, id) {
  const proposal = state.proposals.find((item) => item.id === id);
  if (!proposal) fail('Proposal is unavailable.', 404);
  return proposal;
}

function checkFresh(proposal, tasks, grant) {
  if (proposal.status !== 'pending' || proposal.grantVersion !== grant?.version || proposal.revision !== revision(tasks)) {
    fail('This proposal is stale. Prepare a fresh proposal.', 409);
  }
}

let failures = 0;
let retryAt = 0;
function ownerCheck(state, passphrase) {
  if (Date.now() < retryAt) fail('Too many attempts. Try again shortly.', 429);
  if (typeof passphrase !== 'string' || passphrase.length > 200 || passphrase.length < 12) fail('Use an owner passphrase of 12–200 characters.', 403);
  if (!state.owner) {
    const salt = randomBytes(24).toString('hex');
    state.owner = { salt, digest: scryptSync(passphrase, salt, 32).toString('hex') };
  } else if (!timingSafeEqual(Buffer.from(state.owner.digest, 'hex'), scryptSync(passphrase, state.owner.salt, 32))) {
    failures++;
    if (failures >= 5) { retryAt = Date.now() + 30000; failures = 0; }
    fail('Incorrect owner passphrase.', 403);
  }
  failures = 0;
}

async function searchProject({ root }, query) {
  const needle = cleanText(query, 200).toLowerCase();
  if (!needle) return [];
  const result = [];
  const realRoot = await fs.realpath(root);
  const items = await listFilesRecursive(root);
  const files = items.filter((item) => item.type === 'file' &&
    !item.path.split('/').some((part) => part.startsWith('.')) && /\.(tex|txt|ltx|bib|md)$/i.test(item.path));
  for (const file of files.slice(0, 200)) {
    const absolute = await fs.realpath(path.join(root, file.path)).catch(() => '');
    if (!absolute.startsWith(realRoot + path.sep)) continue;
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat?.isFile() || stat.size > 512 * 1024) continue;
    const text = await fs.readFile(absolute, 'utf8').catch(() => '');
    for (const [index, line] of text.split('\n').entries()) {
      const match = line.toLowerCase().indexOf(needle);
      if (match >= 0) result.push({ path: file.path, line: index + 1, excerpt: line.slice(Math.max(0, match - 120), match + 240) });
      if (result.length >= 30) return result;
    }
  }
  return result;
}

function clientsFor(state) { return state.clients ??= []; }

function findClient(state, key) {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) fail('Invalid MCP client key.', 403);
  const id = createHash('sha256').update(key).digest('hex');
  return { id, client: clientsFor(state).find((item) => item.id === id) };
}

function allowedClient(state, identity) {
  if (state.mcpEnabled === false) fail('MCP is off in Numenor Settings.', 403);
  const { client } = findClient(state, identity.key);
  if (client?.status !== 'approved') fail(client?.status === 'denied'
    ? 'This client was denied in Numenor Settings.'
    : 'Open Numenor Settings → MCP to approve this client.', 403);
  return client;
}

export function connectAgentClient(identity) {
  return transaction(async (state) => {
    if (state.mcpEnabled === false) return { value: { status: 'off' } };
    const { id, client } = findClient(state, identity.key);
    if (client) return { value: { id, status: client.status } };
    if (clientsFor(state).filter((item) => item.status === 'pending').length >= 25) fail('Review pending MCP clients first.', 429);
    const label = cleanText(identity.label, 120);
    if (!label) fail('A client name is required.');
    clientsFor(state).push({ id, label, status: 'pending', projects: [], canPropose: false, requestedAt: new Date().toISOString(), version: randomUUID() });
    return { save: true, value: { id, status: 'pending' } };
  });
}

export function agentClientSettings(input) {
  return transaction(async (state) => {
    const overview = () => ({ enabled: state.mcpEnabled !== false, hasPassphrase: Boolean(state.owner),
      clients: clientsFor(state), grants: state.grants });
    if (!input) return { value: overview() };
    ownerCheck(state, input.passphrase);
    if (input.action === 'toggle') {
      if (typeof input.enabled !== 'boolean') fail('Choose whether MCP is enabled.');
      state.mcpEnabled = input.enabled;
      if (!input.enabled) clientsFor(state).forEach((client) => { client.version = randomUUID(); });
    } else if (input.action === 'project') {
      await project(input.projectId);
      if (typeof input.shared !== 'boolean') fail('Choose whether the project is shared.');
      const grant = state.grants.find((item) => item.projectId === input.projectId);
      if (input.shared && !grant) state.grants.push({ projectId: input.projectId, version: randomUUID(), timeZone: 'Europe/Lisbon' });
      if (!input.shared) unshareProject(state, input.projectId);
    } else if (input.action === 'client') {
      const client = clientsFor(state).find((item) => item.id === input.id);
      if (!client || !['approved', 'denied'].includes(input.status) ||
        !Array.isArray(input.projects) || typeof input.canPropose !== 'boolean') fail('Invalid MCP client decision.');
      if (input.projects.some((id) => !state.grants.some((grant) => grant.projectId === id))) fail('Share these projects with MCP first.');
      const projects = [...new Set(input.projects)];
      if (client.status !== input.status || client.canPropose !== input.canPropose ||
          client.projects.length !== projects.length || projects.some((id) => !client.projects.includes(id))) {
        Object.assign(client, { status: input.status, projects, canPropose: input.canPropose, version: randomUUID() });
      }
    } else fail('Invalid MCP settings action.');
    return { save: true, value: overview() };
  });
}

function unshareProject(state, id) {
  state.grants = state.grants.filter((item) => item.projectId !== id);
  for (const client of clientsFor(state)) client.projects = client.projects.filter((projectId) => projectId !== id);
}

function currentProposalClient(state, proposal) {
  if (proposal.local) return true;
  if (state.mcpEnabled === false) return false;
  const client = clientsFor(state).find((item) => item.id === proposal.clientId);
  return client?.status === 'approved' && client.canPropose && client.version === proposal.clientVersion &&
    client.projects.includes(proposal.project.id);
}

export async function agentProjectTool(name, args, identity) {
  if (name === 'numenor_list_projects') {
    const grants = await transaction(async (state) => {
      const client = allowedClient(state, identity);
      return { value: state.grants.filter((grant) => client.projects.includes(grant.projectId)) };
    });
    const projects = await Promise.all(grants.map(({ projectId }) => project(projectId).then((entry) => entry.public).catch(() => null)));
    return transaction(async (state) => {
      const client = allowedClient(state, identity);
      const versions = new Map(state.grants.filter((grant) => client.projects.includes(grant.projectId)).map((grant) => [grant.projectId, grant.version]));
      return { value: { projects: projects.filter((entry, index) => entry && versions.get(entry.id) === grants[index].version) } };
    });
  }
  const { projectId } = args;
  const initialGrant = await transaction(async (state) => {
    const client = allowedClient(state, identity);
    if (!client.projects.includes(projectId)) fail('Project is unavailable for this client.', 404);
    return { value: grantFor(state, projectId) };
  });
  const entry = await project(projectId);
  const matches = name === 'numenor_search_project' ? await searchProject(entry, args.query) : null;
  return transaction(async (state) => {
    const client = allowedClient(state, identity);
    if (!client.projects.includes(projectId)) fail('Project is unavailable for this client.', 404);
    const grant = grantFor(state, projectId);
    if (grant.version !== initialGrant.version) fail('Project access changed. Try again.', 409);
    const tasks = tasksFor(state, projectId);
    const date = today(grant.timeZone);
    switch (name) {
      case 'numenor_project':
        return { value: { project: entry.public, timeZone: grant.timeZone, tasks, progress: summary(tasks, date),
          fileWritingStatuses: entry.meta.writingStatuses ?? {}, capabilities: { milestones: false, savedWorkBlocks: false } } };
      case 'numenor_search_project': {
        const query = args.query.trim().toLowerCase();
        return { value: { project: entry.public, files: matches, tasks: query ? tasks.filter((task) =>
          [task.title, task.description, task.source].some((text) => text.toLowerCase().includes(query))) : [] } };
      }
      case 'numenor_proposal_status': {
        const proposal = committedProposal(proposalFor(state, args.proposalId), entry.meta, entry.public.openPath);
        if (proposal.project.id !== projectId || proposal.grantVersion !== grant.version || proposal.clientId !== client.id) fail('Proposal is unavailable.', 404);
        return { value: { ...proposal, stale: proposal.status === 'pending' && (proposal.revision !== revision(tasks) || staleProject(proposal, entry.meta) || !currentProposalClient(state, proposal)) } };
      }
      case 'numenor_propose': {
        if (!client.canPropose) fail('This client may read projects but cannot prepare changes.', 403);
        const requestId = args.requestId;
        if (typeof requestId !== 'string' || !idPattern.test(requestId)) fail('A unique requestId is required.');
        const fingerprint = createHash('sha256').update(JSON.stringify([args.changes ?? [], args.plan ?? null, args.projectFields ?? null])).digest('hex');
        const existing = state.proposals.find((item) => item.requestId === requestId && item.project.id === projectId && item.clientId === client.id);
        if (existing) {
          if (existing.grantVersion !== grant.version || existing.clientVersion !== client.version) fail('Permissions changed. Use a new requestId for a fresh proposal.', 409);
          if (existing.fingerprint !== fingerprint) fail('This requestId is already in use. Use a new one for different changes.', 409);
          return { value: committedProposal(existing, entry.meta, entry.public.openPath) };
        }
        const changes = previewChanges(tasks, args.changes);
        const plan = args.plan ? makePlan(applyPreview(tasks, changes), args.plan, grant.timeZone) : null;
        const projectChange = projectPreview(entry.meta, args.projectFields);
        if (!changes.length && !plan && !projectChange) fail('Provide project fields, task changes, or working hours for a plan.');
        if (projectChange && (changes.length || plan)) fail('Prepare a separate proposal for project fields.');
        const pending = state.proposals.filter((item) => item.project.id === projectId && item.status === 'pending' && item.grantVersion === grant.version);
        if (pending.length >= 50) fail('Review existing proposals before creating more.', 429);
        const proposal = { id: randomUUID(), requestId, fingerprint, project: entry.public, changes, plan, projectChange, clientId: client.id, clientName: client.label, clientVersion: client.version, grantVersion: grant.version,
          revision: revision(tasks), previewVersion: 1, status: 'pending', createdAt: new Date().toISOString() };
        state.proposals.push(proposal);
        return { save: true, value: proposal };
      }
      default:
        fail('Unknown tool.', 404);
    }
  });
}

export async function agentProjectOwner(id, action, input = {}) {
  return transaction(async (state) => {
    const entry = await project(id);
    const tasks = tasksFor(state, id);
    const grant = state.grants.find((item) => item.projectId === id);
    const overview = () => ({ project: entry.public, tasks: tasksFor(state, id), shared: state.grants.some((item) => item.projectId === id),
      timeZone: state.grants.find((item) => item.projectId === id)?.timeZone ?? 'Europe/Lisbon', hasPassphrase: Boolean(state.owner),
      proposals: state.proposals.filter((item) => item.project.id === id).map((item) => committedProposal(item, entry.meta, entry.public.openPath)).map((item) => ({
        ...item, stale: item.status === 'pending' && (item.grantVersion !== (item.local ? null : state.grants.find((g) => g.projectId === id)?.version) || item.revision !== revision(tasksFor(state, id)) || staleProject(item, entry.meta) || !currentProposalClient(state, item))
      })).reverse() });
    if (!action) return { value: overview() };
    ownerCheck(state, input.passphrase);
    if (action === 'share') {
      if (typeof input.shared !== 'boolean' || typeof input.timeZone !== 'string' || input.timeZone.length > 80) fail('Invalid sharing settings.');
      try { today(input.timeZone); } catch { fail('Enter a valid IANA time zone.'); }
      if (!input.shared) unshareProject(state, id);
      else {
        state.grants = state.grants.filter((item) => item.projectId !== id);
        state.grants.push({ projectId: id,
        version: grant?.timeZone === input.timeZone ? grant.version : randomUUID(), timeZone: input.timeZone });
      }
    } else if (action === 'draft') {
      const changes = previewChanges(tasks, input.changes);
      if (!changes.length) fail('Provide a task change.');
      state.proposals.push({ id: randomUUID(), project: entry.public, changes, plan: null, local: true, grantVersion: null,
        revision: revision(tasks), previewVersion: 1, status: 'pending', createdAt: new Date().toISOString() });
    } else {
      const proposal = proposalFor(state, input.proposalId);
      if (proposal.project.id !== id) fail('Proposal is unavailable.', 404);
      if (proposal.previewVersion !== input.previewVersion) fail('Review the current version of this proposal.', 409);
      if (committedProposal(proposal, entry.meta, entry.public.openPath).status !== 'pending') return { value: overview() };
      if (action === 'reject') {
        proposal.status = 'rejected';
        proposal.decidedAt = new Date().toISOString();
        proposal.decidedBy = OWNER_NAME;
      } else {
        if (!currentProposalClient(state, proposal)) fail('The client permission changed. Prepare a fresh proposal.', 409);
        checkFresh(proposal, tasks, proposal.local ? { version: null } : grant);
        if (staleProject(proposal, entry.meta)) fail('The project fields changed. Prepare a fresh proposal.', 409);
        if (action === 'revise') {
          const changes = previewChanges(tasks, input.changes, proposal.changes);
          const projectChange = projectPreview(entry.meta, input.projectFields);
          if (!changes.length && !input.plan && !projectChange) fail('Provide project fields, task changes, or a plan.');
          if (projectChange && (changes.length || input.plan)) fail('Prepare a separate proposal for project fields.');
          if (Boolean(projectChange) !== Boolean(proposal.projectChange)) fail('Keep the type of proposal when editing.');
          proposal.projectChange = projectChange;
          proposal.changes = changes;
          proposal.plan = input.plan ? makePlan(applyPreview(tasks, changes), input.plan, grant?.timeZone ?? 'Europe/Lisbon') : null;
          proposal.previewVersion++;
        } else if (action === 'approve') {
          const updated = applyPreview(tasks, proposal.changes);
          if (proposal.changes.length) {
            state.projects = state.projects.filter((record) => record.id !== id);
            state.projects.push({ id, tasks: updated });
          }
          const decidedAt = new Date().toISOString();
          if (proposal.projectChange) {
            const receipt = { id: proposal.id, decidedAt, decidedBy: OWNER_NAME };
            entry.meta = await updateProjectMetadata(entry.root, (meta) => {
              if (meta.trashed || staleProject(proposal, meta)) fail('The project changed. Prepare a fresh proposal.', 409);
              return { ...meta, ...proposal.projectChange.after, updatedAt: decidedAt,
                maxAgenticProjectReviews: [...(meta.maxAgenticProjectReviews ?? []), receipt] };
            });
            Object.assign(entry.public, proposal.projectChange.after);
            Object.assign(proposal, committedProposal(proposal, entry.meta, entry.public.openPath));
            projectChanged(entry.root);
          } else {
            proposal.status = 'approved';
            proposal.decidedAt = decidedAt;
            proposal.decidedBy = OWNER_NAME;
            proposal.outcome = { savedTasks: proposal.changes.map(({ after }) => after), savedWorkBlocks: false, openPath: entry.public.openPath };
          }
        } else fail('Unknown action.', 404);
      }
    }
    return { save: true, value: overview() };
  });
}
