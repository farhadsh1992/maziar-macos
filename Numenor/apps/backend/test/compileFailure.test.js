// The cause shown when a compile makes no PDF: node --test test/compileFailure.test.js
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { explainCompileFailure } from '../src/services/compileFailure.js';

const root = await mkdtemp(path.join(tmpdir(), 'numenor-failure-'));
after(() => rm(root, { recursive: true, force: true }));
const BANNER = 'This is pdfTeX, Version 3.14\n';
const FATAL = '! Emergency stop.\n<*> main.txt\n!  ==> Fatal error occurred, no output PDF file produced!\n';
const put = async (file, lines) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), lines.join('\n'));
};
const main = ['\\documentclass{book}', '\\begin{document}', '\\input{sections/a.txt}', '\\end{document}'];
const ENDED = './main.txt:3: File ended while scanning use of \\@xdblarg.\n<inserted text> \n                \\par \nl.3 \\input{sections/a.txt}\n';

test('a closing brace hidden by % is found in the \\input file, not in the main file', async () => {
  await put('main.txt', main);
  await put('sections/a.txt', ['\\textbf{two', 'lines} 5\\% {ok}', '\\begin{table}', '  \\caption{Results (\\%). \\\\ %$^{a}$ note.}', '\\end{table}']);
  const log = `${BANNER}./sections/a.txt:1: Undefined control sequence.\nl.1 \\foo\n\n${ENDED}./main.txt:4: LaTeX Error: \\begin{table} on input line 3 ended by \\end{document}.\n\n${FATAL}`;
  const f = await explainCompileFailure(root, log);
  assert.deepEqual([f.file, f.line, f.title], ['sections/a.txt', 4, '\\caption{…} is never closed']);
  assert.match(f.explain, /after a %/);
  assert.equal(f.otherErrors, 2);
  assert.ok(f.excerpt.some((l) => l.line === 4 && l.text.includes('\\caption')));
});

test('a brace that is simply missing', async () => {
  await put('main.txt', main);
  await put('sections/a.txt', ['Text', '\\footnote{never closed', 'more {x} text']);
  const f = await explainCompileFailure(root, BANNER + ENDED + FATAL);
  assert.deepEqual([f.file, f.line], ['sections/a.txt', 2]);
  assert.match(f.fix, /Add the missing \}/);
});

test('an environment that is never closed is found in the file where it begins', async () => {
  await put('main.txt', main);
  await put('sections/a.txt', ['x', '\\begin{table}', 'y']);
  const f = await explainCompileFailure(root, `${BANNER}./main.txt:4: LaTeX Error: \\begin{table} on input line 2 ended by \\end{document}.\n\n${FATAL}`);
  assert.deepEqual([f.file, f.line, f.title], ['sections/a.txt', 2, '\\begin{table} is never closed']);
});

test('an open brace in the main file, where LaTeX names no file', async () => {
  await put('main.tex', ['\\documentclass{article}', '\\begin{document}', '\\textbf{oops', '\\end{document}']);
  const f = await explainCompileFailure(root, `${BANNER}Runaway argument?\n! File ended while scanning use of \\textbf .\n${FATAL}`, { mainFile: 'main.tex' });
  assert.deepEqual([f.file, f.line, f.title], ['main.tex', 3, '\\textbf{…} is never closed']);
});

test('only the last pass counts, and an unknown error is shown as LaTeX wrote it', async () => {
  await put('main.txt', main);
  const f = await explainCompileFailure(root, `${BANNER}./main.txt:1: Old error.\n${BANNER}./main.txt:2: Something odd.\nl.2 x\n${FATAL}`);
  assert.deepEqual([f.file, f.line, f.title, f.otherErrors], ['main.txt', 2, 'Something odd.', 0]);
});

test('missing files, stuck compiles and logs without an error still get an explanation', async () => {
  assert.equal((await explainCompileFailure(root, BANNER, { missing: [{ file: 'a.png' }] })).title, 'a.png is missing');
  assert.equal((await explainCompileFailure(root, BANNER, { timedOut: true })).title, 'LaTeX got stuck');
  assert.equal((await explainCompileFailure(root, `${BANNER}No pages of output.`)).title, 'The document is empty');
  assert.ok((await explainCompileFailure(root, '')).title);
  const outside = await explainCompileFailure(root, `${BANNER}../../../etc/x.tex:1: Bad.\n`);
  assert.deepEqual(outside.excerpt, []);
});
