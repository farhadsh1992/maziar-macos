// Proposed changes, approval, checkpoints and rollback.
//
// OO-shee never writes a project file on its own. Every change it wants — from the chat, an inline command, the agent
// or the Project Completion Review — becomes a *proposal*: the file's text before, the text after, a unified diff and
// an explanation. Only `applyProposals` / `applyIssueEdits` write, and the route that calls them is the author's
// approval (or the "Apply edits automatically" permission, which still goes through here).
//
// Applying first saves a *checkpoint*: every touched file as it was, kept per computer in
// STATE_DIR/ooshee/checkpoints/<project>/ (never inside the synced project). Undo restores a checkpoint — refusing a
// file that was changed again since, unless forced. Each write is also recorded in the project's own History.
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { OWNER_NAME, STATE_DIR } from '../../config/constants.js';
import { reloadDocFromDisk } from '../collab/docStore.js';
import { recordEdit } from '../historyService.js';
import { getProjectRoot } from '../projectService.js';
import { moveToTrash } from '../projectTrash.js';
import { lockFor, locksOf } from '../lockService.js';
import { listFilesRecursive, readJson } from '../../utils/fsUtils.js';
import { isProjectRelativePath, safeJoin } from '../../utils/pathUtils.js';
import { isTextFile } from '../../utils/texUtils.js';

const ROOT = path.join(STATE_DIR, 'ooshee');
const proposals = new Map(); // id → proposal (kept for 6 hours)
const KEEP_MS = 6 * 60 * 60 * 1000;
const author = { name: `${OWNER_NAME} (OO-shee)`, kind: 'owner' };

function sweep() {
  const now = Date.now();
  for (const [id, proposal] of proposals) if (now - proposal.created > KEEP_MS) proposals.delete(id);
}

async function readText(root, file) {
  try { return await fs.readFile(safeJoin(root, file), 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function checkPath(file) {
  if (!isProjectRelativePath(file)) throw new Error(`“${file}” is not a valid project path.`);
  if (!isTextFile(file) && !/\.(ltx|sty|cls|bbx|cbx|def)$/i.test(file)) throw new Error(`${file} is not a text file OO-shee may edit.`);
}

/** The position of `find` in `text` — the occurrence nearest `line` when it appears several times. */
export function locate(text, find, line) {
  if (!find) return -1;
  const hits = [];
  for (let at = text.indexOf(find); at >= 0 && hits.length < 200; at = text.indexOf(find, at + 1)) hits.push(at);
  if (!hits.length) return -1;
  if (hits.length === 1 || !line) return hits.length === 1 ? hits[0] : (line ? hits[0] : -2);
  const lineOf = (offset) => text.slice(0, offset).split('\n').length;
  return hits.sort((a, b) => Math.abs(lineOf(a) - line) - Math.abs(lineOf(b) - line))[0];
}

/**
 * Applies find/replace edits ({ find, replace, line?, all? }, or { append } / { prepend }) to a text; reports what
 * didn't fit. `all` (or `everywhere`, for a request about "all …") changes every occurrence of a repeated text.
 */
export function applyEditsToText(text, edits, { everywhere = false } = {}) {
  let next = text;
  const failed = [];
  // Apply from the end of the file backwards so earlier offsets stay valid.
  const placed = [];
  for (const edit of edits) {
    if (typeof edit.append === 'string') { placed.push({ at: Infinity, edit }); continue; }
    if (typeof edit.prepend === 'string') { placed.push({ at: -1, edit }); continue; }
    if (edit.find && (edit.all === true || (everywhere && !edit.line && edit.all !== false))) {
      const hits = [];
      for (let at = next.indexOf(edit.find); at >= 0; at = next.indexOf(edit.find, at + edit.find.length)) hits.push(at);
      if (hits.length) { for (const at of hits) placed.push({ at, edit }); continue; }
    }
    const at = locate(next, edit.find, edit.line);
    if (at === -2) failed.push({ edit, reason: `“${edit.find.trim().slice(0, 60)}” appears several times, and it is not clear which one to change.` });
    else if (at < 0) failed.push({ edit, reason: `“${String(edit.find).trim().slice(0, 60)}” was not found in the file.` });
    else placed.push({ at, edit });
  }
  placed.sort((a, b) => b.at - a.at);
  let lastStart = Infinity;
  for (const { at, edit } of placed) {
    if (at === Infinity) { next = `${next.replace(/\s*$/, '')}\n\n${edit.append.trim()}\n`; continue; }
    if (at === -1) { next = `${edit.prepend.trim()}\n${next}`; continue; }
    if (at + edit.find.length > lastStart) {
      // Two corrections of the same words (e.g. a terminology check and the AI pass): if the change already
      // made contains this one's new text where its old text was, it is covered rather than failed.
      let p = 0;
      while (p < edit.find.length && p < edit.replace.length && edit.find[p] === edit.replace[p]) p++;
      let q = 0;
      while (q < edit.find.length - p && q < edit.replace.length - p && edit.find[edit.find.length - 1 - q] === edit.replace[edit.replace.length - 1 - q]) q++;
      const newCore = edit.replace.slice(p, edit.replace.length - q);
      const window = next.slice(Math.max(0, at - 40), at + Math.max(edit.find.length, edit.replace.length) + 200);
      const covered = Boolean(newCore.trim()) && window.includes(newCore) && !window.includes(edit.find);
      failed.push({ edit, covered, reason: covered ? 'Already made by another approved correction.' : 'Overlaps another change.' });
      continue;
    }
    next = next.slice(0, at) + edit.replace + next.slice(at + edit.find.length);
    lastStart = at;
  }
  return { text: next, failed };
}

/** The project's own spelling of a path a model gave: "11-results.txt" → "sections/11-results.txt" when only one fits. */
async function existingPath(root, file) {
  const wanted = String(file).replace(/^\.?\//, '');
  if (!isProjectRelativePath(wanted) || await readText(root, wanted).catch(() => null) !== null) return wanted;
  const matches = (await listFilesRecursive(root)).filter((item) => item.type === 'file').map((item) => item.path.split(path.sep).join('/'))
    .filter((item) => item.toLowerCase() === wanted.toLowerCase() || item.toLowerCase().endsWith(`/${wanted.toLowerCase()}`));
  return matches.length === 1 ? matches[0] : wanted;
}

/**
 * A proposal to change (or create) one file. Give `after` (the whole new text) or `edits`. `live`: the open file and
 * its text in the editor ({ file, fileText }). Returns the proposal as
 * the client shows it: { id, path, diff, explanation, create, before?, after, stats, failed }.
 */
export async function propose(projectId, { path: file, after, edits, explanation = '', origin = 'chat', create = false, live, everywhere = false }) {
  sweep();
  const root = await getProjectRoot(projectId);
  if (!create) file = await existingPath(root, file);
  checkPath(file);
  const disk = await readText(root, file);
  if (create && disk !== null) throw new Error(`${file} already exists; propose an edit instead.`);
  if (!create && disk === null) throw new Error(`${file} does not exist; use create_file.`);
  const before = disk ?? '';
  let text = after;
  let failed = [];
  if (typeof text !== 'string') {
    if (!Array.isArray(edits) || !edits.length) throw new Error('A proposal needs the new text or edits.');
    // Unsaved editor text can't be the base: the change would be applied to a different text than the one on disk.
    const liveText = live?.file === file ? live.fileText : undefined;
    const crlf = before.includes('\r\n');
    const plain = crlf ? before.replace(/\r\n/g, '\n') : before; // the editor and the model know only \n
    if (typeof liveText === 'string' && liveText.replace(/\r\n/g, '\n') !== plain) throw new Error(`${file} has unsaved changes in the editor — save it first.`);
    ({ text, failed } = applyEditsToText(plain, edits, { everywhere }));
    if (text === plain && failed.length) throw new Error(failed[0].reason);
    if (crlf) text = text.replace(/\n/g, '\r\n');
  }
  if (text === before) throw new Error('The proposed text is the same as the file.');
  const diff = createTwoFilesPatch(file, file, before, text, 'current', 'proposed', { context: 3 });
  const added = (diff.match(/^\+(?!\+\+)/gm) || []).length;
  const removed = (diff.match(/^-(?!--)/gm) || []).length;
  const proposal = {
    id: randomUUID(), projectId, path: file, before, after: text, diff, explanation: String(explanation).slice(0, 4000),
    origin, create, created: Date.now(), status: 'pending', stats: { added, removed }, failed: failed.map((item) => item.reason)
  };
  proposals.set(proposal.id, proposal);
  return publicProposal(proposal);
}

export function publicProposal(proposal) {
  const { before, ...rest } = proposal;
  return { ...rest, beforeLength: before.length };
}

export function getProposal(id) {
  return proposals.get(id);
}

export function rejectProposals(ids) {
  for (const id of ids) {
    const proposal = proposals.get(id);
    if (proposal) proposal.status = 'rejected';
  }
}

/** Replaces a pending proposal's new text with the author's own edit of it (Edit before approving). */
export function editProposal(id, after) {
  const proposal = proposals.get(id);
  if (!proposal || proposal.status !== 'pending') throw new Error('This proposal is no longer pending.');
  proposal.after = String(after);
  proposal.diff = createTwoFilesPatch(proposal.path, proposal.path, proposal.before, proposal.after, 'current', 'proposed', { context: 3 });
  return publicProposal(proposal);
}

async function saveCheckpoint(projectId, label, files) {
  const checkpoint = { id: randomUUID(), projectId, label, created: new Date().toISOString(), files };
  const dir = path.join(ROOT, 'checkpoints', projectId);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${checkpoint.id}.json`), JSON.stringify(checkpoint));
  // Keep the 40 newest.
  const all = (await fs.readdir(dir)).filter((name) => name.endsWith('.json'));
  if (all.length > 40) {
    const stats = await Promise.all(all.map(async (name) => ({ name, time: (await fs.stat(path.join(dir, name))).mtimeMs })));
    for (const { name } of stats.sort((a, b) => a.time - b.time).slice(0, all.length - 40)) await fs.rm(path.join(dir, name), { force: true });
  }
  return checkpoint;
}

async function writeFile(projectId, root, file, before, after) {
  const abs = safeJoin(root, file);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, after, 'utf8');
  await recordEdit(root, file, before, after, author);
  await reloadDocFromDisk(`${projectId}:${file}`).catch(() => {});
}

/**
 * Writes approved proposals after saving a checkpoint. A proposal whose file changed since it was made is skipped
 * ("stale") rather than overwriting the newer text. Returns { checkpoint, applied: [...], stale: [...] }.
 */
export async function applyProposals(projectId, ids, label = 'OO-shee changes') {
  const root = await getProjectRoot(projectId);
  const chosen = ids.map((id) => proposals.get(id)).filter((proposal) => proposal && proposal.projectId === projectId && proposal.status === 'pending');
  if (!chosen.length) throw new Error('No pending proposals to apply.');
  const files = [];
  const ready = [];
  const stale = [];
  for (const proposal of chosen) {
    const current = await readText(root, proposal.path);
    const expected = proposal.create ? null : proposal.before;
    if (current !== expected) { proposal.status = 'stale'; stale.push({ id: proposal.id, path: proposal.path, reason: 'The file changed after this proposal was made.' }); continue; }
    if (files.some((file) => file.path === proposal.path)) { stale.push({ id: proposal.id, path: proposal.path, reason: 'Another approved proposal already changes this file; apply them one at a time.' }); continue; }
    files.push({ path: proposal.path, existed: current !== null, before: current ?? '', after: proposal.after });
    ready.push(proposal);
  }
  if (!ready.length) return { checkpoint: null, applied: [], stale };
  const checkpoint = await saveCheckpoint(projectId, label, files);
  for (const proposal of ready) {
    await writeFile(projectId, root, proposal.path, proposal.create ? null : proposal.before, proposal.after);
    proposal.status = 'applied';
    proposal.checkpoint = checkpoint.id;
  }
  return { checkpoint: { id: checkpoint.id, label, created: checkpoint.created }, applied: ready.map((proposal) => ({ id: proposal.id, path: proposal.path, diff: proposal.diff })), stale };
}

/**
 * The review's approved corrections: per file, edits { find, replace, line } applied to the current text in one
 * write, after one checkpoint for all files. Returns { checkpoint, files: [{ path, diff, applied, failed }] }.
 */
export async function applyIssueEdits(projectId, byFile, label) {
  const root = await getProjectRoot(projectId);
  const plans = [];
  for (const [file, edits] of Object.entries(byFile)) {
    checkPath(file);
    const before = await readText(root, file);
    if (before === null) { plans.push({ path: file, failed: edits.map((edit) => ({ id: edit.id, reason: 'The file no longer exists.' })), applied: [] }); continue; }
    const { text, failed } = applyEditsToText(before, edits);
    const failedIds = new Set(failed.map((item) => item.edit.id));
    plans.push({
      path: file, before, after: text, applied: edits.filter((edit) => !failedIds.has(edit.id)).map((edit) => edit.id),
      failed: failed.map((item) => ({ id: item.edit.id, reason: item.reason, covered: Boolean(item.covered) }))
    });
  }
  const changed = plans.filter((plan) => typeof plan.after === 'string' && plan.after !== plan.before);
  const checkpoint = changed.length ? await saveCheckpoint(projectId, label, changed.map((plan) => ({ path: plan.path, existed: true, before: plan.before, after: plan.after }))) : null;
  for (const plan of changed) await writeFile(projectId, root, plan.path, plan.before, plan.after);
  return {
    checkpoint: checkpoint && { id: checkpoint.id, label, created: checkpoint.created },
    files: plans.map((plan) => ({
      path: plan.path, applied: plan.applied, failed: plan.failed,
      diff: typeof plan.after === 'string' && plan.after !== plan.before ? createTwoFilesPatch(plan.path, plan.path, plan.before, plan.after, 'before', 'after', { context: 2 }) : ''
    }))
  };
}

export async function listCheckpoints(projectId) {
  const dir = path.join(ROOT, 'checkpoints', projectId);
  const names = (await fs.readdir(dir).catch(() => [])).filter((name) => name.endsWith('.json'));
  const list = [];
  for (const name of names) {
    const checkpoint = await fs.readFile(path.join(dir, name), 'utf8').then(JSON.parse).catch(() => null);
    if (checkpoint) list.push({ id: checkpoint.id, label: checkpoint.label, created: checkpoint.created, files: checkpoint.files.map((file) => file.path), restored: checkpoint.restored || '' });
  }
  return list.sort((a, b) => b.created.localeCompare(a.created));
}

/**
 * Undo: puts every file of a checkpoint back (`only` = some of its files). A file changed again since is skipped
 * unless `force`. Returns { restored: [paths], conflicts: [paths] }.
 */
export async function restoreCheckpoint(projectId, checkpointId, { only, force = false } = {}) {
  if (!/^[0-9a-f-]{36}$/.test(checkpointId)) throw new Error('Unknown checkpoint.');
  const file = path.join(ROOT, 'checkpoints', projectId, `${checkpointId}.json`);
  const checkpoint = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  if (!checkpoint) throw new Error('This checkpoint no longer exists.');
  const root = await getProjectRoot(projectId);
  const restored = [];
  const conflicts = [];
  for (const entry of checkpoint.files) {
    if (only && !only.includes(entry.path)) continue;
    const current = await readText(root, entry.path);
    if (current !== entry.after && !force) { conflicts.push(entry.path); continue; }
    if (!entry.existed) {
      // Undoing a file OO-shee made removes it (to Recently deleted) — unless it was locked since.
      if (current !== null) {
        const locks = locksOf(await readJson(path.join(root, 'project.json')).catch(() => null));
        if (lockFor(locks, entry.path)) { conflicts.push(entry.path); continue; }
        await moveToTrash(root, entry.path, author);
      }
      restored.push(entry.path);
      continue;
    }
    await writeFile(projectId, root, entry.path, current, entry.before);
    restored.push(entry.path);
  }
  checkpoint.restored = new Date().toISOString();
  await fs.writeFile(file, JSON.stringify(checkpoint));
  return { restored, conflicts };
}
