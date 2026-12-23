// OO-shee's LaTeX knowledge base: documentation pages downloaded once, cached on this computer, split into sections
// and searched with the same hybrid retrieval as the project. Primary sources (Settings → OO-shee → Knowledge Base):
//   Wikibooks "LaTeX/Mathematics" — maths environments, symbols, matrices, alignment … (CC BY-SA 4.0)
//   Overleaf "Learn LaTeX in 30 minutes" — document structure, packages, tables, figures, references …
// plus any page the user adds (CTAN package documentation as HTML or PDF, a package's manual …).
//
// Access rules: a page is fetched only if the site's robots.txt allows it; Wikibooks is read through the MediaWiki
// Action API (the access method Wikimedia provides for programs). Every section keeps its source URL and licence, and
// answers cite them. Nothing from a project is ever sent when fetching documentation.
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { STATE_DIR } from '../../config/constants.js';
import { HybridIndex } from './retrieval.js';
import { getSettings } from './settings.js';

const DIR = path.join(STATE_DIR, 'ooshee', 'knowledge');
const AGENT = 'Numenor-OO-shee/1.0 (local LaTeX editor; documentation cache)';
const index = new HybridIndex();
const loaded = new Map(); // id → cached document
let ready;
const fetching = new Map();

const fileFor = (id) => path.join(DIR, `${id}.json`);

async function loadAll() {
  await fs.mkdir(DIR, { recursive: true });
  for (const name of await fs.readdir(DIR)) {
    if (!name.endsWith('.json')) continue;
    const doc = await fs.readFile(path.join(DIR, name), 'utf8').then(JSON.parse).catch(() => null);
    if (doc?.id) { loaded.set(doc.id, doc); index.replace(doc.id, chunksOf(doc)); }
  }
}
const ensure = () => (ready ??= loadAll().catch(() => {}));

function chunksOf(doc) {
  const chunks = [];
  for (const [i, section] of doc.sections.entries()) {
    const parts = [];
    let current = '';
    for (const paragraph of section.text.split(/\n{2,}/)) {
      if (current && current.length + paragraph.length > 1600) { parts.push(current); current = ''; }
      current += (current ? '\n\n' : '') + paragraph;
    }
    if (current.trim()) parts.push(current);
    parts.forEach((text, j) => chunks.push({
      id: `${doc.id}#${i}.${j}`, title: `${doc.title} › ${section.heading}`, text,
      meta: { file: doc.id, kind: 'doc', topic: doc.topic, url: section.anchor ? `${doc.url}#${section.anchor}` : doc.url, heading: section.heading, source: doc.title, license: doc.license, labels: [], keys: [] }
    }));
  }
  return chunks;
}

// ── robots.txt ────────────────────────────────────────────────────────────────────────────────────────────────

const robotsCache = new Map();
async function allowedByRobots(url) {
  const { origin, pathname, search } = new URL(url);
  let rules = robotsCache.get(origin);
  if (!rules) {
    rules = [];
    try {
      const response = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(10000) });
      if (response.ok) {
        let applies = false;
        let sawRule = false;
        for (const raw of (await response.text()).split('\n')) {
          const line = raw.replace(/#.*/, '').trim();
          const [field, ...rest] = line.split(':');
          const value = rest.join(':').trim();
          if (/^user-agent$/i.test(field)) {
            if (sawRule) { applies = false; sawRule = false; }
            if (value === '*' || /numenor|oo-shee/i.test(value)) applies = true;
          } else if (/^(dis)?allow$/i.test(field)) {
            sawRule = true;
            if (applies && value) rules.push({ allow: /^allow$/i.test(field), path: value });
          }
        }
      }
    } catch { /* no robots.txt reachable: treat as allowed */ }
    robotsCache.set(origin, rules);
  }
  const target = pathname + search;
  const matches = (rule) => {
    const pattern = `^${rule.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`;
    return new RegExp(pattern).test(target);
  };
  const best = rules.filter(matches).sort((a, b) => b.path.length - a.path.length)[0];
  return !best || best.allow;
}

// ── Converters ────────────────────────────────────────────────────────────────────────────────────────────────

const entities = (text) => text.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/**
 * Wikibooks' LaTeX book writes commands through templates: {{LaTeX/LaTeX|code=\\frac}} (inline code),
 * {{LaTeX/Example|code=…|render=…}} (an example), {{LaTeX/Package|amsmath}}, {{!}} (a pipe). Those are kept as code;
 * every other template (navigation boxes, notes) is dropped. Templates nest, and LaTeX code inside them has its own
 * braces, so this scans for matching "{{" / "}}" pairs instead of using a regular expression.
 */
function expandTemplates(text) {
  let out = '';
  let i = 0;
  const start = /\{\{\s*[A-Za-z!][\w ./!:-]*\s*(\||\}\})/g;
  while (i < text.length) {
    start.lastIndex = i;
    const match = start.exec(text);
    if (!match) { out += text.slice(i); break; }
    out += text.slice(i, match.index);
    // Balance single braces from the opening "{{": the template ends where the count returns to zero.
    let depth = 0;
    let end = -1;
    for (let j = match.index; j < text.length; j++) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}' && --depth === 0) { end = j + 1; break; }
    }
    if (end < 0) { out += text.slice(match.index); break; }
    const inner = expandTemplates(text.slice(match.index + 2, end - 2));
    const params = inner.split('|');
    const name = params.shift().trim().toLowerCase();
    const named = {};
    params.forEach((part, index) => {
      const at = part.search(/=/);
      if (at > 0 && /^\s*[\w-]+\s*$/.test(part.slice(0, at))) named[part.slice(0, at).trim()] = part.slice(at + 1);
      else named[String(index + 1)] = part;
    });
    if (name === '!') out += '|';
    else if (name === 'latex/latex') out += `\`${(named.code ?? named['1'] ?? '').trim()}\``;
    else if (name === 'latex/example') out += `\n\`\`\`latex\n${(named.code ?? '').trim()}\n\`\`\`\n`;
    else if (/^latex\/(package|parameter|argument|ctan)$/.test(name)) out += (named['1'] ?? '').trim();
    i = end;
  }
  return out;
}

/** MediaWiki wikitext → sections of Markdown-ish text (maths as $…$, code as fenced blocks). */
function wikitextSections(wikitext) {
  // <math> and code are kept aside while templates are expanded (their braces aren't template syntax).
  const kept = [];
  const keep = (value) => `\u0000${kept.push(value) - 1}\u0000`;
  let text = wikitext.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(syntaxhighlight|source|pre|math)[^>]*>[\s\S]*?<\/\1>/gi, keep);
  text = expandTemplates(text).replace(/\u0000(\d+)\u0000/g, (_, n) => kept[Number(n)]);
  text = text
    .replace(/<(syntaxhighlight|source)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, code) => `\n\`\`\`latex\n${code.trim()}\n\`\`\`\n`)
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, code) => `\n\`\`\`\n${code.trim()}\n\`\`\`\n`)
    .replace(/<math[^>]*>([\s\S]*?)<\/math>/gi, (_, math) => `$${math.trim()}$`)
    .replace(/<code>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  text = text
    .replace(/\[\[(?:File|Image|Category):[^\]]*\]\]/gi, '')
    .replace(/\[\[[^|\]]*\|([^\]]+)\]\]/g, '$1').replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[(https?:[^\s\]]+)\s+([^\]]+)\]/g, '$2 ($1)')
    .replace(/'''?/g, '')
    .replace(/^\{\|[\s\S]*?^\|\}/gm, (table) => table.replace(/^\|-.*$/gm, '').replace(/^[|!]\s?/gm, '| '));
  return splitHeadings(entities(text), /^(={2,5})\s*(.*?)\s*\1\s*$/);
}

/** HTML → sections: the <main>/<article> (or <body>), scripts and navigation removed, headings kept. */
function htmlSections(html) {
  let body = html.match(/<main[\s\S]*?<\/main>/i)?.[0] || html.match(/<article[\s\S]*?<\/article>/i)?.[0] || html.match(/<body[\s\S]*<\/body>/i)?.[0] || html;
  body = body
    .replace(/<(script|style|nav|header|footer|aside|noscript|svg|form|button)[\s\S]*?<\/\1>/gi, '')
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, code) => `\n\`\`\`latex\n${entities(code.replace(/<[^>]+>/g, '')).trim()}\n\`\`\`\n`)
    .replace(/<h([1-4])[^>]*?(?:id="([^"]*)")?[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, anchor, title) => `\n${'='.repeat(Number(level) + 1)} ${title.replace(/<[^>]+>/g, '').trim()}${anchor ? ` {#${anchor}}` : ''} ${'='.repeat(Number(level) + 1)}\n`)
    .replace(/<li[^>]*>/gi, '\n- ').replace(/<\/(p|div|li|tr|table|ul|ol|dd|dt)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<[^>]+>/g, '');
  return splitHeadings(entities(body).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n'), /^(={2,5})\s*(.*?)\s*\1\s*$/);
}

function splitHeadings(text, headingRe) {
  const sections = [];
  let current = { heading: 'Introduction', anchor: '', text: '' };
  for (const line of text.split('\n')) {
    const match = line.match(headingRe);
    if (match) {
      if (current.text.trim()) sections.push(current);
      const anchorMatch = match[2].match(/\s*\{#([^}]+)\}$/);
      const heading = match[2].replace(/\s*\{#[^}]+\}$/, '').trim();
      current = { heading, anchor: anchorMatch?.[1] || heading.replace(/\s+/g, '_'), text: '' };
    } else current.text += `${line}\n`;
  }
  if (current.text.trim()) sections.push(current);
  return sections.map((section) => ({ ...section, text: section.text.replace(/\n{3,}/g, '\n\n').trim() })).filter((section) => section.text.length > 40);
}

async function pdfSections(buffer) {
  const file = path.join(tmpdir(), `ooshee-kb-${process.pid}-${Date.now()}.pdf`);
  await fs.writeFile(file, buffer);
  try {
    const text = await new Promise((resolve, reject) => execFile('pdftotext', ['-enc', 'UTF-8', file, '-'], {
      maxBuffer: 50 * 1024 * 1024, timeout: 60000, env: { ...process.env, PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin` }
    }, (error, stdout) => (error ? reject(new Error('pdftotext (poppler) is needed to read PDF documentation: brew install poppler')) : resolve(stdout))));
    return text.split('\f').map((page, i) => ({ heading: `Page ${i + 1}`, anchor: `page=${i + 1}`, text: page.trim() })).filter((page) => page.text.length > 40);
  } finally {
    await fs.rm(file, { force: true });
  }
}

// ── Fetching ──────────────────────────────────────────────────────────────────────────────────────────────────

async function download(source) {
  const url = new URL(source.url);
  let sections;
  if (/(^|\.)wikibooks\.org$|(^|\.)wikipedia\.org$/.test(url.hostname) && url.pathname.startsWith('/wiki/')) {
    const page = decodeURIComponent(url.pathname.slice('/wiki/'.length));
    const api = `${url.origin}/w/api.php?action=parse&format=json&formatversion=2&prop=wikitext&redirects=1&page=${encodeURIComponent(page)}`;
    const response = await fetch(api, { headers: { 'User-Agent': AGENT, 'Api-User-Agent': AGENT }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${url.hostname} answered HTTP ${response.status}.`);
    const data = await response.json();
    if (!data.parse?.wikitext) throw new Error(data.error?.info || 'The page has no text.');
    sections = wikitextSections(data.parse.wikitext);
  } else {
    if (!await allowedByRobots(source.url)) throw new Error(`${url.hostname}'s robots.txt does not allow fetching this page, so OO-shee leaves it out.`);
    const response = await fetch(source.url, { headers: { 'User-Agent': AGENT, Accept: 'text/html,application/pdf;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(45000), redirect: 'follow' });
    if (!response.ok) throw new Error(`${url.hostname} answered HTTP ${response.status}.`);
    const type = response.headers.get('content-type') || '';
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 40 * 1024 * 1024) throw new Error('The document is larger than 40 MB.');
    sections = /pdf/i.test(type) || source.url.toLowerCase().endsWith('.pdf') ? await pdfSections(buffer) : htmlSections(buffer.toString('utf8'));
  }
  if (!sections.length) throw new Error('No readable text was found on the page.');
  return {
    id: source.id, url: source.url, title: source.title, topic: source.topic, license: source.license,
    fetchedAt: new Date().toISOString(), chars: sections.reduce((sum, section) => sum + section.text.length, 0), sections
  };
}

/** Downloads (or refreshes) one source and re-indexes it. */
export async function refreshSource(id) {
  await ensure();
  const settings = await getSettings();
  const source = settings.knowledge.sources.find((item) => item.id === id);
  if (!source) throw new Error('Unknown knowledge source.');
  if (fetching.has(id)) return fetching.get(id);
  const job = (async () => {
    try {
      const doc = await download(source);
      await fs.mkdir(DIR, { recursive: true });
      await fs.writeFile(fileFor(id), JSON.stringify(doc));
      loaded.set(id, doc);
      index.replace(id, chunksOf(doc));
      return { id, ok: true, sections: doc.sections.length, chars: doc.chars, fetchedAt: doc.fetchedAt };
    } catch (error) {
      const failed = { ...(loaded.get(id) || { id, sections: [] }), lastError: error.message, lastTried: new Date().toISOString() };
      loaded.set(id, failed);
      return { id, ok: false, error: error.message };
    }
  })().finally(() => fetching.delete(id));
  fetching.set(id, job);
  return job;
}

export async function removeCached(id) {
  await ensure();
  loaded.delete(id);
  index.remove(id);
  await fs.rm(fileFor(id), { force: true });
}

export async function knowledgeStatus() {
  await ensure();
  const settings = await getSettings();
  return settings.knowledge.sources.map((source) => {
    const doc = loaded.get(source.id);
    return {
      ...source, downloaded: Boolean(doc?.sections?.length), fetchedAt: doc?.fetchedAt || '', sections: doc?.sections?.length || 0,
      chars: doc?.chars || 0, lastError: doc?.lastError || '', fetching: fetching.has(source.id)
    };
  });
}

/**
 * Searches the downloaded documentation. Sources not downloaded yet are fetched first (only documentation is
 * requested; no project text is sent), unless local-only mode is on.
 */
export async function searchKnowledge(query, { topic, limit = 5 } = {}) {
  await ensure();
  const settings = await getSettings();
  if (!settings.knowledge.enabled) return { results: [], note: 'The knowledge base is turned off.' };
  const enabled = settings.knowledge.sources.filter((source) => source.enabled);
  const missing = enabled.filter((source) => !loaded.get(source.id)?.sections?.length && !loaded.get(source.id)?.lastError);
  if (missing.length && !settings.privacy.localOnly) await Promise.all(missing.map((source) => refreshSource(source.id)));
  const ids = new Set(enabled.map((source) => source.id));
  const results = index.search(query, {
    limit,
    filter: (chunk) => ids.has(chunk.meta.file) && (!topic || chunk.meta.topic === topic || chunk.meta.topic === 'general' || chunk.meta.topic === 'package')
  });
  const notReady = enabled.filter((source) => !loaded.get(source.id)?.sections?.length).map((source) => source.title);
  return { results, note: notReady.length ? `Not downloaded: ${notReady.join(', ')}.` : '' };
}
