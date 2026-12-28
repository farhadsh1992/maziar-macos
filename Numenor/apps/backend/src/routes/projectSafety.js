// Recently deleted (services/projectTrash.js) and locks (services/lockService.js). People invited with edit rights can
// list and bring back; locking, the password, emptying the Trash and "Delete now" belong to the owner, on this computer.
import { OWNER_NAME } from '../config/constants.js';
import { authorOf, recordEvent } from '../services/historyService.js';
import {
  MIN_LENGTH, checkLockPassword, hasLockPassword, lockFor, lockRefusal, locksOf, setLockPassword, withLocks
} from '../services/lockService.js';
import { updateProjectMetadata } from '../services/projectMetadata.js';
import { getProjectRoot } from '../services/projectService.js';
import { deleteForever, emptyTrash, getTrashEntry, isReservedPath, listTrash, restoreFromTrash } from '../services/projectTrash.js';
import { isLocalRequest } from '../utils/authUtils.js';
import { readJson } from '../utils/fsUtils.js';
import { projectKey } from '../utils/pathUtils.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const ownerOnly = { ok: false, error: 'Only on the computer that runs Numenor.' };

export function registerProjectSafetyRoutes(fastify) {
  fastify.get('/api/lock-password', async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send(ownerOnly);
    return { ok: true, set: await hasLockPassword() };
  });

  /** { password, current? } — `current` is needed once a password is set. */
  fastify.put('/api/lock-password', async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send(ownerOnly);
    const { password, current } = req.body || {};
    if (typeof password !== 'string' || password.length < MIN_LENGTH || password.length > 100) {
      return reply.code(400).send({ ok: false, error: `Use at least ${MIN_LENGTH} characters.` });
    }
    if (await hasLockPassword() && !await checkLockPassword(current)) {
      return reply.code(423).send({ ok: false, code: 'wrong-password', error: 'The current password is wrong.' });
    }
    await setLockPassword(password);
    return { ok: true, set: true };
  });

  /** { path, locked }: locking needs a password to be set, unlocking needs the password itself. */
  fastify.post('/api/projects/:id/lock', async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send(ownerOnly);
    const root = await getProjectRoot(req.params.id);
    const key = projectKey(root, req.body?.path);
    if (isReservedPath(key)) return reply.code(400).send({ ok: false, error: 'This can’t be locked.' });
    const locked = req.body?.locked !== false;
    if (locked) {
      if (!await hasLockPassword()) return reply.code(423).send({ ok: false, code: 'no-password', error: 'Set the lock password first (Settings → General).' });
      if (!await fs.stat(path.join(root, key)).catch(() => null)) return reply.code(404).send({ ok: false, error: 'File not found' });
    } else {
      const refusal = await lockRefusal(req, key);
      if (refusal) return reply.code(refusal.status).send(refusal.body);
    }
    const next = await updateProjectMetadata(root, (meta) => {
      const others = locksOf(meta).filter((lock) => lock !== key);
      return withLocks(meta, locked ? [...others, key] : others);
    });
    return { ok: true, locks: locksOf(next) };
  });

  fastify.get('/api/projects/:id/deleted', async (req) => {
    const root = await getProjectRoot(req.params.id);
    const items = (await listTrash(root)).map(({ meta, ...item }) => ({ ...item, locked: Boolean(meta?.locks?.length) }));
    return { ok: true, items };
  });

  fastify.post('/api/projects/:id/deleted/:item/restore', async (req, reply) => {
    const root = await getProjectRoot(req.params.id);
    try {
      const result = await restoreFromTrash(root, req.params.item);
      await recordEvent(root, 'restore', result.path, authorOf(req, OWNER_NAME));
      return { ok: true, ...result };
    } catch (error) {
      return reply.code(409).send({ ok: false, error: error.message });
    }
  });

  /** { items?: [id] }: empties the whole Trash, or only these. They can still be brought back for one day. */
  fastify.post('/api/projects/:id/deleted/empty', async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send(ownerOnly);
    const root = await getProjectRoot(req.params.id);
    const wanted = Array.isArray(req.body?.items) ? new Set(req.body.items) : null;
    const entries = (await listTrash(root)).filter((entry) => !entry.expiresAt && (!wanted || wanted.has(entry.id)));
    const lock = entries.flatMap((entry) => entry.meta?.locks ?? [])[0];
    const refusal = lock && await lockRefusal(req, lock);
    if (refusal) return reply.code(refusal.status).send(refusal.body);
    await emptyTrash(root, entries.map((entry) => entry.id));
    return { ok: true, emptied: entries.length };
  });

  fastify.delete('/api/projects/:id/deleted/:item', async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send(ownerOnly);
    const root = await getProjectRoot(req.params.id);
    const entry = await getTrashEntry(root, req.params.item);
    if (!entry) return reply.code(404).send({ ok: false, error: 'This item is no longer in the Trash.' });
    // Locked when it was deleted, or inside a folder that is locked now.
    const current = locksOf(await readJson(path.join(root, 'project.json')));
    const lock = lockFor([...(entry.meta?.locks ?? []), ...current], entry.path);
    const refusal = lock && await lockRefusal(req, lock);
    if (refusal) return reply.code(refusal.status).send(refusal.body);
    await deleteForever(root, entry.id);
    return { ok: true };
  });
}
