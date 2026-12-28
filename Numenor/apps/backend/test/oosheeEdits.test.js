// OO-shee change requests, with a stand-in model: node --test test/oosheeEdits.test.js
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const base = await mkdtemp(path.join(tmpdir(), 'numenor-ooshee-'));
process.env.NUMENOR_DATA_DIR = path.join(base, 'projects');
process.env.NUMENOR_STATE_DIR = path.join(base, 'state');
const { applyEditsToText, applyProposals } = await import('../src/services/ooshee/changes.js');
const { changeTargets, fileExcerpt, parseEditBlock } = await import('../src/services/ooshee/editRequests.js');
const { answer } = await import('../src/services/ooshee/agent.js');
const { getSettings, updateSettings } = await import('../src/services/ooshee/settings.js');

const NAME = 'sections/11-benchmarking-and-evaluation.txt';
const root = path.join(process.env.NUMENOR_DATA_DIR, 'p1');
// Long (about 90 KB), so it can't be sent whole: floats are far from the cursor.
const filler = Array.from({ length: 60 }, (_, i) => `Sentence ${i} of the evaluation chapter, long enough to take some room.`).join('\n');
const chapter = `\\section{Evaluation}\n${Array.from({ length: 16 }, (_, i) => `${filler}\n\\begin{${i % 2 ? 'table' : 'figure'}}[${i === 3 ? '!htbp' : 'htbp'}]\n${i % 2 ? '\\toprule' : `\\includegraphics[width=\\textwidth]{Figures/plot${i}.png}`}\n\\end{${i % 2 ? 'table' : 'figure'}}`).join('\n')}\n`;
const replies = [];
const asked = [];
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (part) => { body += part; });
  req.on('end', () => {
    asked.push(JSON.parse(body).messages);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? 'No more replies.' } }] }));
  });
});
const block = (value) => `I change it.\n\`\`\`ooshee-edit\n${typeof value === 'string' ? value : JSON.stringify(value)}\n\`\`\``;
const ask = (message, context = {}) => answer({ projectId: 'p1', message, provider: 'custom:fake', context: { file: NAME, fileText: chapter, cursor: { line: 200 }, ...context } });

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await updateSettings({ providers: { custom: [{ id: 'fake', name: 'Fake', kind: 'lmstudio', endpoint: `http://127.0.0.1:${server.address().port}`, model: 'm' }], order: [...(await getSettings()).providers.order, 'custom:fake'] } });
});
after(async () => { server.close(); await rm(base, { recursive: true, force: true }); });
beforeEach(async () => {
  replies.length = 0;
  asked.length = 0;
  await rm(root, { recursive: true, force: true });
  await mkdir(path.join(root, 'sections'), { recursive: true });
  await writeFile(path.join(root, NAME), chapter);
  await writeFile(path.join(root, 'main.tex'), '\\documentclass{article}\\begin{document}\\input{sections/11-benchmarking-and-evaluation.txt}\\end{document}');
  await writeFile(path.join(root, 'project.json'), JSON.stringify({ id: 'p1', name: 'P', mainFile: 'main.tex' }));
});

test('the two requests that did nothing', async () => {
  replies.push(block({ path: '11-benchmarking-and-evaluation.txt', edits: [{ find: 'Figures/', replace: '../assets/figures2/', all: true }] }));
  const first = await ask('change address of figures from Figures/ into ../assets/figures2/ in 11-benchmarking-and-evaluation.txt,');
  assert.equal(first.intent, 'edit');
  assert.deepEqual(first.warnings, []);
  assert.equal(first.proposals[0].path, NAME);
  assert.deepEqual(first.proposals[0].stats, { added: 8, removed: 8 });
  // The model saw every figure of the file, not only those near the cursor.
  const prompt = asked[0].at(-1).content;
  for (let i = 0; i < 16; i += 2) assert.ok(prompt.includes(`Figures/plot${i}.png`), `plot${i}`);
  assert.equal((await applyProposals('p1', [first.proposals[0].id])).applied.length, 1);
  const changed = await readFile(path.join(root, NAME), 'utf8');
  assert.equal(changed, chapter.replaceAll('Figures/', '../assets/figures2/'));

  // As the model answered then: repeated text without saying which. "all" in the request settles it.
  replies.push(block({ path: NAME, edits: [{ find: '[htbp]', replace: '[t!]' }, { find: '[!htbp]', replace: '[t!]' }] }));
  const second = await ask('chnage htbp into t! for all table and figures in 11-benchmarking-and-evaluation.txt', { fileText: changed });
  assert.equal(second.intent, 'edit');
  assert.deepEqual([second.proposals[0].stats.added, second.warnings], [16, []]);
  await applyProposals('p1', [second.proposals[0].id]);
  assert.equal((await readFile(path.join(root, NAME), 'utf8')).includes('htbp'), false);
});

test('a failed or missing edit is asked for once more', async () => {
  replies.push(block({ path: NAME, edits: [{ find: '[htbp]', replace: '[t!]' }] }), block({ path: NAME, edits: [{ find: '[htbp]', replace: '[t!]', all: true }] }));
  const fixed = await ask(`change [htbp] into [t!] in ${NAME}`);
  assert.equal(asked.length, 2);
  assert.match(asked[1].at(-1).content, /appears several times/);
  assert.deepEqual([fixed.proposals.length, fixed.proposals[0].stats.added, fixed.warnings], [1, 15, []]);
  replies.push('Use [t!] instead.', 'There is no such text.');
  const none = await ask(`change xyzzy into t in ${NAME}`);
  assert.equal(none.proposals.length, 0);
  assert.match(none.warnings.join(), /Nothing was changed/);
});

test('which requests are edits', () => {
  const files = [NAME, 'main.tex', 'sections/intro.tex'];
  const target = (message, intent = 'chat', openFile = 'main.tex') => changeTargets(message, { files, openFile, intent });
  assert.deepEqual(target('replace foo with bar in intro.tex'), ['sections/intro.tex']);
  assert.deepEqual(target('change htbp into t! for all tables', 'latex'), ['main.tex']);
  for (const [message, intent] of [['how do I change htbp in main.tex?'], ['generate a table comparing the methods', 'latex'], ['find references to add to main.tex', 'cite'], ['what is in intro.tex'], ['write an introduction'], ['thanks, that is great']]) {
    assert.equal(target(message, intent), null, message);
  }
});

test('edit blocks and excerpts', async () => {
  const latex = parseEditBlock('{"path": "a.tex", "edits": [{"find": "\\begin{figure}[htbp]", "replace": "\\begin{figure}[t!]\\n\\includegraphics{x}\n\\textbf{y}"}]}');
  assert.deepEqual(latex.edits, [{ find: '\\begin{figure}[htbp]', replace: '\\begin{figure}[t!]\n\\includegraphics{x}\n\\textbf{y}' }]);
  assert.equal(parseEditBlock('{"path":"a.tex","edits":[{"find":"\\\\begin{a}\\nb","replace":"c\\td"}]}').edits[0].find, '\\begin{a}\nb');
  assert.throws(() => parseEditBlock('not json'));
  assert.equal(applyEditsToText('a a a', [{ find: 'a', replace: 'aa', all: true }]).text, 'aa aa aa');
  assert.equal(applyEditsToText('a a a', [{ find: 'a', replace: 'b' }]).failed.length, 1);
  assert.equal(fileExcerpt(chapter, 'say hello', 3000), null);
  assert.ok(fileExcerpt(chapter, 'change htbp into t!', 3000).text.length <= 3000);
  // Windows line endings are kept.
  const crlf = 'one\r\ntwo\r\none\r\n';
  await writeFile(path.join(root, 'sections/w.tex'), crlf);
  replies.push(block({ path: 'sections/w.tex', edits: [{ find: 'one\ntwo', replace: '1\n2' }] }));
  const { proposals } = await ask('replace one with 1 in w.tex', { file: 'sections/w.tex', fileText: crlf.replaceAll('\r', '') });
  await applyProposals('p1', [proposals[0].id]);
  assert.equal(await readFile(path.join(root, 'sections/w.tex'), 'utf8'), '1\r\n2\r\none\r\n');
});
