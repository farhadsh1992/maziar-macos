// Numenor Help: the help pages (docs/help/*.md, the README feature list, the MAX Agentic guides) split into
// sections and kept in a SQLite index, searched with hybrid retrieval:
//   1. keywords — SQLite FTS5 full-text search ranked by BM25 (porter stemming), and
//   2. vectors  — a local embedding of every section (hashed TF-IDF of stemmed words, word pairs and letter
//                 trigrams, so different word forms and typos still match), compared by cosine similarity,
// fused with Reciprocal Rank Fusion. Questions are answered by the model chosen for the "help" task, from the
// best sections only (services/help/helpAsk.js).
//
// The index rebuilds by itself whenever a source file changes (checked at most every few seconds), so a new
// help page or an updated README shows up in Help without a restart. Without node:sqlite (Node.js < 22) the
// same index lives in memory and BM25 is computed here.
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, STATE_DIR } from '../../config/constants.js';

const INDEX_VERSION = 3;
const DIMENSIONS = 1024;
const HELP_DIR = path.join(REPO_ROOT, 'docs', 'help');
const EXTRA_SOURCES = ['docs/MAX-Agentic.md', 'docs/MAX-Agentic-Remote-Setup.md'];
const DB_FILE = path.join(STATE_DIR, 'help-index.sqlite');
const MAX_CHUNK = 1800;

// ── Text processing ─────────────────────────────────────────────────────────────────────────────────────────
const STOP = new Set(('a an and are as at be but by can do does for from has have how i if in into is it its me my of on ' +
  'or so than that the their them then there these this to was we what when where which who why will with you your ' +
  'not no yes should would could please want need get use using used').split(' '));

// Help-vocabulary synonyms: a question in other words still finds the right section.
const SYNONYM_GROUPS = [
  ['ai', 'llm', 'model', 'gpt', 'chatgpt', 'assistant', 'provider'],
  ['share', 'invite', 'collaborate', 'collaborator', 'colleague', 'coauthor', 'guest'],
  ['delete', 'remove', 'trash', 'erase'],
  ['restore', 'recover', 'undo', 'history', 'version', 'revert'],
  ['copy', 'backup', 'sync', 'mirror', 'drive', 'onedrive', 'dropbox', 'icloud', 'sharepoint'],
  ['upload', 'attach', 'import', 'drop', 'drag'],
  ['save', 'store', 'location', 'folder', 'path', 'disk'],
  ['automatic', 'automatically', 'auto', 'itself'],
  ['error', 'problem', 'fail', 'warning', 'broken', 'crash', 'issue', 'bug'],
  ['shortcut', 'keyboard', 'key', 'hotkey', 'keybinding'],
  ['compile', 'build', 'render', 'pdflatex', 'xelatex', 'lualatex', 'latexmk', 'tectonic'],
  ['pdf', 'preview', 'output'],
  ['label', 'ref', 'reference', 'cross'],
  ['cite', 'citation', 'bibliography', 'bibtex', 'bib', 'reference'],
  ['spell', 'spelling', 'typo', 'misspell', 'grammar', 'dictionary'],
  ['rewrite', 'paraphrase', 'polish', 'improve', 'rephrase', 'edit'],
  ['theme', 'dark', 'light', 'colour', 'color', 'style', 'appearance'],
  ['outline', 'structure', 'toc', 'contents', 'navigate', 'headings'],
  ['setting', 'settings', 'preference', 'option', 'configure', 'configuration', 'setup'],
  ['image', 'picture', 'figure', 'photo', 'screenshot', 'graphic'],
  ['video', 'movie', 'clip'],
  ['table', 'csv', 'spreadsheet', 'excel', 'tsv'],
  ['cli', 'claude', 'codex', 'gemini', 'muse', 'terminal', 'command'],
  ['install', 'setup', 'download', 'requirement'],
  ['update', 'upgrade', 'newer', 'version'],
  ['translate', 'translation', 'language'],
  ['search', 'find', 'replace', 'lookup']
];

/** Very small English stemmer: enough to join plural/verb forms (labels/labelled/labeling → label). */
export function stem(word) {
  let w = word;
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) w = w.slice(0, -1);
  if (w.endsWith('ically') && w.length > 8) w = w.slice(0, -4);
  else if (w.endsWith('ical') && w.length > 6) w = w.slice(0, -2);
  for (const suffix of ['ingly', 'edly', 'ation', 'ings', 'ing', 'ed', 'ly', 'er']) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) { w = w.slice(0, -suffix.length); break; }
  }
  if (w.endsWith('e') && w.length > 3) w = w.slice(0, -1);
  // Always drop a doubled last letter (except ss), so install / installing and label / labelled meet.
  if (/([^s])\1$/.test(w)) w = w.slice(0, -1);
  return w;
}

const SYNONYMS = new Map();
for (const group of SYNONYM_GROUPS) {
  const stems = group.map(stem);
  for (const word of stems) SYNONYMS.set(word, [...new Set([...(SYNONYMS.get(word) ?? []), ...stems.filter((other) => other !== word)])]);
}

/** Lowercase words (LaTeX commands keep their name: \label → label), accents removed. */
export function words(text) {
  return String(text ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? [];
}

function terms(text) {
  return words(text).filter((word) => !STOP.has(word) && word.length > 1).map(stem);
}

function fnv(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Weighted features of a text: stemmed words, word pairs and letter trigrams. */
function features(text, { expand = false } = {}) {
  const found = new Map();
  const add = (feature, weight) => found.set(feature, (found.get(feature) ?? 0) + weight);
  const list = terms(text);
  list.forEach((term, index) => {
    add(`w:${term}`, 1);
    if (index > 0) add(`b:${list[index - 1]}_${term}`, 0.5);
    const padded = `#${term}#`;
    for (let start = 0; start + 3 <= padded.length; start++) add(`c:${padded.slice(start, start + 3)}`, 0.25);
    if (expand) for (const synonym of SYNONYMS.get(term) ?? []) add(`w:${synonym}`, 0.45);
  });
  return found;
}

function vectorOf(featureMap, idf, defaultIdf) {
  const vector = new Float32Array(DIMENSIONS);
  for (const [feature, count] of featureMap) {
    const hash = fnv(feature);
    const weight = (1 + Math.log(count)) * (idf.get(feature) ?? defaultIdf);
    vector[hash % DIMENSIONS] += hash & 0x80000000 ? -weight : weight;
  }
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  for (let index = 0; index < DIMENSIONS; index++) vector[index] /= norm;
  return vector;
}

function cosine(a, b) {
  let sum = 0;
  for (let index = 0; index < DIMENSIONS; index++) sum += a[index] * b[index];
  return sum;
}

export function slug(text) {
  return words(text).join('-').slice(0, 80) || 'section';
}

// ── Sources → articles → sections ───────────────────────────────────────────────────────────────────────────
async function readSources() {
  const sources = [];
  let names = [];
  try { names = (await fs.readdir(HELP_DIR)).filter((name) => name.endsWith('.md') && name !== '00-README.md').sort(); } catch {}
  for (const name of names) sources.push({ kind: 'page', file: `docs/help/${name}`, text: await fs.readFile(path.join(HELP_DIR, name), 'utf8') });
  try { sources.push({ kind: 'readme', file: 'README.md', text: await fs.readFile(path.join(REPO_ROOT, 'README.md'), 'utf8') }); } catch {}
  for (const file of EXTRA_SOURCES) {
    try { sources.push({ kind: 'guide', file, text: await fs.readFile(path.join(REPO_ROOT, file), 'utf8') }); } catch {}
  }
  return sources;
}

function sourcesDigest(sources) {
  const hash = createHash('sha256').update(`v${INDEX_VERSION}`);
  for (const source of sources) hash.update(`\0${source.file}\0${source.text}`);
  return hash.digest('hex');
}

/** Splits markdown at `##` headings (`#` = the page title). */
function splitSections(markdown) {
  const lines = markdown.replace(/<!--[\s\S]*?-->/g, '').split('\n');
  let title = '';
  let keywords = '';
  const sections = [];
  let current = { heading: '', lines: [] };
  let inFence = false;
  for (const line of lines) {
    if (/^```/.test(line)) inFence = !inFence;
    if (!inFence && /^# /.test(line) && !title) { title = line.slice(2).trim(); continue; }
    if (!inFence && /^Keywords:/i.test(line) && !keywords) { keywords = line.replace(/^Keywords:\s*/i, '').trim(); continue; }
    if (!inFence && /^## /.test(line)) {
      sections.push(current);
      current = { heading: line.slice(3).trim(), lines: [] };
      continue;
    }
    current.lines.push(line);
  }
  sections.push(current);
  return {
    title,
    keywords,
    sections: sections.map((section) => ({ heading: section.heading, text: section.lines.join('\n').trim() }))
      .filter((section) => section.text)
  };
}

/** The README: its feature bullets (one section each) and the Requirements / Run / Configuration parts. */
function readmeArticle(markdown) {
  const start = markdown.indexOf('## What it does');
  const end = markdown.indexOf('## Project layout');
  const body = markdown.slice(start < 0 ? 0 : start, end < 0 ? undefined : end);
  const parsed = splitSections(body);
  const sections = [];
  for (const section of parsed.sections) {
    if (section.heading !== 'What it does') { sections.push(section); continue; }
    const bullets = section.text.split(/\n(?=- \*\*)/);
    for (const bullet of bullets) {
      const name = bullet.match(/^- \*\*(.+?)\*\*/)?.[1]?.replace(/[`*]/g, '');
      if (name) sections.push({ heading: name, text: bullet.trim() });
    }
  }
  return { id: 'feature-list', title: 'All features (summary)', keywords: '', markdown: body.trim(), sections };
}

async function buildArticles(sources) {
  const articles = [];
  for (const source of sources) {
    if (source.kind === 'readme') { articles.push({ ...readmeArticle(source.text), file: source.file }); continue; }
    const parsed = splitSections(source.text);
    const id = path.basename(source.file, '.md').replace(/^\d+-/, '').toLowerCase();
    articles.push({
      id, file: source.file, title: parsed.title || id, keywords: parsed.keywords,
      markdown: source.text.replace(/<!--[\s\S]*?-->/g, '').replace(/^Keywords:.*$/im, '').trim(),
      sections: parsed.sections
    });
  }
  return articles;
}

function chunksOf(articles) {
  const chunks = [];
  for (const article of articles) {
    for (const section of article.sections) {
      const heading = section.heading || article.title;
      const parts = [];
      let part = '';
      for (const paragraph of section.text.split(/\n{2,}/)) {
        if (part && part.length + paragraph.length > MAX_CHUNK) { parts.push(part); part = ''; }
        part = part ? `${part}\n\n${paragraph}` : paragraph;
      }
      if (part) parts.push(part);
      parts.forEach((text, index) => chunks.push({
        article: article.id, page: article.title, section: parts.length > 1 ? `${heading} (${index + 1})` : heading,
        anchor: slug(heading), keywords: article.keywords, text
      }));
    }
  }
  return chunks;
}

// ── The index ───────────────────────────────────────────────────────────────────────────────────────────────
let sqliteModule;
async function sqlite() {
  if (sqliteModule === undefined) {
    try { sqliteModule = await import('node:sqlite'); } catch { sqliteModule = null; }
  }
  return sqliteModule;
}

let index; // { digest, articles, chunks, vectors, idf, defaultIdf, db, bm25 (memory fallback) }
let checkedAt = 0;
let building;

function documentFrequencies(chunks) {
  const df = new Map();
  for (const chunk of chunks) {
    for (const feature of features(`${chunk.page} ${chunk.section} ${chunk.section} ${chunk.keywords} ${chunk.text}`).keys()) {
      df.set(feature, (df.get(feature) ?? 0) + 1);
    }
  }
  const idf = new Map();
  for (const [feature, count] of df) idf.set(feature, Math.log((chunks.length + 1) / (count + 0.5)));
  return { idf, defaultIdf: Math.log((chunks.length + 1) / 0.5) };
}

function chunkFeatures(chunk) {
  return features(`${chunk.page} ${chunk.section} ${chunk.section} ${chunk.keywords} ${chunk.text}`);
}

async function openDatabase(digest, chunks, idf) {
  const module = await sqlite();
  if (!module) return null;
  try {
    await fs.mkdir(path.dirname(DB_FILE), { recursive: true });
    const db = new module.DatabaseSync(DB_FILE);
    db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`);
    const stored = db.prepare('SELECT value FROM meta WHERE key = ?').get('digest')?.value;
    if (stored === digest) return db;
    db.exec(`
      DROP TABLE IF EXISTS chunks_fts; DROP TABLE IF EXISTS chunks; DROP TABLE IF EXISTS idf;
      CREATE TABLE chunks (id INTEGER PRIMARY KEY, article TEXT, page TEXT, section TEXT, anchor TEXT,
        keywords TEXT, text TEXT, vector BLOB);
      CREATE TABLE idf (feature TEXT PRIMARY KEY, idf REAL);
      CREATE VIRTUAL TABLE chunks_fts USING fts5(page, section, keywords, text, content='chunks', content_rowid='id',
        tokenize='porter unicode61 remove_diacritics 2');`);
    db.exec('BEGIN');
    const insert = db.prepare('INSERT INTO chunks (id, article, page, section, anchor, keywords, text, vector) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const insertFts = db.prepare('INSERT INTO chunks_fts (rowid, page, section, keywords, text) VALUES (?, ?, ?, ?, ?)');
    chunks.forEach((chunk, id) => {
      const vector = Buffer.from(chunk.vector.buffer, chunk.vector.byteOffset, chunk.vector.byteLength);
      insert.run(id, chunk.article, chunk.page, chunk.section, chunk.anchor, chunk.keywords, chunk.text, vector);
      insertFts.run(id, chunk.page, chunk.section, chunk.keywords, chunk.text);
    });
    const insertIdf = db.prepare('INSERT INTO idf (feature, idf) VALUES (?, ?)');
    for (const [feature, value] of idf) insertIdf.run(feature, value);
    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('digest', digest);
    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('built', new Date().toISOString());
    db.exec('COMMIT');
    return db;
  } catch (error) {
    console.warn(`[help] SQLite index unavailable, using memory: ${error.message}`);
    return null;
  }
}

async function build() {
  const sources = await readSources();
  const digest = sourcesDigest(sources);
  if (index?.digest === digest) return index;
  const articles = await buildArticles(sources);
  const chunks = chunksOf(articles);
  const { idf, defaultIdf } = documentFrequencies(chunks);
  for (const chunk of chunks) chunk.vector = vectorOf(chunkFeatures(chunk), idf, defaultIdf);
  // Memory BM25 (used when SQLite isn't available).
  const docs = chunks.map((chunk) => {
    const counts = new Map();
    const list = terms(`${chunk.page} ${chunk.section} ${chunk.section} ${chunk.section} ${chunk.keywords} ${chunk.text}`);
    for (const term of list) counts.set(term, (counts.get(term) ?? 0) + 1);
    return { counts, length: list.length };
  });
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / Math.max(1, docs.length);
  const df = new Map();
  for (const doc of docs) for (const term of doc.counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const previous = index?.db;
  const db = await openDatabase(digest, chunks, idf);
  if (previous && previous !== db) { try { previous.close(); } catch {} }
  index = { digest, articles, chunks, idf, defaultIdf, db, bm25: { docs, average, df } };
  return index;
}

/** The current index, rebuilt when a help source changed (checked at most every 3 seconds). */
export async function helpIndex() {
  if (index && Date.now() - checkedAt < 3000) return index;
  if (!building) {
    building = build().finally(() => { building = undefined; checkedAt = Date.now(); });
  }
  return building;
}

// ── Search ──────────────────────────────────────────────────────────────────────────────────────────────────
function queryWords(query, expand) {
  const base = [...new Set(words(query).filter((word) => !STOP.has(word) && word.length > 1))];
  if (!expand) return base;
  const expanded = new Set();
  for (const word of base) for (const synonym of SYNONYMS.get(stem(word)) ?? []) if (!base.includes(synonym)) expanded.add(synonym);
  return [...expanded];
}

/** BM25 ranking of `list` (words): SQLite FTS5, or the memory index. */
function keywordRanking(current, list) {
  if (!list.length) return [];
  if (current.db) {
    const match = list.map((word) => (word.length >= 4 ? `"${word}"*` : `"${word}"`)).join(' OR ');
    try {
      return current.db.prepare(`SELECT rowid AS id FROM chunks_fts WHERE chunks_fts MATCH ?
        ORDER BY bm25(chunks_fts, 4.0, 3.0, 1.5, 1.0) LIMIT 40`).all(match).map((row) => Number(row.id));
    } catch (error) {
      console.warn(`[help] FTS query failed: ${error.message}`);
    }
  }
  const { docs, average, df } = current.bm25;
  const queryTerms = [...new Set(list.map(stem))];
  const scores = docs.map((doc, id) => {
    let score = 0;
    for (const term of queryTerms) {
      const tf = doc.counts.get(term);
      if (!tf) continue;
      const idf = Math.log(1 + (docs.length - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
      score += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * doc.length / average));
    }
    return { id, score };
  });
  return scores.filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 40).map((item) => item.id);
}

/** Sections whose heading (or page title) contains the question's words: short, focused sections first. */
function headingRanking(current, query) {
  const wanted = new Set(terms(query));
  for (const term of [...wanted]) for (const synonym of SYNONYMS.get(term) ?? []) wanted.add(synonym);
  if (!wanted.size) return [];
  return current.chunks.map((chunk, id) => {
    const section = new Set(terms(chunk.section));
    const page = new Set(terms(chunk.page));
    let score = 0;
    for (const term of wanted) score += (section.has(term) ? 2 : 0) + (page.has(term) ? 0.5 : 0);
    return { id, score };
  }).filter((item) => item.score >= 2).sort((a, b) => b.score - a.score).slice(0, 30).map((item) => item.id);
}

function vectorRanking(current, query) {
  const vector = vectorOf(features(query, { expand: true }), current.idf, current.defaultIdf);
  return current.chunks.map((chunk, id) => ({ id, score: cosine(vector, chunk.vector) }))
    .filter((item) => item.score > 0.04)
    .sort((a, b) => b.score - a.score).slice(0, 40).map((item) => item.id);
}

/** Hybrid search: BM25 keyword ranking + vector ranking, fused with Reciprocal Rank Fusion. */
export async function searchHelp(query, limit = 8) {
  const current = await helpIndex();
  const text = String(query ?? '').slice(0, 1000);
  if (!text.trim()) return [];
  const fused = new Map();
  const add = (ranking, weight) => ranking.forEach((id, rank) => fused.set(id, (fused.get(id) ?? 0) + weight / (60 + rank + 1)));
  add(keywordRanking(current, queryWords(text, false)), 1);   // BM25, the question's own words
  add(keywordRanking(current, queryWords(text, true)), 0.35); // BM25, their synonyms
  add(vectorRanking(current, text), 1);                        // vector similarity
  add(headingRanking(current, text), 0.6);                     // words in the section heading
  // The README's feature list repeats the help pages in short: prefer the pages when both match.
  for (const [id, score] of fused) if (current.chunks[id].article === 'feature-list') fused.set(id, score * 0.85);
  return [...fused.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id, score]) => {
    const chunk = current.chunks[id];
    return { article: chunk.article, page: chunk.page, section: chunk.section, anchor: chunk.anchor, text: chunk.text, score };
  });
}

/** Share of the question's words that occur in the help at all (low = another language or unusual words). */
export async function knownWordShare(query) {
  const current = await helpIndex();
  const list = [...new Set(terms(query))];
  if (!list.length) return 1;
  return list.filter((term) => current.idf.has(`w:${term}`)).length / list.length;
}

export async function helpArticles() {
  const current = await helpIndex();
  return {
    storage: current.db ? 'sqlite' : 'memory',
    articles: current.articles.map(({ id, title, markdown, file }) => ({ id, title, markdown, file }))
  };
}
