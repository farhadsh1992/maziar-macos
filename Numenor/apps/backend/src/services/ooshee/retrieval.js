// Hybrid retrieval for OO-shee (project files, the LaTeX knowledge base, the compiled PDF). Several rankings, fused
// with Reciprocal Rank Fusion:
//   sparse   BM25 over stemmed words (same stemmer as Help, services/help/helpIndex.js)
//   vector   cosine similarity of a local hashed TF-IDF embedding (stemmed words, word pairs, letter trigrams) — always on
//   dense    cosine similarity of real embedding vectors, when an embedding endpoint is set (Settings → OO-shee →
//            Adaptive RAG), e.g. Ollama's nomic-embed-text; computed once per chunk text and cached
//   exact    exact matches of LaTeX tokens, labels, citation keys and quoted phrases in the question
//   structure  heading / label / file-name matches (a question naming "the methodology section" or "eq:attention")
// Metadata filters (file, kind) narrow the candidates before ranking. Everything runs in this process; nothing is sent
// anywhere unless a dense endpoint is configured.
import { createHash } from 'node:crypto';
import { stem, words } from '../help/helpIndex.js';

const DIMENSIONS = 1024;
const K1 = 1.2;
const B = 0.75;
const RRF = 60;

function fnv(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Stemmed words of a text (LaTeX commands kept as their own tokens, e.g. "\frac"). */
export function tokens(text) {
  const plain = String(text || '').replace(/\\([a-zA-Z]+)/g, ' cmd$1 ');
  return words(plain).map(stem).filter(Boolean);
}

function features(text) {
  const list = tokens(text);
  const map = new Map();
  const add = (key, weight) => map.set(key, (map.get(key) || 0) + weight);
  for (let i = 0; i < list.length; i++) {
    add(`w:${list[i]}`, 1);
    if (i + 1 < list.length) add(`p:${list[i]} ${list[i + 1]}`, 0.6);
    const padded = `#${list[i]}#`;
    for (let j = 0; j + 3 <= padded.length; j++) add(`t:${padded.slice(j, j + 3)}`, 0.25);
  }
  return map;
}

function hashedVector(featureMap) {
  const vector = new Float32Array(DIMENSIONS);
  for (const [key, weight] of featureMap) {
    const hash = fnv(key);
    vector[hash % DIMENSIONS] += (hash & 0x80000000 ? -1 : 1) * (1 + Math.log(weight));
  }
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < DIMENSIONS; i++) vector[i] /= norm;
  return vector;
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / ((Math.sqrt(na) * Math.sqrt(nb)) || 1);
}

export const digest = (text) => createHash('sha1').update(text).digest('hex');

/** Exact tokens worth matching literally: \commands, label/cite-like keys (with : or -), quoted phrases. */
export function exactTerms(query) {
  const terms = new Set();
  for (const match of String(query).matchAll(/"([^"]{3,80})"|“([^”]{3,80})”/g)) terms.add((match[1] || match[2]).toLowerCase());
  for (const match of String(query).matchAll(/\\[a-zA-Z]+/g)) terms.add(match[0]);
  for (const match of String(query).matchAll(/\b[a-zA-Z]+[:_-][\w:.-]+\b/g)) terms.add(match[0].toLowerCase());
  for (const match of String(query).matchAll(/\b[A-Z][A-Za-z]*[A-Z][A-Za-z]*\b/g)) terms.add(match[0].toLowerCase()); // LoRA, QLoRA, BERT
  return [...terms];
}

/**
 * An in-memory hybrid index of chunks { id, text, title?, meta: { file, kind, line, … } }.
 * `replace(file, chunks)` swaps one file's chunks (incremental indexing); statistics are recomputed lazily.
 */
export class HybridIndex {
  constructor() {
    this.byFile = new Map();
    this.dirty = true;
    this.dense = new Map(); // chunk digest → embedding
  }

  replace(file, chunks) {
    const prepared = chunks.map((chunk) => {
      const list = tokens(`${chunk.title || ''} ${chunk.text}`);
      const tf = new Map();
      for (const token of list) tf.set(token, (tf.get(token) || 0) + 1);
      return { ...chunk, digest: digest(chunk.text), tf, length: list.length, vector: hashedVector(features(`${chunk.title || ''}\n${chunk.text}`)), lower: chunk.text.toLowerCase() };
    });
    if (prepared.length) this.byFile.set(file, prepared); else this.byFile.delete(file);
    this.dirty = true;
  }

  remove(file) {
    this.byFile.delete(file);
    this.dirty = true;
  }

  get chunks() {
    if (this.dirty) {
      this.all = [...this.byFile.values()].flat();
      this.df = new Map();
      let total = 0;
      for (const chunk of this.all) {
        total += chunk.length;
        for (const token of chunk.tf.keys()) this.df.set(token, (this.df.get(token) || 0) + 1);
      }
      this.avg = this.all.length ? total / this.all.length : 1;
      this.dirty = false;
    }
    return this.all;
  }

  /** Real embeddings for the chunks that have none yet (`embed(texts) → vectors`), cached by text digest. */
  async embedMissing(embed, signal) {
    const missing = this.chunks.filter((chunk) => !this.dense.has(chunk.digest));
    for (let i = 0; i < missing.length; i += 32) {
      if (signal?.aborted) return;
      const batch = missing.slice(i, i + 32);
      const vectors = await embed(batch.map((chunk) => `${chunk.title || ''}\n${chunk.text}`.slice(0, 4000)), signal);
      batch.forEach((chunk, index) => { if (vectors[index]) this.dense.set(chunk.digest, vectors[index]); });
    }
  }

  /**
   * The best chunks for `query`: [{ ...chunk, score, why }]. Options: limit, filter(chunk) → bool, queryVector
   * (a dense embedding of the query, when available), boostFiles (files to favour, e.g. the open file).
   */
  search(query, { limit = 8, filter, queryVector, boostFiles = [] } = {}) {
    const candidates = this.chunks.filter((chunk) => !filter || filter(chunk));
    if (!candidates.length || !String(query).trim()) return [];
    const rankings = [];
    const qTokens = [...new Set(tokens(query))];
    const N = this.all.length;

    // BM25
    const bm25 = candidates.map((chunk) => {
      let score = 0;
      for (const token of qTokens) {
        const tf = chunk.tf.get(token);
        if (!tf) continue;
        const df = this.df.get(token) || 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += idf * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * chunk.length / this.avg));
      }
      return { chunk, score };
    }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
    rankings.push({ name: 'bm25', list: bm25 });

    // Local hashed vectors
    const qv = hashedVector(features(query));
    rankings.push({ name: 'vector', list: candidates.map((chunk) => ({ chunk, score: cosine(qv, chunk.vector) })).filter((item) => item.score > 0.05).sort((a, b) => b.score - a.score).slice(0, 60) });

    // Dense embeddings
    if (queryVector) {
      rankings.push({
        name: 'dense',
        list: candidates.filter((chunk) => this.dense.has(chunk.digest))
          .map((chunk) => ({ chunk, score: cosine(queryVector, this.dense.get(chunk.digest)) })).sort((a, b) => b.score - a.score).slice(0, 60)
      });
    }

    // Exact terms
    const exact = exactTerms(query);
    if (exact.length) {
      rankings.push({
        name: 'exact',
        list: candidates.map((chunk) => ({ chunk, score: exact.reduce((sum, term) => sum + (chunk.lower.includes(term.toLowerCase()) ? 1 : 0), 0) }))
          .filter((item) => item.score > 0).sort((a, b) => b.score - a.score)
      });
    }

    // Structure: headings, labels, file names
    const lowerQuery = String(query).toLowerCase();
    const structural = candidates.map((chunk) => {
      let score = 0;
      const heading = String(chunk.meta?.section || chunk.title || '').toLowerCase();
      if (heading && heading.length > 3 && lowerQuery.includes(heading)) score += 2;
      for (const label of chunk.meta?.labels || []) if (lowerQuery.includes(label.toLowerCase())) score += 3;
      for (const key of chunk.meta?.keys || []) if (lowerQuery.includes(key.toLowerCase())) score += 3;
      const base = String(chunk.meta?.file || '').toLowerCase().replace(/\.[a-z]+$/, '').split('/').pop();
      if (base && base.length > 2 && lowerQuery.includes(base)) score += 1;
      if (boostFiles.includes(chunk.meta?.file)) score += 0.5;
      return { chunk, score };
    }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
    if (structural.length) rankings.push({ name: 'structure', list: structural });

    const fused = new Map();
    for (const { name, list } of rankings) {
      list.forEach(({ chunk }, rank) => {
        const entry = fused.get(chunk.id) || { chunk, score: 0, why: [] };
        entry.score += 1 / (RRF + rank + 1);
        if (rank < 10) entry.why.push(name);
        fused.set(chunk.id, entry);
      });
    }
    return [...fused.values()].sort((a, b) => b.score - a.score).slice(0, limit)
      .map(({ chunk, score, why }) => ({ id: chunk.id, text: chunk.text, title: chunk.title, meta: chunk.meta, score, why }));
  }
}

/** A client for an OpenAI-compatible /embeddings endpoint (Ollama, LM Studio, OpenAI …): texts → vectors. */
export function embeddingClient({ endpoint, model, key }) {
  const base = /\/v\d+$/.test(endpoint) ? endpoint : `${endpoint}/v1`;
  return async (input, signal) => {
    const response = await fetch(`${base}/embeddings`, {
      method: 'POST', signal, redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model, input })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`The embedding endpoint returned HTTP ${response.status}.`);
    return (data.data || []).sort((a, b) => a.index - b.index).map((item) => Float32Array.from(item.embedding || []));
  };
}
