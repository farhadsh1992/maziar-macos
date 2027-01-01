import path from 'path';
import { promises as fs } from 'fs';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { Awareness } from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { ensureDir, readJson, writeJson } from '../../utils/fsUtils.js';
import { COLLAB_FLUSH_DEBOUNCE_MS } from '../../config/constants.js';
import { recordEdit } from '../historyService.js';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

const docs = new Map();

function readAwarenessClients(update) {
  try {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const clients = [];
    for (let i = 0; i < count; i += 1) {
      const clientId = decoding.readVarUint(decoder);
      decoding.readVarUint(decoder);
      decoding.readVarString(decoder);
      clients.push(clientId);
    }
    return clients;
  } catch {
    return [];
  }
}

function sendMessage(conn, payload) {
  if (conn.socket.readyState !== 1) return;
  conn.socket.send(payload);
}

function broadcast(doc, payload, origin) {
  for (const conn of doc.conns) {
    if (origin && conn === origin) continue;
    sendMessage(conn, payload);
  }
}

async function flushDoc(doc) {
  if (doc.removed) return;
  const text = doc.text.toString();
  await ensureDir(path.dirname(doc.absPath));
  let before = null;
  try { before = await fs.readFile(doc.absPath, 'utf8'); } catch { /* new */ }
  await fs.writeFile(doc.absPath, text, 'utf8');
  // History: the people who typed since the last write.
  const authors = [...doc.pendingAuthors.values()];
  doc.pendingAuthors.clear();
  if (authors.length && before !== text && doc.metaPath) {
    const name = [...new Set(authors.map((a) => a.name))].sort().join(' & ');
    const kind = authors.every((a) => a.kind === 'owner') ? 'owner' : 'guest';
    recordEdit(path.dirname(doc.metaPath), doc.filePath, before, text, { name, kind });
  }
  if (doc.metaPath) {
    try {
      const meta = await readJson(doc.metaPath);
      const next = { ...meta, updatedAt: new Date().toISOString() };
      await writeJson(doc.metaPath, next);
    } catch {
      // ignore
    }
  }
}

function scheduleFlush(doc) {
  if (doc.flushTimer || doc.removed) return;
  doc.flushTimer = setTimeout(async () => {
    doc.flushTimer = null;
    try {
      await flushDoc(doc);
    } catch (err) {
      doc.lastError = String(err);
    }
  }, COLLAB_FLUSH_DEBOUNCE_MS);
}

function registerDocHandlers(doc) {
  doc.ydoc.on('update', (update, origin) => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    broadcast(doc, encoding.toUint8Array(encoder), origin);
    if (origin !== 'disk') scheduleFlush(doc);
  });

  doc.awareness.on('update', ({ added, updated, removed }, origin) => {
    const update = awarenessProtocol.encodeAwarenessUpdate(
      doc.awareness,
      added.concat(updated).concat(removed)
    );
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(encoder, update);
    broadcast(doc, encoding.toUint8Array(encoder), origin);
  });
}

export async function getOrCreateDoc({ key, absPath, metaPath, filePath = '' }) {
  let doc = docs.get(key);
  if (doc) {
    if (doc.conns.size === 0 && !doc.flushTimer) await reloadDocFromDisk(key);
    return doc;
  }
  const ydoc = new Y.Doc();
  const awareness = new Awareness(ydoc);
  const text = ydoc.getText('content');
  let content = '';
  try {
    content = await fs.readFile(absPath, 'utf8');
  } catch {
    content = '';
  }
  // Someone else opened the same file while it was being read: everyone must share one document.
  if (docs.has(key)) { ydoc.destroy(); return docs.get(key); }
  if (text.length === 0 && content) {
    text.insert(0, content);
  }
  doc = {
    key,
    absPath,
    metaPath,
    ydoc,
    awareness,
    text,
    filePath: filePath || key.slice(key.indexOf(':') + 1),
    pendingAuthors: new Map(),
    conns: new Set(),
    flushTimer: null,
    lastError: null,
    cleanupTimer: null
  };
  registerDocHandlers(doc);
  docs.set(key, doc);
  return doc;
}

/** Keeps what an editor sends while its file is still being read; without this its first message ("send me the text")
 *  was lost and the editor stayed empty. `setupConnection` then handles the kept messages in order. */
export function holdMessages(socket) {
  const held = [];
  const keep = (data) => { if (held.length < 200) held.push(data); };
  socket.on('message', keep);
  return () => { socket.off('message', keep); return held; };
}

/** who: { author: { name, kind }, inviteId?, readOnly?, canWrite? } */
export function setupConnection(doc, socket, who = {}, early = []) {
  const conn = { socket, awarenessClientIds: new Set(), author: who.author || null, inviteId: who.inviteId || null, readOnly: Boolean(who.readOnly) };
  doc.conns.add(conn);
  if (doc.cleanupTimer) {
    clearTimeout(doc.cleanupTimer);
    doc.cleanupTimer = null;
  }

  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc.ydoc);
  sendMessage(conn, encoding.toUint8Array(encoder));

  if (doc.awareness.getStates().size > 0) {
    const awarenessUpdate = awarenessProtocol.encodeAwarenessUpdate(
      doc.awareness,
      Array.from(doc.awareness.getStates().keys())
    );
    const awarenessEncoder = encoding.createEncoder();
    encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(awarenessEncoder, awarenessUpdate);
    sendMessage(conn, encoding.toUint8Array(awarenessEncoder));
  }

  const onMessage = (data) => {
    const buffer = data instanceof Buffer ? data : Buffer.from(data);
    const decoder = decoding.createDecoder(buffer);
    const messageType = decoding.readVarUint(decoder);
    if (messageType === MESSAGE_SYNC) {
      // View-only people may ask for the document (step 1) but their changes (step 2 / updates) are dropped.
      if (conn.readOnly || (who.canWrite && !who.canWrite())) {
        const peek = decoding.createDecoder(buffer);
        decoding.readVarUint(peek);
        if (decoding.readVarUint(peek) !== syncProtocol.messageYjsSyncStep1) return;
      } else if (conn.author) {
        doc.pendingAuthors.set(conn.author.name + '|' + conn.author.kind, conn.author);
      }
      const replyEncoder = encoding.createEncoder();
      encoding.writeVarUint(replyEncoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, replyEncoder, doc.ydoc, conn);
      if (encoding.length(replyEncoder) > 1) {
        sendMessage(conn, encoding.toUint8Array(replyEncoder));
      }
      return;
    }
    if (messageType === MESSAGE_AWARENESS) {
      const update = decoding.readVarUint8Array(decoder);
      const clients = readAwarenessClients(update);
      clients.forEach((id) => conn.awarenessClientIds.add(id));
      awarenessProtocol.applyAwarenessUpdate(doc.awareness, update, conn);
    }
  };
  socket.on('message', onMessage);
  early.forEach(onMessage);

  socket.on('close', () => {
    doc.conns.delete(conn);
    if (conn.awarenessClientIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(doc.awareness, Array.from(conn.awarenessClientIds), conn);
    }
    if (doc.conns.size === 0) {
      doc.cleanupTimer = setTimeout(() => {
        if (docs.get(doc.key) === doc) docs.delete(doc.key);
      }, 60_000);
    }
  });

  socket.on('error', () => {
    // ignore
  });
}

export function getDocDiagnostics(key) {
  const doc = docs.get(key);
  if (!doc) return null;
  return {
    conns: doc.conns.size,
    lastError: doc.lastError
  };
}

export async function flushDocNow(key) {
  const doc = docs.get(key);
  if (!doc) return;
  await flushDoc(doc);
}

/** Closes every live editor connection opened with this invite (used when access is removed). */
export function disconnectInvite(inviteId) {
  for (const doc of docs.values()) {
    for (const conn of doc.conns) {
      if (conn.inviteId === inviteId) {
        try { conn.socket.close(4401, 'Access removed'); } catch { /* gone */ }
      }
    }
  }
}

/** Before a file or folder goes to the Trash: writes unsaved typing, then lets go of its live documents, so an editor
 *  that still has one open doesn't write the file back. Opening the file again later starts from the disk. */
export async function discardDocs(absPath) {
  for (const doc of [...docs.values()]) {
    if (doc.absPath !== absPath && !doc.absPath.startsWith(absPath + path.sep)) continue;
    if (doc.flushTimer) {
      clearTimeout(doc.flushTimer);
      doc.flushTimer = null;
      await flushDoc(doc);
    }
    doc.removed = true;
    if (docs.get(doc.key) === doc) docs.delete(doc.key);
  }
}

/** After a file was changed on disk behind the live document's back (e.g. a restore), load it in. */
export async function reloadDocFromDisk(key) {
  const doc = docs.get(key);
  if (!doc) return;
  let content = '';
  try { content = await fs.readFile(doc.absPath, 'utf8'); } catch { return; }
  if (doc.text.toString() === content) return;
  doc.ydoc.transact(() => {
    doc.text.delete(0, doc.text.length);
    doc.text.insert(0, content);
  }, 'disk');
}
