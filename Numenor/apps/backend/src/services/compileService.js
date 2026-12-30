import path from 'path';
import { promises as fs } from 'fs';
import { spawn } from 'child_process';
import { ensureDir } from '../utils/fsUtils.js';
import { safeJoin } from '../utils/pathUtils.js';
import { getProjectRoot } from './projectService.js';
import { projectChanged } from './projectEvents.js';
import { findMissingFiles } from './missingFiles.js';
import { explainCompileFailure } from './compileFailure.js';
import { bibliographyTool, biberState, cacheDirFor, helperState, mirrorFolders, newBuildDir, saveBuild, seedBuild } from './buildCache.js';

const SUPPORTED_ENGINES = ['pdflatex', 'xelatex', 'lualatex', 'latexmk', 'tectonic'];

function buildCommand(engine, outDir, mainFile) {
  switch (engine) {
    // Maziar: -synctex=1 for source <-> PDF navigation, -file-line-error so every error names its file.
    case 'pdflatex':
    case 'xelatex':
    case 'lualatex':
      return { cmd: engine, args: ['-interaction=nonstopmode', '-synctex=1', '-file-line-error', `-output-directory=${outDir}`, mainFile] };
    case 'latexmk':
      return { cmd: 'latexmk', args: ['-pdf', '-interaction=nonstopmode', '-synctex=1', '-file-line-error', `-outdir=${outDir}`, mainFile] };
    case 'tectonic':
      return { cmd: 'tectonic', args: ['--synctex', '--outdir', outDir, mainFile] };
    default:
      return null;
  }
}

export { SUPPORTED_ENGINES };

// Engines that need multiple passes + bibtex for citations
const MULTI_PASS_ENGINES = ['pdflatex', 'xelatex', 'lualatex'];

// A pass that only updates the helper files: it skips writing the PDF, which saves about a third of the time.
const DRAFT_FLAG = { pdflatex: '-draftmode', lualatex: '--draftmode', xelatex: '-no-pdf' };
// Cold: 3 passes and one more if page numbers still moved. Warm: usually 1.
const MAX_PASSES = 4;
const FATAL = /==> Fatal error occurred|^! Emergency stop|no output PDF file produced/m;
const RERUN = /Rerun to get|Rerun LaTeX|Please rerun LaTeX/;

// Maziar: TeX wraps log lines at 79 characters by default, which splits file names and messages and
// breaks error parsing. A wide limit keeps every message on one line.
const TEX_LOG_ENV = { max_print_line: '10000', error_line: '254', half_error_line: '238' };

// A document can send TeX into an endless loop (e.g. a longtable or other environment left open). Without a
// limit each Compile click left another pdflatex running at full CPU forever. Now a whole compile gets
// COMPILE_TIMEOUT_MS, and a new compile of the same project stops the one still running.
const COMPILE_TIMEOUT_MS = Number(process.env.NUMENOR_COMPILE_TIMEOUT_SEC || 180) * 1000;
const activeRuns = new Map(); // projectId → run { children:Set, stopped:'' | 'timeout' | 'replaced' }

class CompileStopped extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

function stopRun(run, reason) {
  if (run.stopped) return;
  run.stopped = reason;
  for (const child of run.children) {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
}

function runSpawn(cmd, args, cwd, pushLog, env, run) {
  return new Promise((resolve, reject) => {
    if (run?.stopped) return reject(new CompileStopped(run.stopped));
    const child = spawn(cmd, args, { cwd, env: { ...(env || process.env), ...TEX_LOG_ENV } });
    run?.children.add(child);
    child.stdout.on('data', pushLog);
    child.stderr.on('data', pushLog);
    child.on('error', (err) => { run?.children.delete(child); reject(err); });
    child.on('close', (code) => {
      run?.children.delete(child);
      if (run?.stopped) reject(new CompileStopped(run.stopped));
      else resolve(code);
    });
  });
}

export async function runCompile({ projectId, mainFile, engine = 'pdflatex' }) {
  if (!SUPPORTED_ENGINES.includes(engine)) {
    return { ok: false, error: `Unsupported engine: ${engine}` };
  }

  const projectRoot = await getProjectRoot(projectId);
  const absMain = safeJoin(projectRoot, mainFile);
  try {
    await fs.access(absMain);
  } catch {
    // The main file itself was moved or deleted: say so (and where it went) instead of failing silently.
    const missing = await findMissingFiles(projectRoot, `LaTeX Error: File \`${mainFile}' not found`).catch(() => []);
    return { ok: false, error: `The main file ${mainFile} isn't in the project any more — it may have been moved or deleted.`, missing: missing.length ? missing : [{ file: mainFile }] };
  }

  const buildRoot = path.join(projectRoot, '.compile');
  await ensureDir(buildRoot);
  let outDir = await newBuildDir();

  // One entry per program run. Room for long documents: the error that stopped LaTeX is at the very end.
  const runs = [];
  const MAX_RUN_LOG = 2_000_000;
  const startLog = (tool) => runs.push({ tool, text: '' });
  const pushLog = (chunk) => {
    const current = runs[runs.length - 1];
    if (chunk && current && current.text.length < MAX_RUN_LOG) current.text += chunk.toString();
  };
  // The bibliography run goes before the last LaTeX pass, whose messages are the ones that count.
  const fullLog = () => {
    const tex = runs.filter((r) => r.tool === 'tex');
    const last = tex.pop();
    return [...tex, ...runs.filter((r) => r.tool === 'bib'), last].filter(Boolean).map((r) => r.text).join('\n');
  };

  const base = path.basename(mainFile, path.extname(mainFile));
  const multiPass = MULTI_PASS_ENGINES.includes(engine);
  const cacheDir = cacheDirFor(projectRoot, mainFile, engine);

  const previous = activeRuns.get(projectId);
  if (previous) stopRun(previous, 'replaced');
  const run = { children: new Set(), stopped: '' };
  activeRuns.set(projectId, run);
  const timer = setTimeout(() => stopRun(run, 'timeout'), COMPILE_TIMEOUT_MS);
  const finish = () => {
    clearTimeout(timer);
    if (activeRuns.get(projectId) === run) activeRuns.delete(projectId);
  };

  let code;
  let passes = 0;
  /** One LaTeX pass; false when LaTeX gave up (no point in running it again). */
  const pass = async (draft = false) => {
    const { cmd, args } = buildCommand(engine, outDir, mainFile);
    startLog('tex');
    passes += 1;
    code = await runSpawn(cmd, draft ? [DRAFT_FLAG[engine], ...args] : args, projectRoot, pushLog, undefined, run);
    return !FATAL.test(runs[runs.length - 1].text);
  };
  const bibliography = async () => {
    const tool = await bibliographyTool(outDir, base);
    if (!tool) return;
    const stateFile = path.join(outDir, 'numenor-biber.state');
    const state = tool === 'biber' ? await biberState(projectRoot, outDir, base) : '';
    if (state && state === await fs.readFile(stateFile, 'utf8').catch(() => '')) return;
    startLog('bib');
    const env = {
      ...process.env,
      BIBINPUTS: `${projectRoot}:`,
      BSTINPUTS: `${projectRoot}:`,
      // BibTeX writes main.bbl next to the .aux in the build folder, which is outside its working
      // folder (the project); TeX Live blocks that unless writes may go anywhere.
      openout_any: 'a'
    };
    // BibTeX runs in the project folder, like on Overleaf, so \bibliography{./references} and
    // \bibliography{refs/main} find the .bib files where they are; it reads the .aux from the build folder.
    // Biber gets the project as its input directory instead.
    try {
      const bibCode = tool === 'biber'
        ? await runSpawn('biber', [`--input-directory=${projectRoot}`, base], outDir, pushLog, env, run)
        : await runSpawn('bibtex', [path.join(outDir, base)], projectRoot, pushLog, env, run);
      if (state && bibCode === 0) await fs.writeFile(stateFile, state);
    } catch (err) {
      if (err instanceof CompileStopped) throw err;
      // bibtex/biber not installed or failed — continue without it
      pushLog(`[warn] ${tool} not available, skipping bibliography pass.\n`);
    }
  };

  try {
    if (!multiPass) {
      await pass();
    } else {
      await mirrorFolders(projectRoot, outDir);
      let before = '';
      let alive = true;
      let warm = await seedBuild(cacheDir, outDir);
      if (warm) {
        before = await helperState(outDir);
        alive = await pass();
        if (!alive) {
          // Helper files from an older version of the document can break LaTeX by themselves: start clean.
          warm = false;
          await fs.rm(outDir, { recursive: true, force: true });
          outDir = await newBuildDir();
          await mirrorFolders(projectRoot, outDir);
        }
      }
      if (!warm) {
        passes = 0;
        alive = await pass(true);
        if (alive) {
          await bibliography();
          alive = await pass(true);
        }
        if (alive) {
          before = await helperState(outDir);
          alive = await pass();
        }
      } else {
        await bibliography();
      }
      // Again only while something the next pass reads (page numbers, contents, citations) is still changing.
      while (alive && passes < MAX_PASSES) {
        const after = await helperState(outDir);
        const text = runs.filter((r) => r.tool === 'tex').pop().text;
        if (after === before && !RERUN.test(text)) break;
        before = after;
        alive = await pass();
      }
    }
  } catch (err) {
    finish();
    await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
    const log = fullLog();
    if (err instanceof CompileStopped && err.reason === 'replaced') {
      return { ok: false, replaced: true, error: 'Stopped — a newer compile of this project started.', log };
    }
    if (err instanceof CompileStopped) {
      const secs = Math.round(COMPILE_TIMEOUT_MS / 1000);
      return {
        ok: false,
        timedOut: true,
        status: -1,
        error: `LaTeX was still running after ${secs} seconds and was stopped — the document probably sends it into an endless loop (often an environment that is never closed, e.g. \\begin{longtable} without \\end{longtable}). Fix the first error in the log and compile again.`,
        log,
        failure: await explainCompileFailure(projectRoot, log, { timedOut: true, mainFile }).catch(() => undefined)
      };
    }
    return { ok: false, error: `${engine} not available: ${err.message}` };
  }
  finish();

  const pdfPath = path.join(outDir, `${base}.pdf`);
  let pdfBase64 = '';
  try {
    const buffer = await fs.readFile(pdfPath);
    pdfBase64 = buffer.toString('base64');
  } catch {
    pdfBase64 = '';
  }
  const log = fullLog();
  if (pdfBase64) {
    // Maziar: keep the latest PDF and its SyncTeX data for source <-> PDF navigation (see routes/synctex.js).
    await keepLastBuild({ buildRoot, outDir, base, mainFile }).then(() => projectChanged(projectRoot, 'compile')).catch(() => {});
    if (multiPass) await saveBuild(cacheDir, outDir, base).catch(() => {});
  }
  await fs.rm(outDir, { recursive: true, force: true });
  // Files LaTeX/BibTeX couldn't open (e.g. a section dragged into another folder by mistake).
  const missing = await findMissingFiles(projectRoot, log).catch(() => []);
  if (!pdfBase64) {
    const error = missing.length
      ? `No PDF: ${missing.length === 1 ? `the file ${missing[0].file} is missing` : `${missing.length} files are missing (${missing.map((m) => m.file).join(', ')})`}.`
      : 'No PDF generated.';
    const failure = await explainCompileFailure(projectRoot, log, { missing, mainFile }).catch(() => undefined);
    return { ok: false, error, log, status: code ?? -1, missing, failure };
  }
  return { ok: true, pdf: pdfBase64, log, status: code ?? 0, missing };
}

export function lastBuildDir(projectRoot) {
  return path.join(projectRoot, '.compile', 'last');
}

async function keepLastBuild({ buildRoot, outDir, base, mainFile }) {
  const lastDir = path.join(buildRoot, 'last');
  await fs.rm(lastDir, { recursive: true, force: true });
  await ensureDir(lastDir);
  await fs.copyFile(path.join(outDir, `${base}.pdf`), path.join(lastDir, `${base}.pdf`));
  let synctex = false;
  try {
    await fs.copyFile(path.join(outDir, `${base}.synctex.gz`), path.join(lastDir, `${base}.synctex.gz`));
    synctex = true;
  } catch { /* engine without SyncTeX output */ }
  await fs.writeFile(
    path.join(lastDir, 'build.json'),
    JSON.stringify({ base, mainFile, outDir, synctex, builtAt: new Date().toISOString() })
  );
}
