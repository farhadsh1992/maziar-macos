// OO-shee's API keys (Claude API, custom endpoints, embeddings, web search) in the macOS Keychain.
//
// They go through the same NumenorAI helper as the AI & Models keys (services/ai/native.js). That helper only accepts
// the credential "providers" openai / gemini / ollama, and Maziar bundles its own copy that is updated only when Maziar
// itself is rebuilt — while Numenor updates itself from GitHub. So OO-shee does not need a new helper: each key is
// stored under the "openai" account with its own scope, a SHA-256 of "ooshee:<name>", which can't collide with the
// endpoint hashes AI & Models uses. Keys never leave this module except in the Authorization header of a request.
import { createHash } from 'node:crypto';
import { nativeAI } from '../ai/native.js';

const scope = (name) => createHash('sha256').update(`ooshee:${name}`).digest('hex');
const memory = new Map(); // a non-macOS fallback for the running process only (never written to disk)

export async function readKey(name, signal) {
  if (process.platform !== 'darwin') return memory.get(name) || '';
  try {
    return String(await nativeAI({ action: 'key-read', provider: 'openai', scope: scope(name) }, signal) || '');
  } catch (error) {
    throw new Error(`Could not read the key from the Keychain: ${error.message}`);
  }
}

/** Saves a key (an empty value removes it). */
export async function writeKey(name, value) {
  const clean = String(value ?? '').trim();
  if (clean.length > 4000) throw new Error('That key is too long.');
  if (process.platform !== 'darwin') {
    if (clean) memory.set(name, clean); else memory.delete(name);
    return;
  }
  await nativeAI({ action: 'key-write', provider: 'openai', scope: scope(name), value: clean });
}
