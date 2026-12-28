// Recently deleted and locks: node --test test/safety.test.js
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';

const base = await mkdtemp(path.join(tmpdir(), 'numenor-safety-'));
process.env.NUMENOR_DATA_DIR = path.join(base, 'projects');
process.env.NUMENOR_STATE_DIR = path.join(base, 'state');
const { registerProjectRoutes } = await import('../src/routes/projects.js');
const { registerProjectSafetyRoutes } = await import('../src/routes/projectSafety.js');
const { flushDocNow, getOrCreateDoc } = await import('../src/services/collab/docStore.js');
const { listHistory } = await import('../src/services/historyService.js');
const app = Fastify();
const root = path.join(process.env.NUMENOR_DATA_DIR, 'p1');
const image = Buffer.from([0x89, 0x50, 0, 1, 2, 255]);
const meta = async () => JSON.parse(await readFile(path.join(root, 'project.json'), 'utf8'));
const exists = (file) => access(path.join(root, file)).then(() => true, () => false);
const call = async (method, url, body, password, headers = {}) => {
  const res = await app.inject({
    method, url, ...(body ? { payload: body } : {}),
    headers: { ...(password ? { 'x-numenor-lock-password': encodeURIComponent(password) } : {}), ...headers }
  });
  return { status: res.statusCode, ...res.json() };
};
const remove = (file, password, headers) => call('DELETE', `/api/projects/p1/file?path=${encodeURIComponent(file)}`, undefined, password, headers);
const lock = (file, locked = true, password) => call('POST', '/api/projects/p1/lock', { path: file, locked }, password);
const restore = (id) => call('POST', `/api/projects/p1/deleted/${id}/restore`);

before(async () => {
  await app.register(multipart);
  registerProjectRoutes(app);
  registerProjectSafetyRoutes(app);
});
after(async () => { await app.close(); await rm(base, { recursive: true, force: true }); });
beforeEach(async () => {
  await rm(base, { recursive: true, force: true });
  await mkdir(path.join(root, 'sections/img'), { recursive: true });
  await writeFile(path.join(root, 'main.tex'), '\\documentclass{article}');
  await writeFile(path.join(root, 'sections/a.txt'), 'alpha');
  await writeFile(path.join(root, 'sections/b.txt'), 'beta');
  await writeFile(path.join(root, 'sections/img/x.png'), image);
  await writeFile(path.join(root, 'project.json'), JSON.stringify({
    id: 'p1', name: 'P', mainFile: 'main.tex', fileOrder: { sections: ['b.txt', 'a.txt'] },
    writingStatuses: { 'sections/a.txt': { status: 'done' } }, fileTags: { 'sections/b.txt': ['t1'], 'main.txt': ['t1'] },
    sectionTags: { 'sections/a.txt': { Intro: ['t1'] } }, sourceComments: [{ id: 'c1', file: 'sections/a.txt' }, { id: 'c2', file: 'main.tex' }]
  }));
});

test('a deleted folder comes back complete', async () => {
  const original = await meta();
  const { deleted } = await remove('sections');
  assert.equal(await exists('sections'), false);
  assert.deepEqual((await meta()).writingStatuses, {});
  const tree = await call('GET', '/api/projects/p1/tree');
  assert.deepEqual(tree.items.map((item) => item.path), ['main.tex']);
  const { items } = await call('GET', '/api/projects/p1/deleted');
  assert.deepEqual(items.map(({ path: p, type, files, bytes }) => ({ p, type, files, bytes })), [{ p: 'sections', type: 'dir', files: 3, bytes: 15 }]);
  const back = await restore(deleted);
  assert.deepEqual([back.path, back.renamed], ['sections', []]);
  assert.equal(await readFile(path.join(root, 'sections/a.txt'), 'utf8'), 'alpha');
  assert.deepEqual(await readFile(path.join(root, 'sections/img/x.png')), image);
  const { updatedAt, ...now } = await meta();
  now.sourceComments.sort((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual(now, original);
  assert.deepEqual((await call('GET', '/api/projects/p1/deleted')).items, []);
  assert.deepEqual((await listHistory(root)).map((entry) => entry.action), ['restore', 'delete']);
  assert.equal((await restore(deleted)).status, 409);
});

test('bringing back never overwrites newer files', async () => {
  const { deleted } = await remove('sections');
  await mkdir(path.join(root, 'sections'));
  await writeFile(path.join(root, 'sections/a.txt'), 'new text');
  await writeFile(path.join(root, 'sections/b.txt'), 'beta');
  const back = await restore(deleted);
  assert.deepEqual(back.renamed, [{ from: 'sections/a.txt', to: 'sections/a (restored).txt' }]);
  assert.equal(await readFile(path.join(root, 'sections/a.txt'), 'utf8'), 'new text');
  assert.equal(await readFile(path.join(root, 'sections/a (restored).txt'), 'utf8'), 'alpha');
  assert.deepEqual((await readdir(path.join(root, 'sections'))).sort(), ['a (restored).txt', 'a.txt', 'b.txt', 'img']);
  assert.deepEqual((await meta()).writingStatuses, { 'sections/a (restored).txt': { status: 'done' } });
});

test('a file comes back even when its folder is gone', async () => {
  const file = await remove('sections/a.txt');
  await remove('sections');
  assert.equal((await restore(file.deleted)).ok, true);
  assert.deepEqual(await readdir(path.join(root, 'sections')), ['a.txt']);
});

test('the project and Numenor’s own files can’t be deleted or renamed', async () => {
  await remove('sections/a.txt');
  for (const file of ['.', 'sections/..', 'project.json', '.numenor-trash', '.numenor-history', '.numenor-trash/x']) {
    assert.equal((await remove(file)).ok, false, file);
    assert.equal((await call('POST', '/api/projects/p1/rename', { from: file, to: 'gone' })).ok, false, file);
  }
  assert.equal(await exists('project.json'), true);
  assert.equal((await call('GET', '/api/projects/p1/deleted')).items.length, 1);
});

test('a locked folder needs the password', async () => {
  assert.equal((await lock('sections')).code, 'no-password');
  assert.equal((await call('PUT', '/api/lock-password', { password: '012' })).status, 400);
  assert.equal((await call('PUT', '/api/lock-password', { password: '0121' })).ok, true);
  assert.equal((await readFile(path.join(process.env.NUMENOR_STATE_DIR, 'lock-password.json'), 'utf8')).includes('0121'), false);
  assert.deepEqual((await lock('sections')).locks, ['sections']);
  assert.deepEqual((await call('GET', '/api/projects/p1/tree')).locks, ['sections']);

  for (const file of ['sections', 'sections/a.txt', 'Sections/a.txt', 'sections/img', './sections/']) {
    assert.equal((await remove(file)).code, 'locked', file);
    assert.equal((await remove(file, '121')).code, 'wrong-password', file);
  }
  assert.equal((await call('POST', '/api/projects/p1/rename', { from: 'sections/a.txt', to: 'a.txt' })).code, 'locked');
  assert.equal((await call('DELETE', '/api/projects/p1/permanent')).code, 'locked');
  assert.equal((await remove('sections', '0121', { 'x-forwarded-for': '8.8.8.8' })).code, 'locked-by-owner');
  assert.equal(await exists('sections/a.txt'), true);
  // Editing still works.
  assert.equal((await call('PUT', '/api/projects/p1/file', { path: 'sections/a.txt', content: 'edited' })).ok, true);

  // Renaming with the password keeps the lock; so does deleting and bringing back.
  assert.equal((await call('POST', '/api/projects/p1/rename', { from: 'sections', to: 'parts' }, '0121')).ok, true);
  assert.deepEqual((await meta()).locks, ['parts']);
  const { deleted } = await remove('parts', '0121');
  assert.equal((await meta()).locks, undefined);
  assert.equal((await call('DELETE', `/api/projects/p1/deleted/${deleted}`)).code, 'locked');
  assert.equal((await restore(deleted)).ok, true);
  assert.deepEqual((await meta()).locks, ['parts']);

  assert.equal((await lock('parts', false)).code, 'locked');
  assert.deepEqual((await lock('parts', false, '0121')).locks, []);
  const again = await remove('parts');
  assert.equal(again.ok, true);
  assert.equal((await call('DELETE', `/api/projects/p1/deleted/${again.deleted}`)).ok, true);
  assert.equal((await restore(again.deleted)).status, 409);
});

test('an emptied trash can be brought back for one day', async () => {
  const empty = (body, password) => call('POST', '/api/projects/p1/deleted/empty', body ?? {}, password);
  const list = async () => (await call('GET', '/api/projects/p1/deleted')).items;
  const age = async (id, hours) => {
    const file = path.join(root, '.numenor-trash', id, 'info.json');
    const info = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...info, emptiedAt: new Date(Date.now() - hours * 3600e3).toISOString() }));
  };
  const a = (await remove('sections/a.txt')).deleted;
  const b = (await remove('sections/b.txt')).deleted;
  assert.equal((await empty({ items: [a] })).emptied, 1);
  assert.deepEqual((await list()).map((item) => [item.id, Boolean(item.expiresAt)]).sort(), [[a, true], [b, false]].sort());
  assert.equal((await empty()).emptied, 1);
  await age(a, 23);
  await age(b, 25);
  assert.equal((await restore(b)).status, 409);
  assert.deepEqual((await list()).map((item) => item.id), [a]);
  assert.deepEqual(await readdir(path.join(root, '.numenor-trash')), [a]);
  assert.equal((await restore(a)).ok, true);
  assert.equal(await readFile(path.join(root, 'sections/a.txt'), 'utf8'), 'alpha');
  assert.deepEqual((await meta()).writingStatuses, { 'sections/a.txt': { status: 'done' } });

  // Something that was locked needs the password; invited people can't empty the Trash.
  await call('PUT', '/api/lock-password', { password: '0121' });
  await lock('main.tex');
  await remove('main.tex', '0121');
  assert.equal((await empty()).code, 'locked');
  assert.equal((await call('POST', '/api/projects/p1/deleted/empty', {}, '0121', { 'x-forwarded-for': '8.8.8.8' })).status, 403);
  assert.equal((await empty({}, '0121')).emptied, 1);
});

test('a live document doesn’t bring a deleted file back', async () => {
  const absPath = path.join(root, 'sections/a.txt');
  const open = () => getOrCreateDoc({ key: 'p1:sections/a.txt', absPath });
  const doc = await open();
  doc.text.insert(0, 'typed ');
  const { deleted } = await remove('sections');
  doc.text.insert(0, 'late ');
  await flushDocNow('p1:sections/a.txt');
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(await exists('sections'), false);
  await restore(deleted);
  assert.equal(await readFile(absPath, 'utf8'), 'typed alpha');
  const again = await open();
  assert.equal(again.text.toString(), 'typed alpha');
  for (const item of [doc, again]) item.awareness.destroy(); // their timers would keep the test running
});

test('changing the password needs the current one', async () => {
  await call('PUT', '/api/lock-password', { password: '0121' });
  assert.equal((await call('PUT', '/api/lock-password', { password: '9999' })).code, 'wrong-password');
  assert.equal((await call('PUT', '/api/lock-password', { password: 'olá ✓', current: '0121' })).ok, true);
  await lock('main.tex');
  assert.equal((await remove('main.tex', '0121')).code, 'wrong-password');
  assert.equal((await remove('main.tex', 'olá ✓')).ok, true);
});

test('uploading over a locked file keeps the old one', async () => {
  await call('PUT', '/api/lock-password', { password: '0121' });
  await lock('sections/img');
  const payload = ['--B', 'Content-Disposition: form-data; name="relpath"', '', 'sections/img/x.png',
    '--B', 'Content-Disposition: form-data; name="files"; filename="x.png"', 'Content-Type: image/png', '', 'NEW', '--B--', ''].join('\r\n');
  assert.equal((await call('POST', '/api/projects/p1/upload', payload, undefined, { 'content-type': 'multipart/form-data; boundary=B' })).ok, true);
  assert.equal(await readFile(path.join(root, 'sections/img/x.png'), 'utf8'), 'NEW');
  assert.deepEqual((await meta()).locks, ['sections/img']);
  const { items } = await call('GET', '/api/projects/p1/deleted');
  assert.equal(items[0].replaced, true);
  await restore(items[0].id);
  assert.deepEqual(await readFile(path.join(root, 'sections/img/x (restored).png')), image);
});
