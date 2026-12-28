// Trash ("Recently deleted"): deleting a file or folder of a project moves it here instead of removing it, so it can be
// brought back complete — images, tags, writing statuses, comments and locks included.
//   <project>/.numenor-trash/<id>/item        the file or folder itself
//   <project>/.numenor-trash/<id>/info.json   { id, path, type, time, author, files, bytes, meta, replaced?, emptiedAt? }
// It lives in the project (a rename on the same disk, however big the folder) and travels with it. Things stay
// until the Trash is emptied; an emptied item can still be brought back for one day (GRACE_MS), then it is removed
// the next time the Trash is listed. "Delete now" (deleteForever) skips that day.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJson, writeJson, ensureDir } from '../utils/fsUtils.js';
import { safeJoin } from '../utils/pathUtils.js';
import { discardDocs } from './collab/docStore.js';
import { locksOf, remapLocks, withLocks } from './lockService.js';
import { remapSourceComments, remapTags, remapWritingStatuses, updateProjectMetadata } from './projectMetadata.js';

export const TRASH_DIR = '.numenor-trash';
export const GRACE_MS = 24 * 60 * 60 * 1000;
/** When an emptied entry goes for good (ms), or null while it is simply in the Trash. */
const expiry = (info) => {
  const emptied = Date.parse(info.emptiedAt ?? '');
  return Number.isFinite(emptied) ? emptied + GRACE_MS : null;
};
const expired = (info) => { const at = expiry(info); return at !== null && at <= Date.now(); };
const dirOf = (root, id) => path.join(root, TRASH_DIR, id);
const validId = (id) => /^[a-z0-9]+-[0-9a-f]{8}$/.test(id);
const lstat = (file) => fs.lstat(file).catch((error) => {
  if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
  return null;
});
const within = (file, key) => file === key || file.startsWith(`${key}/`);

/** The project itself and Numenor's own files in it: never deleted, renamed or replaced through the file routes. */
export function isReservedPath(key) {
  const first = key.split('/')[0].toLowerCase();
  return !key || key.startsWith('..') || first === 'project.json' || first === '.compile' || first.startsWith('.numenor');
}

async function measure(file) {
  const stat = await fs.lstat(file);
  if (!stat.isDirectory()) return { files: 1, bytes: stat.size };
  const total = { files: 0, bytes: 0 };
  for (const name of await fs.readdir(file)) {
    if (name === '.DS_Store') continue;
    const part = await measure(path.join(file, name));
    total.files += part.files;
    total.bytes += part.bytes;
  }
  return total;
}

/** What project.json says about `key` and everything in it. */
function metaFor(meta, key) {
  const pick = (record) => Object.fromEntries(Object.entries(record ?? {}).filter(([file]) => within(file, key)));
  return {
    writingStatuses: pick(meta.writingStatuses),
    sectionTags: pick(meta.sectionTags),
    fileTags: pick(meta.fileTags),
    sourceComments: (Array.isArray(meta.sourceComments) ? meta.sourceComments : []).filter((item) => within(String(item?.file), key)),
    locks: locksOf(meta).filter((lock) => within(lock, key))
  };
}

/**
 * Moves `key` to Recently deleted and returns its entry. Throws ENOENT when it doesn't exist.
 * `replaced`: another version is about to take its place, so its tags, comments and locks stay with the project.
 */
export async function moveToTrash(root, key, author, { replaced = false } = {}) {
  const abs = safeJoin(root, key);
  const stat = await fs.lstat(abs);
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const dir = dirOf(root, id);
  const item = path.join(dir, 'item');
  const info = {
    id, path: key, type: stat.isDirectory() ? 'dir' : 'file', time: new Date().toISOString(), author: author.name,
    ...await measure(abs), ...(replaced ? { replaced: true } : {})
  };
  // Live editing: write what was typed last, then stop those documents from bringing the file back.
  await discardDocs(abs);
  let moved = false;
  const undo = async () => { if (moved) { await fs.rename(item, abs); moved = false; } };
  try {
    await updateProjectMetadata(root, async (meta) => {
      await ensureDir(dir);
      await writeJson(path.join(dir, 'info.json'), { ...info, meta: replaced ? {} : metaFor(meta, key) });
      await fs.rename(abs, item);
      moved = true;
      return replaced ? meta : remapLocks(remapTags(remapSourceComments(remapWritingStatuses(meta, key), key), key), key);
    }, undo);
  } catch (error) {
    // Only an entry that holds nothing is removed.
    if (!await lstat(item)) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  return info;
}

async function readEntry(root, id) {
  if (!validId(id)) return null;
  const info = await readJson(path.join(dirOf(root, id), 'info.json')).catch(() => null);
  if (!info || typeof info.path !== 'string' || isReservedPath(info.path)) return null;
  return await lstat(path.join(dirOf(root, id), 'item')) ? { ...info, id } : null;
}

async function readAll(root) {
  const names = await fs.readdir(path.join(root, TRASH_DIR)).catch(() => []);
  return (await Promise.all(names.map((id) => readEntry(root, id)))).filter(Boolean);
}

/** Runs in the project's queue, so it never crosses a delete or restore that is still moving files. */
const inQueue = (root, job) => updateProjectMetadata(root, async (meta) => { await job(); return meta; });

/** Newest first; `expiresAt` (ISO) on emptied ones. Those whose day is over are removed. */
export async function listTrash(root) {
  const entries = await readAll(root);
  if (entries.some(expired)) {
    await inQueue(root, async () => {
      for (const entry of await readAll(root)) {
        if (expired(entry)) await fs.rm(dirOf(root, entry.id), { recursive: true, force: true });
      }
    }).catch(() => {}); // tried again next time
  }
  return entries.filter((entry) => !expired(entry))
    .map((entry) => { const at = expiry(entry); return at === null ? entry : { ...entry, expiresAt: new Date(at).toISOString() }; })
    .sort((a, b) => String(b.time).localeCompare(String(a.time)));
}

export async function getTrashEntry(root, id) {
  const entry = await readEntry(root, id);
  return entry && !expired(entry) ? entry : null;
}

/** Empties these entries: from now on they can be brought back for one day. Ones already emptied keep their time. */
export async function emptyTrash(root, ids) {
  await inQueue(root, async () => {
    for (const id of ids) {
      const entry = await readEntry(root, id);
      if (!entry || expiry(entry) !== null) continue;
      const file = path.join(dirOf(root, id), 'info.json');
      await writeJson(`${file}.tmp`, { ...entry, emptiedAt: new Date().toISOString() });
      await fs.rename(`${file}.tmp`, file);
    }
  });
}

async function freePath(root, rel) {
  const { dir, name, ext } = path.posix.parse(rel);
  for (let n = 1; ; n += 1) {
    const candidate = path.posix.join(dir, `${name} (restored${n > 1 ? ` ${n}` : ''})${ext}`);
    if (!await lstat(safeJoin(root, candidate))) return candidate;
  }
}

async function sameContent(a, b) {
  const [left, right] = await Promise.all([fs.stat(a), fs.stat(b)]);
  return left.size === right.size && (await fs.readFile(a)).equals(await fs.readFile(b));
}

/**
 * Puts an entry back where it was. Nothing in the project is overwritten: a folder that exists again is filled up,
 * and a file whose name is taken by another version comes back as "name (restored).ext".
 * Returns { path, renamed: [{ from, to }] }.
 */
export async function restoreFromTrash(root, id) {
  const info = await getTrashEntry(root, id);
  if (!info) throw new Error('This item is no longer in the Trash.');
  const item = path.join(dirOf(root, id), 'item');
  const renamed = [];
  const place = async (source, rel) => {
    const target = safeJoin(root, rel);
    const [from, existing] = [await fs.lstat(source), await lstat(target)];
    if (!existing) { await fs.rename(source, target); return; }
    if (from.isDirectory() && existing.isDirectory()) {
      for (const name of await fs.readdir(source)) await place(path.join(source, name), `${rel}/${name}`);
      await fs.rmdir(source);
      return;
    }
    if (from.isFile() && existing.isFile() && (path.basename(rel) === '.DS_Store' || await sameContent(source, target))) {
      await fs.rm(source);
      return;
    }
    const to = await freePath(root, rel);
    await fs.rename(source, safeJoin(root, to));
    renamed.push({ from: rel, to });
  };
  const now = (file) => {
    const hit = renamed.find((entry) => within(file, entry.from));
    return hit ? hit.to + file.slice(hit.from.length) : file;
  };
  await updateProjectMetadata(root, async (meta) => {
    await ensureDir(path.dirname(safeJoin(root, info.path)));
    await place(item, info.path);
    const saved = info.meta ?? {};
    // What was set again since then stays.
    const merge = (key) => ({ ...Object.fromEntries(Object.entries(saved[key] ?? {}).map(([file, value]) => [now(file), value])), ...(meta[key] ?? {}) });
    const next = { ...meta, updatedAt: new Date().toISOString() };
    for (const key of ['writingStatuses', 'sectionTags', 'fileTags']) if (Object.keys(saved[key] ?? {}).length) next[key] = merge(key);
    if (saved.sourceComments?.length) {
      const current = Array.isArray(meta.sourceComments) ? meta.sourceComments : [];
      const known = new Set(current.map((comment) => comment.id));
      next.sourceComments = [...current, ...saved.sourceComments.filter((comment) => !known.has(comment.id)).map((comment) => ({ ...comment, file: now(comment.file) }))];
    }
    return saved.locks?.length ? withLocks(next, [...new Set([...locksOf(meta), ...saved.locks.map(now)])]) : next;
  });
  await fs.rm(dirOf(root, id), { recursive: true, force: true });
  return { path: now(info.path), renamed };
}

export async function deleteForever(root, id) {
  if (!await readEntry(root, id)) throw new Error('This item is no longer in the Trash.');
  await inQueue(root, () => fs.rm(dirOf(root, id), { recursive: true, force: true }));
}
