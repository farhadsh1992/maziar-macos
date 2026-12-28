// OO-shee conversations, one list per project, kept on this computer (STATE_DIR/ooshee/conversations/<project>.json).
// The editor window and the PDF window read the same list, so both show the same conversation; each window also
// tells the other over a BroadcastChannel when it changed (app/ooshee/bridge.ts syncPanels).
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { STATE_DIR } from '../../config/constants.js';

const DIR = path.join(STATE_DIR, 'ooshee', 'conversations');
const MAX_CONVERSATIONS = 60;
const MAX_MESSAGES = 300;
const queues = new Map();

const fileFor = (projectId) => {
  if (!/^[\w-]{1,80}$/.test(projectId)) throw new Error('Invalid project id.');
  return path.join(DIR, `${projectId}.json`);
};

async function load(projectId) {
  return fs.readFile(fileFor(projectId), 'utf8').then(JSON.parse).then((list) => (Array.isArray(list) ? list : [])).catch(() => []);
}

/** Runs `change(list)` for a project with no other change in between, then saves. */
function mutate(projectId, change) {
  const previous = queues.get(projectId) || Promise.resolve();
  const next = previous.then(async () => {
    const list = await load(projectId);
    const result = await change(list);
    list.sort((a, b) => b.updated.localeCompare(a.updated));
    list.splice(MAX_CONVERSATIONS);
    await fs.mkdir(DIR, { recursive: true });
    const temporary = `${fileFor(projectId)}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(list));
    await fs.rename(temporary, fileFor(projectId));
    return result;
  });
  queues.set(projectId, next.catch(() => {}));
  return next;
}

export async function listConversations(projectId) {
  return (await load(projectId)).map(({ messages, ...rest }) => ({ ...rest, count: messages.length }));
}

export async function getConversation(projectId, id) {
  return (await load(projectId)).find((item) => item.id === id) || null;
}

export function createConversation(projectId, title = 'New conversation') {
  return mutate(projectId, (list) => {
    const now = new Date().toISOString();
    const conversation = { id: randomUUID(), title: String(title).slice(0, 120), created: now, updated: now, messages: [] };
    list.unshift(conversation);
    return conversation;
  });
}

/** Adds messages ({ role, content, meta? }) to a conversation (created when `id` is missing). Returns the conversation. */
export function appendMessages(projectId, id, messages) {
  return mutate(projectId, (list) => {
    let conversation = list.find((item) => item.id === id);
    const now = new Date().toISOString();
    if (!conversation) {
      const first = messages.find((message) => message.role === 'user')?.content || 'Conversation';
      conversation = { id: id && /^[0-9a-f-]{36}$/.test(id) ? id : randomUUID(), title: first.replace(/\s+/g, ' ').slice(0, 80), created: now, updated: now, messages: [] };
      list.unshift(conversation);
    }
    // A new chat is named after its first question, so it can be found in the history.
    if (!conversation.messages.length && (!conversation.title || conversation.title === 'New conversation')) {
      const first = messages.find((message) => message.role === 'user')?.content || '';
      conversation.title = first.replace(/\s+/g, ' ').trim().slice(0, 80) || conversation.title;
    }
    for (const message of messages) {
      conversation.messages.push({ id: randomUUID(), at: now, role: message.role === 'assistant' ? 'assistant' : 'user', content: String(message.content ?? '').slice(0, 200000), meta: message.meta || {} });
    }
    conversation.messages.splice(0, Math.max(0, conversation.messages.length - MAX_MESSAGES));
    conversation.updated = now;
    return conversation;
  });
}

/** Updates the meta of one message (e.g. a proposal's status after approval). */
export function updateMessageMeta(projectId, id, messageId, patch) {
  return mutate(projectId, (list) => {
    const message = list.find((item) => item.id === id)?.messages.find((item) => item.id === messageId);
    if (message) message.meta = { ...message.meta, ...patch };
    return message || null;
  });
}

export function renameConversation(projectId, id, title) {
  return mutate(projectId, (list) => {
    const conversation = list.find((item) => item.id === id);
    if (conversation) conversation.title = String(title).slice(0, 120) || conversation.title;
    return conversation || null;
  });
}

export function deleteConversation(projectId, id) {
  return mutate(projectId, (list) => {
    const index = list.findIndex((item) => item.id === id);
    if (index >= 0) list.splice(index, 1);
    return index >= 0;
  });
}
