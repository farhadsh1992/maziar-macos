// Reusing helper files between compiles: node --test test/compileSpeed.test.js (skipped without pdflatex)
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const base = await mkdtemp(path.join(tmpdir(), 'numenor-speed-'));
process.env.NUMENOR_DATA_DIR = path.join(base, 'projects');
process.env.NUMENOR_STATE_DIR = path.join(base, 'state');
const { runCompile } = await import('../src/services/compileService.js');
const { cacheDirFor } = await import('../src/services/buildCache.js');
const { getProjectRoot } = await import('../src/services/projectService.js');
const root = path.join(process.env.NUMENOR_DATA_DIR, 'p');
const skip = spawnSync('pdflatex', ['--version']).status !== 0;
const passes = (r) => (r.log.match(/^This is pdfTeX/gm) || []).length;
const compile = () => runCompile({ projectId: 'p', mainFile: 'main.tex' });
const put = (file, text) => writeFile(path.join(root, file), text);
const BODY = '\\tableofcontents\n\\section{One}\\label{s1} See \\ref{s2} and \\cite{knuth}.\n\\include{parts/two}\n\\bibliographystyle{plain}\\bibliography{refs}\n';
const doc = (body) => `\\documentclass{article}\n\\begin{document}\n${body}\\end{document}\n`;
let cache;

before(async () => {
  await mkdir(path.join(root, 'parts'), { recursive: true });
  await put('project.json', JSON.stringify({ id: 'p', name: 'P' }));
  await put('main.tex', doc(BODY));
  await put('parts/two.tex', '\\section{Two}\\label{s2} Text.\n');
  await put('refs.bib', '@book{knuth, author={Donald Knuth}, title={The TeXbook}, publisher={AW}, year={1984}}\n');
  cache = cacheDirFor(await getProjectRoot('p'), 'main.tex', 'pdflatex');
});
after(async () => { await rm(cache, { recursive: true, force: true }); await rm(base, { recursive: true, force: true }); });

test('first compile resolves everything; the next needs one pass', { skip }, async () => {
  const first = await compile();
  assert.equal(first.ok, true, first.log?.slice(-800));
  assert.ok(passes(first) >= 3);
  assert.doesNotMatch(first.log.slice(first.log.lastIndexOf('This is pdfTeX')), /undefined/i);
  const second = await compile();
  assert.equal(second.ok, true);
  assert.equal(passes(second), 1);
  await access(path.join(root, '.compile', 'last', 'main.synctex.gz'));
  assert.deepEqual(await readdir(path.join(root, '.compile')), ['last'], 'no temporary files in the project');
});

test('a small text edit is one pass; a new section, label or reference updates everything', { skip }, async () => {
  await put('parts/two.tex', '\\section{Two}\\label{s2} Text, edited.\n');
  assert.equal(passes(await compile()), 1);
  await put('parts/two.tex', '\\section{Zero}\\label{s0}\\section{Two}\\label{s2} See \\ref{s0} and \\cite{lamport}.\n');
  await put('refs.bib', `${await readFile(path.join(root, 'refs.bib'), 'utf8')}@book{lamport, author={Leslie Lamport}, title={LaTeX}, publisher={AW}, year={1986}}\n`);
  const r = await compile();
  assert.ok(passes(r) > 1 && passes(r) <= 4);
  assert.doesNotMatch(r.log.slice(r.log.lastIndexOf('This is pdfTeX')), /undefined|Rerun to get/i);
});

test('broken helper files are thrown away', { skip }, async () => {
  await writeFile(path.join(cache, 'main.aux'), '\\relax\n\\newlabel{x}{{\n');
  const r = await compile();
  assert.equal(r.ok, true, r.log?.slice(-800));
  assert.doesNotMatch(r.log.slice(r.log.lastIndexOf('This is pdfTeX')), /undefined/i);
});

test('a broken document still fails with an explanation, and compiles once fixed', { skip }, async () => {
  await put('main.tex', doc(`${BODY}\\textbf{oops\n`));
  const bad = await compile();
  assert.equal(bad.ok, false);
  assert.equal(bad.failure.title, '\\textbf{…} is never closed');
  assert.ok(passes(bad) <= 2);
  await put('main.tex', doc(BODY));
  assert.equal((await compile()).ok, true);
});
