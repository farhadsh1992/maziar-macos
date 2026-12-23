// OO-shee research: web search through an authorised search API, and academic search in open scholarly indexes, with
// BibTeX that is only ever built from metadata a registry returned — never written by a model.
//
// Web (Settings → OO-shee → Web Search; one API key in the Keychain):
//   serpapi  Google Search results through SerpApi (Google's own Custom Search JSON API takes no new customers and
//            ends on 1 January 2027, so it is not offered)
//   brave    Brave Search API          tavily   Tavily Search API
// Academic (Settings → OO-shee → Academic Research; no keys needed):
//   arXiv · Crossref · OpenAlex · Semantic Scholar · PubMed (NCBI E-utilities) · CTAN (LaTeX packages)
// BibTeX: a DOI is resolved at doi.org with content negotiation (the registration agency's own BibTeX: Crossref,
// DataCite …); an arXiv paper's entry is built from the arXiv API record. Each entry says where it was verified.
import { XMLParser } from 'fast-xml-parser';
import { fetchArxivEntry } from '../arxivService.js';
import { readKey } from './credentials.js';
import { getSettings } from './settings.js';
import { tokens } from './retrieval.js';

const AGENT = 'Numenor-OO-shee/1.0 (LaTeX editor; academic reference lookup)';
const TIMEOUT = 20000;

async function getJSON(url, { headers = {}, signal, method = 'GET', body } = {}) {
  const send = () => fetch(url, {
    method, body, headers: { 'User-Agent': AGENT, Accept: 'application/json', ...headers },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT)
  });
  let response = await send();
  // Rate-limited (free scholarly APIs): wait once, as long as the server asks (at most 4 s), and try again.
  if (response.status === 429 && !signal?.aborted) {
    const wait = Math.min(4000, (Number(response.headers.get('retry-after')) || 1.5) * 1000);
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, wait));
    response = await send();
  }
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered HTTP ${response.status}.`);
  return response.json();
}

// ── Web search ───────────────────────────────────────────────────────────────────────────────────────────────

export const WEB_PROVIDER_LABELS = { serpapi: 'Google Search (via SerpApi)', brave: 'Brave Search API', tavily: 'Tavily Search API' };

export async function webSearch(query, { signal, count } = {}) {
  const settings = await getSettings();
  const { provider, enabled, results } = settings.web;
  if (!enabled || provider === 'none') throw new Error('Web search is off. Turn it on in Settings → OO-shee → Web Search.');
  const key = await readKey('web', signal);
  if (!key) throw new Error(`Add an API key for ${WEB_PROVIDER_LABELS[provider]} in Settings → OO-shee → Web Search.`);
  const n = count || results;
  if (provider === 'serpapi') {
    const data = await getJSON(`https://serpapi.com/search.json?engine=google&num=${n}&q=${encodeURIComponent(query)}&api_key=${encodeURIComponent(key)}`, { signal });
    if (data.error) throw new Error(`SerpApi: ${data.error}`);
    return (data.organic_results || []).slice(0, n).map((item) => ({ title: item.title, url: item.link, snippet: item.snippet || '', source: 'Google (SerpApi)' }));
  }
  if (provider === 'brave') {
    const data = await getJSON(`https://api.search.brave.com/res/v1/web/search?count=${n}&q=${encodeURIComponent(query)}`, { signal, headers: { 'X-Subscription-Token': key } });
    return (data.web?.results || []).slice(0, n).map((item) => ({ title: item.title, url: item.url, snippet: (item.description || '').replace(/<[^>]+>/g, ''), source: 'Brave Search' }));
  }
  if (provider === 'tavily') {
    const data = await getJSON('https://api.tavily.com/search', {
      signal, method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, max_results: n, search_depth: 'basic' })
    });
    return (data.results || []).slice(0, n).map((item) => ({ title: item.title, url: item.url, snippet: item.content || '', source: 'Tavily' }));
  }
  throw new Error('Unknown web search provider.');
}

// ── Academic search ──────────────────────────────────────────────────────────────────────────────────────────

const clean = (text) => String(text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const normTitle = (title) => clean(title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

async function arxiv(query, limit, signal) {
  const response = await fetch(`https://export.arxiv.org/api/query?search_query=${encodeURIComponent(`all:${query}`)}&start=0&max_results=${limit}&sortBy=relevance`,
    { headers: { 'User-Agent': AGENT }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`arXiv answered HTTP ${response.status}.`);
  const data = new XMLParser({ ignoreAttributes: false }).parse(await response.text());
  const entries = [data?.feed?.entry].flat().filter(Boolean);
  return entries.map((entry) => {
    const id = String(entry.id || '').split('/abs/').pop().replace(/v\d+$/, '');
    const doi = entry['arxiv:doi']?.['#text'] || entry['arxiv:doi'] || '';
    return {
      title: clean(entry.title), authors: [entry.author].flat().filter(Boolean).map((author) => clean(author.name)),
      year: String(entry.published || '').slice(0, 4), venue: 'arXiv', abstract: clean(entry.summary).slice(0, 600),
      arxivId: id, doi: typeof doi === 'string' ? doi : '', url: `https://arxiv.org/abs/${id}`, source: 'arXiv'
    };
  });
}

async function crossref(query, limit, signal, mailto) {
  const data = await getJSON(`https://api.crossref.org/works?rows=${limit}&query.bibliographic=${encodeURIComponent(query)}&select=DOI,title,author,issued,container-title,type,is-referenced-by-count${mailto ? `&mailto=${encodeURIComponent(mailto)}` : ''}`, { signal });
  return (data.message?.items || []).map((item) => ({
    title: clean(item.title?.[0]), authors: (item.author || []).map((author) => clean([author.given, author.family].filter(Boolean).join(' ') || author.name)),
    year: String(item.issued?.['date-parts']?.[0]?.[0] || ''), venue: clean(item['container-title']?.[0]), doi: item.DOI, url: `https://doi.org/${item.DOI}`,
    citations: item['is-referenced-by-count'] || 0, type: item.type, source: 'Crossref'
  }));
}

async function openalex(query, limit, signal, mailto) {
  const data = await getJSON(`https://api.openalex.org/works?per-page=${limit}&search=${encodeURIComponent(query)}${mailto ? `&mailto=${encodeURIComponent(mailto)}` : ''}`, { signal });
  return (data.results || []).map((item) => ({
    title: clean(item.title), authors: (item.authorships || []).map((a) => clean(a.author?.display_name)), year: String(item.publication_year || ''),
    venue: clean(item.primary_location?.source?.display_name), doi: String(item.doi || '').replace(/^https?:\/\/doi\.org\//, ''),
    arxivId: String(item.ids?.arxiv || '').split('/abs/').pop() || '', url: item.doi || item.id, citations: item.cited_by_count || 0, source: 'OpenAlex'
  }));
}

async function semanticScholar(query, limit, signal) {
  const data = await getJSON(`https://api.semanticscholar.org/graph/v1/paper/search?limit=${limit}&fields=title,authors,year,venue,externalIds,citationCount,url&query=${encodeURIComponent(query)}`, { signal });
  return (data.data || []).map((item) => ({
    title: clean(item.title), authors: (item.authors || []).map((a) => clean(a.name)), year: String(item.year || ''), venue: clean(item.venue),
    doi: item.externalIds?.DOI || '', arxivId: item.externalIds?.ArXiv || '', url: item.url, citations: item.citationCount || 0, source: 'Semantic Scholar'
  }));
}

async function pubmed(query, limit, signal) {
  const search = await getJSON(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=${limit}&term=${encodeURIComponent(query)}`, { signal });
  const ids = search.esearchresult?.idlist || [];
  if (!ids.length) return [];
  const summary = await getJSON(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`, { signal });
  return ids.map((id) => summary.result?.[id]).filter(Boolean).map((item) => ({
    title: clean(item.title), authors: (item.authors || []).map((a) => clean(a.name)), year: String(item.pubdate || '').slice(0, 4), venue: clean(item.fulljournalname || item.source),
    doi: (item.articleids || []).find((a) => a.idtype === 'doi')?.value || '', url: `https://pubmed.ncbi.nlm.nih.gov/${item.uid}/`, source: 'PubMed'
  }));
}

/** A LaTeX package on CTAN: name, caption, description and documentation links. */
export async function ctanPackage(name, signal) {
  const data = await getJSON(`https://ctan.org/json/2.0/pkg/${encodeURIComponent(name)}`, { signal });
  if (!data?.id) return null;
  return {
    name: data.id, caption: clean(data.caption), description: clean((data.descriptions || [])[0]?.text).slice(0, 1200),
    url: `https://ctan.org/pkg/${data.id}`, docs: (data.documentation || []).map((doc) => ({ title: clean(doc.details), url: String(doc.href || '').replace(/^ctan:/, 'https://mirrors.ctan.org') })).slice(0, 4),
    version: data.version?.number || '', license: [data.license].flat().filter(Boolean).join(', '), source: 'CTAN'
  };
}

/** How well a paper matches a topic: exact acronym/name in the title, word overlap, then citations. */
function relevance(paper, topic) {
  const title = paper.title.toLowerCase();
  const wanted = topic.toLowerCase().trim();
  let score = 0;
  if (new RegExp(`(^|[^a-z0-9])${wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(title)) score += 5;
  // The paper that *is* the topic ("QLoRA: Efficient Finetuning …") beats papers that only mention it.
  const head = title.split(/\s*[:–—]\s*|\s+-\s+/)[0].trim();
  if (head === wanted) score += 6;
  else if (title.startsWith(`${wanted} `)) score += 2;
  // A title listing many methods ("LoRA, QLoRA, and ESM-2 for …") is usually an application, not the source.
  if ((title.match(/,/g) || []).length >= 2) score -= 1.5;
  const want = new Set(tokens(topic));
  const have = new Set(tokens(paper.title));
  let overlap = 0;
  for (const token of want) if (have.has(token)) overlap++;
  score += want.size ? (3 * overlap) / want.size : 0;
  score += Math.min(2, Math.log10(1 + (paper.citations || 0)) / 2);
  if (paper.doi) score += 0.3;
  return score;
}

/** Splits "LoRA, QLoRA and AdaLoRA" into separate topics (query decomposition for references). */
export function decompose(request) {
  const text = clean(request)
    .replace(/^(please\s+)?(find|search|get|look up|give me|suggest|add)\s+(some\s+|the\s+)?(academic\s+)?(references?|citations?|papers?|sources?|bibtex( entries)?)\s+(for|on|about|of)\s+/i, '')
    .replace(/\.$/, '');
  const parts = text.split(/\s*(?:,|;|\band\b|\bor\b|&)\s*/i).map((part) => part.trim()).filter((part) => part.length > 1);
  return parts.length > 1 && parts.length <= 8 && parts.every((part) => part.split(/\s+/).length <= 8) ? parts : [text];
}

/** Searches every enabled index for one topic, merges duplicates (DOI, arXiv id, title) and ranks the result. */
export async function searchPapers(topic, { limit = 5, signal } = {}) {
  const settings = await getSettings();
  const a = settings.academic;
  if (!a.enabled) throw new Error('Academic search is off (Settings → OO-shee → Academic Research).');
  const jobs = [];
  if (a.arxiv) jobs.push(arxiv(topic, 6, signal));
  if (a.crossref) jobs.push(crossref(topic, 6, signal, a.mailto));
  if (a.openalex) jobs.push(openalex(topic, 6, signal, a.mailto));
  if (a.semanticScholar) jobs.push(semanticScholar(topic, 6, signal));
  if (a.pubmed) jobs.push(pubmed(topic, 5, signal));
  const settled = await Promise.allSettled(jobs);
  const errors = settled.filter((item) => item.status === 'rejected').map((item) => item.reason.message);
  const merged = new Map();
  for (const paper of settled.flatMap((item) => (item.status === 'fulfilled' ? item.value : []))) {
    if (!paper.title) continue;
    const key = paper.doi?.toLowerCase() || (paper.arxivId && `arxiv:${paper.arxivId}`) || normTitle(paper.title);
    const byTitle = [...merged.values()].find((other) => normTitle(other.title) === normTitle(paper.title));
    const existing = merged.get(key) || byTitle;
    if (existing) {
      existing.sources = [...new Set([...existing.sources, paper.source])];
      existing.doi ||= paper.doi;
      existing.arxivId ||= paper.arxivId;
      existing.citations = Math.max(existing.citations || 0, paper.citations || 0);
      existing.venue ||= paper.venue;
      if ((!existing.authors?.length) && paper.authors?.length) existing.authors = paper.authors;
    } else merged.set(key, { ...paper, sources: [paper.source] });
  }
  const ranked = [...merged.values()].map((paper) => ({ ...paper, score: relevance(paper, topic) + 0.4 * (paper.sources.length - 1) }))
    .sort((x, y) => y.score - x.score).slice(0, limit);
  return { topic, papers: ranked, errors };
}

// ── Verified BibTeX ──────────────────────────────────────────────────────────────────────────────────────────

function citationKey(paper, used) {
  const last = String(paper.authors?.[0] || 'anon').split(/\s+/).pop().normalize('NFKD').replace(/[^A-Za-z]/g, '').toLowerCase() || 'anon';
  const word = (paper.title.split(/\s+/).map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')).find((w) => w.length > 3 && !['with', 'from', 'that', 'this', 'towards', 'using', 'into', 'over'].includes(w)) || 'paper');
  let key = `${last}${paper.year || ''}${word}`;
  for (let n = 2; used.has(key); n++) key = `${last}${paper.year || ''}${word}${n}`;
  used.add(key);
  return key;
}

const field = (value) => String(value).replace(/[{}]/g, '');
function reformat(bibtex, key) {
  // doi.org returns one-line BibTeX; put one field per line (tab-indented, as Numenor's BibTeX style) and set our key.
  const head = bibtex.match(/@(\w+)\s*\{\s*([^,]*),/);
  if (!head) return bibtex.trim();
  const body = bibtex.slice(head.index + head[0].length).replace(/\}\s*$/, '');
  const fields = [];
  for (const match of body.matchAll(/\s*(\w+)\s*=\s*(\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|"[^"]*"|\d+)\s*,?/g)) {
    if (['keywords', 'copyright', 'collection'].includes(match[1].toLowerCase())) continue;
    fields.push(`\t${match[1].toLowerCase()} = ${match[2].startsWith('"') ? `{${match[2].slice(1, -1)}}` : /^\d+$/.test(match[2]) ? `{${match[2]}}` : match[2]},`);
  }
  return `@${head[1].toLowerCase()}{${key},\n${fields.join('\n')}\n}`;
}

/**
 * BibTeX for a paper, from a registry: doi.org (DOI) first, then the arXiv API. Returns
 * { key, bibtex, verified: true, via } or { verified: false, reason } — never an invented entry.
 */
export async function verifiedBibtex(paper, used = new Set(), signal) {
  const key = citationKey(paper, used);
  if (paper.doi) {
    try {
      const response = await fetch(`https://doi.org/${encodeURI(paper.doi)}`, {
        headers: { Accept: 'application/x-bibtex; charset=utf-8', 'User-Agent': AGENT }, redirect: 'follow',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT)
      });
      const text = await response.text();
      if (response.ok && /^\s*@\w+\s*\{/.test(text)) {
        // The key follows the registry's record (its year can differ from the search index's).
        const year = text.match(/\byear\s*=\s*\{?\s*(\d{4})/i)?.[1];
        let final = key;
        if (year && year !== String(paper.year)) { used.delete(key); final = citationKey({ ...paper, year }, used); }
        return { key: final, bibtex: reformat(text, final), verified: true, via: `doi.org (DOI ${paper.doi})` };
      }
    } catch { /* fall through to arXiv */ }
  }
  if (paper.arxivId) {
    try {
      const record = await fetchArxivEntry(paper.arxivId);
      if (record?.title) {
        const bibtex = `@misc{${key},\n\ttitle = {${field(record.title)}},\n\tauthor = {${record.authors.map(field).join(' and ')}},\n\tyear = {${record.year}},\n\teprint = {${paper.arxivId}},\n\tarchiveprefix = {arXiv},\n\turl = {https://arxiv.org/abs/${paper.arxivId}},\n}`;
        return { key, bibtex, verified: true, via: `arXiv API (${paper.arxivId})` };
      }
    } catch { /* not verifiable */ }
  }
  used.delete(key);
  return { verified: false, reason: 'No DOI or arXiv record could be retrieved for this paper, so no BibTeX is given.' };
}

/**
 * Finds references for a request ("Find references for LoRA, QLoRA and AdaLoRA"): decomposes it into topics,
 * searches each, takes the best match per topic (plus runners-up as alternatives) and verifies BibTeX for each pick.
 */
export async function findReferences(request, { perTopic = 1, existingKeys = [], signal } = {}) {
  const topics = decompose(request).slice(0, 8);
  const used = new Set(existingKeys);
  const results = [];
  for (const topic of topics) {
    const { papers, errors } = await searchPapers(topic, { limit: 4, signal });
    const picks = papers.slice(0, perTopic);
    const entries = [];
    for (const paper of picks) entries.push({ paper, ...(await verifiedBibtex(paper, used, signal)) });
    results.push({ topic, entries, alternatives: papers.slice(perTopic, perTopic + 3), errors });
  }
  return results;
}
