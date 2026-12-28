// Locks: the owner can lock files and folders of a project so they aren't deleted, renamed or moved by mistake.
//   project.json `locks`: [path]           — travels with the project (a folder's lock covers everything in it)
//   STATE_DIR/lock-password.json           — the password (Settings → General), salted and hashed, per computer
// Locked files can still be edited. This guards against mistakes, not against someone with access to the disk.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { STATE_DIR } from '../config/constants.js';
import { isLocalRequest } from '../utils/authUtils.js';

const FILE = path.join(STATE_DIR, 'lock-password.json');
const derive = promisify(scrypt);
/** Percent-encoded (headers are Latin-1 only); never in the URL, which is logged. */
const HEADER = 'x-numenor-lock-password';
export const MIN_LENGTH = 4;

async function stored() {
  try {
    const value = JSON.parse(await fs.readFile(FILE, 'utf8'));
    return value?.salt && value?.hash ? value : null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function hasLockPassword() { return Boolean(await stored()); }

export async function checkLockPassword(password) {
  const saved = await stored();
  if (!saved || typeof password !== 'string') return false;
  const expected = Buffer.from(saved.hash, 'hex');
  return timingSafeEqual(expected, await derive(password, Buffer.from(saved.salt, 'hex'), expected.length));
}

export async function setLockPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 32);
  await fs.mkdir(STATE_DIR, { recursive: true });
  const temporary = `${FILE}.${randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(temporary, JSON.stringify({ salt: salt.toString('hex'), hash: hash.toString('hex') }), { mode: 0o600 });
  await fs.rename(temporary, FILE);
}

// The Mac's disk usually ignores upper/lower case, so "Sections" must count as "sections".
const same = (value) => value.normalize('NFC').toLowerCase();
const inside = (child, parent) => same(child) === same(parent) || same(child).startsWith(`${same(parent)}/`);

export function locksOf(meta) {
  return Array.isArray(meta?.locks) ? meta.locks.filter((item) => typeof item === 'string' && item) : [];
}

/** The lock that protects `key`: its own, a parent folder's, or one on something inside it. */
export function lockFor(locks, key) {
  return locks.find((lock) => inside(key, lock) || inside(lock, key));
}

export function withLocks(meta, locks) {
  const { locks: _old, ...rest } = meta;
  return locks.length ? { ...rest, locks } : rest;
}

/** Locks after `from` was renamed to `to` (or removed, without `to`). */
export function remapLocks(meta, from, to) {
  const locks = locksOf(meta);
  if (!locks.some((lock) => inside(lock, from))) return meta;
  return withLocks(meta, locks.flatMap((lock) => !inside(lock, from) ? [lock] : to ? [to + lock.slice(from.length)] : []));
}

/** null when the request may go on; otherwise { status, body } saying what is missing. `lock` = the locked path. */
export async function lockRefusal(req, lock) {
  const refuse = (status, code, error) => ({ status, body: { ok: false, code, error, lock } });
  if (!isLocalRequest(req)) return refuse(403, 'locked-by-owner', `“${lock}” is locked by the project’s owner.`);
  if (!await hasLockPassword()) {
    return refuse(423, 'no-password', `“${lock}” is locked. Set the lock password on this computer first (Settings → General).`);
  }
  const header = req.headers[HEADER];
  if (typeof header !== 'string' || !header) return refuse(423, 'locked', `“${lock}” is locked.`);
  let password = '';
  try { password = decodeURIComponent(header); } catch { /* wrong */ }
  return await checkLockPassword(password) ? null : refuse(423, 'wrong-password', 'Wrong password.');
}
