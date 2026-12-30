// What makes a second compile fast. LaTeX needs several passes only because page numbers, the table of contents and
// citations of one pass are read by the next, through small files (.aux, .toc, .out, .bbl …). Keeping those from the
// last good compile means most compiles need one pass instead of three.
//
// Builds run in the computer's temporary folder, not in the project: a project in Google Drive would otherwise upload
// every temporary file of every pass. Nothing here is needed: a deleted cache only makes the next compile a full one.
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import { promises as fs } from 'fs';
import { listFilesRecursive } from '../utils/fsUtils.js';

const ROOT = path.join(os.tmpdir(), `numenor-build-${os.userInfo().uid}`);
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

export function cacheDirFor(projectRoot, mainFile, engine) {
  return path.join(ROOT, 'cache', hash([projectRoot, mainFile, engine].join('\0')).slice(0, 32));
}

export async function newBuildDir() {
  await fs.mkdir(ROOT, { recursive: true, mode: 0o700 });
  return fs.mkdtemp(path.join(ROOT, 'run-'));
}

/** \include{chapters/a} writes chapters/a.aux in the build folder, and TeX doesn't create folders itself. */
export async function mirrorFolders(projectRoot, outDir) {
  const items = await listFilesRecursive(projectRoot).catch(() => []);
  const folders = new Set(items.filter((i) => i.type === 'file' && /\.(tex|ltx|txt)$/i.test(i.path)).map((i) => path.dirname(i.path)));
  for (const folder of folders) if (folder !== '.') await fs.mkdir(path.join(outDir, folder), { recursive: true });
}

/** Copies the last good compile's helper files into `outDir`; false when there are none. */
export async function seedBuild(cacheDir, outDir) {
  try {
    await fs.cp(cacheDir, outDir, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

export async function saveBuild(cacheDir, outDir, base) {
  const skip = new Set([`${base}.pdf`, `${base}.log`, `${base}.synctex.gz`, `${base}.synctex(busy)`].map((n) => path.join(outDir, n)));
  const next = `${cacheDir}.${crypto.randomUUID()}`;
  await fs.mkdir(path.dirname(cacheDir), { recursive: true, mode: 0o700 });
  await fs.cp(outDir, next, { recursive: true, filter: (source) => !skip.has(source) });
  await fs.rm(cacheDir, { recursive: true, force: true });
  await fs.rename(next, cacheDir);
}

async function helperFiles(outDir, pattern) {
  const found = [];
  const walk = async (dir) => {
    for (const entry of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (pattern.test(entry.name)) found.push(full);
    }
  };
  await walk(outDir);
  return found;
}

/** Changes when a file that the next pass would read has changed. */
export async function helperState(outDir) {
  const parts = [];
  for (const file of await helperFiles(outDir, /\.(aux|toc|lof|lot|loa|lol|out|bbl|nav|snm|brf|thm|tdo|mtc\d*|maf)$/i)) {
    parts.push(path.relative(outDir, file), hash(await fs.readFile(file)));
  }
  return parts.join('\n');
}

/** 'biber', 'bibtex', or '' when the document has no bibliography to build. */
export async function bibliographyTool(outDir, base) {
  const main = await fs.readFile(path.join(outDir, `${base}.aux`), 'utf8').catch(() => '');
  if (main.includes('\\abx@aux@')) {
    // biblatex with backend=bibtex writes an ordinary \bibdata instead of a .bcf for Biber.
    return await fs.access(path.join(outDir, `${base}.bcf`)).then(() => 'biber', () => 'bibtex');
  }
  return /\\bibdata\{/.test(main) ? 'bibtex' : '';
}

/** Biber takes seconds, so it is skipped while its request (.bcf) and the project's .bib files are the same. */
export async function biberState(projectRoot, outDir, base) {
  const parts = [hash(await fs.readFile(path.join(outDir, `${base}.bcf`)).catch(() => ''))];
  for (const item of await listFilesRecursive(projectRoot).catch(() => [])) {
    if (item.type === 'file' && /\.bib$/i.test(item.path)) parts.push(item.path, hash(await fs.readFile(path.join(projectRoot, item.path)).catch(() => '')));
  }
  return hash(parts.join('\n'));
}
