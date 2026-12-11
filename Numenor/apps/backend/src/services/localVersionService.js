// Copies of the files you save, kept on this computer only (STATE_DIR is per-Mac, never inside Google Drive):
//   <STATE_DIR>/local-versions/<projectId>/<file path>/<time>[ -replaced].<ext>
// One copy per file every few minutes while you type, the newest MAX_PER_FILE kept. When Numenor saves your
// text over a version that came from another computer, that other version is kept here too ("-replaced"),
// so nothing is lost even when the internet is off or Google Drive syncs late.
import { promises as fs } from 'fs';
import path from 'path';
import { STATE_DIR } from '../config/constants.js';

const ROOT = path.join(STATE_DIR, 'local-versions');
const EVERY_MS = 5 * 60 * 1000;
const MAX_PER_FILE = 60;
const MAX_TEXT = 5 * 1024 * 1024;
const lastCopy = new Map();

export const LOCAL_VERSIONS_DIR = ROOT;

function dirFor(projectId, filePath) {
  const safeId = String(projectId).replace(/[^A-Za-z0-9._-]/g, '_');
  const parts = String(filePath).split(/[\\/]+/).filter((p) => p && p !== '.' && p !== '..');
  return path.join(ROOT, safeId, ...parts);
}

function stamp() {
  return new Date().toISOString().replace(/[:]/g, '-').replace(/\.\d+Z$/, 'Z');
}

async function writeCopy(projectId, filePath, text, suffix = '') {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return;
  const dir = dirFor(projectId, filePath);
  await fs.mkdir(dir, { recursive: true });
  const ext = path.extname(filePath) || '.txt';
  await fs.writeFile(path.join(dir, `${stamp()}${suffix}${ext}`), text, 'utf8');
  const names = (await fs.readdir(dir)).sort();
  for (const old of names.slice(0, Math.max(0, names.length - MAX_PER_FILE))) {
    await fs.rm(path.join(dir, old), { force: true }).catch(() => {});
  }
}

/** Called after every text save; keeps one copy per file every EVERY_MS. */
export function keepLocalVersion(projectId, filePath, text) {
  const key = `${projectId}\u0000${filePath}`;
  const now = Date.now();
  if (now - (lastCopy.get(key) || 0) < EVERY_MS) return Promise.resolve();
  lastCopy.set(key, now);
  return writeCopy(projectId, filePath, text).catch((err) => console.warn('local version:', err?.message || err));
}

/** The version from another computer that is about to be replaced by yours. */
export function keepReplacedVersion(projectId, filePath, text) {
  return writeCopy(projectId, filePath, text, '-replaced').catch((err) => console.warn('local version:', err?.message || err));
}
