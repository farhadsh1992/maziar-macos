import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { getOrCreateDoc, holdMessages, setupConnection } from '../src/services/collab/docStore.js';

test('an editor that asks for the text while the file is being read still gets it, once', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'numenor-collab-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const absPath = path.join(dir, 'main.tex');
  await writeFile(absPath, 'Hello');
  const mine = new Y.Doc();
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1,
    send(data) {
      const decoder = decoding.createDecoder(data);
      if (decoding.readVarUint(decoder) === 0) sync.readSyncMessage(decoder, encoding.createEncoder(), mine, 'server');
    }
  });
  const release = holdMessages(socket);
  const ask = encoding.createEncoder();
  encoding.writeVarUint(ask, 0);
  sync.writeSyncStep1(ask, mine);
  const opening = [1, 2].map(() => getOrCreateDoc({ key: 'p:main.tex', absPath }));
  socket.emit('message', Buffer.from(encoding.toUint8Array(ask)));
  const [doc, second] = await Promise.all(opening);
  assert.equal(doc, second, 'two people opening at once share one document');
  t.after(() => doc.ydoc.destroy());
  setupConnection(doc, socket, {}, release());
  assert.equal(mine.getText('content').toString(), 'Hello');
});
