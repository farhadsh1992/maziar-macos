// OO-shee's picture of a whole Númenor project: its files (read incrementally — only files whose size or time changed
// are read again), a hybrid search index over LaTeX-aware chunks, the project profile (document class, packages,
// macros, engine, bibliography) and the dependency graph (\input, \include, \includegraphics, \bibliography,
// \addbibresource, \usepackage, \ref, \eqref, \cite) with the checks built on it.
//
// Chunks keep their metadata — file, line range, chapter, section, labels, citation keys, kind (text, equation, figure,
// table, preamble, bib, macro, pdf) — so an answer can always point at file:line.
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { getProjectRoot } from '../projectService.js';
import { listFilesRecursive } from '../../utils/fsUtils.js';
import { readKey } from './credentials.js';
import { HybridIndex, embeddingClient } from './retrieval.js';
import { getSettings } from './settings.js';
import {
  bibEntries, cites, dependencies, environments, headings, labels, lineIndex, macros, prose, refs, stripComment, uncomment
} from './latex.js';

const TEXT = /\.(tex|ltx|txt|bib|sty|cls|md|bbx|cbx|def)$/i;
const GRAPHIC = /\.(png|jpe?g|pdf|eps|svg|gif|tiff?|webp)$/i;
const MAX_FILE = 2 * 1024 * 1024;
const MAX_FILES = 1500;
const CHUNK = 1400;
const states = new Map();

function state(projectId) {
  let entry = states.get(projectId);
  if (!entry) {
    entry = { files: new Map(), assets: [], index: new HybridIndex(), pdf: { sig: '', pages: [] }, checked: 0, refreshing: null };
    states.set(projectId, entry);
  }
  return entry;
}

// ── Chunking ─────────────────────────────────────────────────────────────────────────────────────────────────

function texChunks(file, text) {
  const chunks = [];
  const lines = text.split('\n');
  const heads = headings(text);
  const envs = environments(text).filter((env) => !['proof', 'abstract', 'theorem', 'lemma', 'definition'].includes(env.name));
  const at = lineIndex(text);
  const docStart = text.search(/\\begin\s*\{document\}/);
  const docLine = docStart >= 0 ? at(docStart) : 0;
  const context = (line) => {
    let chapter = '';
    let section = '';
    for (const heading of heads) {
      if (heading.line > line) break;
      if (heading.level <= 1) { chapter = heading.title; section = ''; }
      else if (heading.level <= 3) section = heading.title;
    }
    return { chapter, section };
  };
  const push = (from, to, kind, extra = {}) => {
    const body = lines.slice(from - 1, to).join('\n');
    if (!body.trim() || !stripComment(body).trim()) return;
    const ctx = context(from);
    chunks.push({
      id: `${file}#${from}`, title: [ctx.chapter, ctx.section].filter(Boolean).join(' › ') || file,
      text: body.slice(0, 6000),
      meta: {
        file, line: from, endLine: to, kind, ...ctx,
        labels: labels(body).map((item) => item.key), keys: cites(body).flatMap((item) => item.keys), ...extra
      }
    });
  };
  if (docLine > 1) push(1, docLine - 1, 'preamble');
  // Environments as their own chunks; the prose between them in paragraph groups that don't cross a heading.
  const taken = new Set();
  for (const env of envs) {
    const kind = /^(figure|tikzpicture)/.test(env.name) ? 'figure' : /^table/.test(env.name) ? 'table' : /^algorithm/.test(env.name) ? 'algorithm' : 'equation';
    push(env.begin, env.end, kind, { env: env.name, caption: env.caption });
    for (let line = env.begin; line <= env.end; line++) taken.add(line);
  }
  const headingLines = new Set(heads.map((heading) => heading.line));
  let start = 0;
  let size = 0;
  const flush = (end) => {
    if (start) push(start, end, 'text');
    start = 0;
    size = 0;
  };
  for (let n = Math.max(docLine, 1); n <= lines.length; n++) {
    const line = lines[n - 1];
    if (taken.has(n)) { flush(n - 1); continue; }
    if (headingLines.has(n)) flush(n - 1);
    if (!start) start = n;
    size += line.length + 1;
    if ((!line.trim() && size > CHUNK * 0.6) || size > CHUNK) flush(n);
  }
  flush(lines.length);
  return chunks;
}

function bibChunks(file, text) {
  return bibEntries(text).map((entry) => ({
    id: `${file}#${entry.line}`, title: `${entry.key}: ${entry.fields.title || ''}`,
    text: entry.raw.slice(0, 3000),
    meta: { file, line: entry.line, endLine: entry.line + entry.raw.split('\n').length - 1, kind: 'bib', keys: [entry.key], labels: [] }
  }));
}

function plainChunks(file, text, kind) {
  const chunks = [];
  const lines = text.split('\n');
  let start = 1;
  let size = 0;
  for (let n = 1; n <= lines.length; n++) {
    size += lines[n - 1].length + 1;
    const boundary = kind === 'markdown' ? /^#{1,4}\s/.test(lines[n] || '') : !lines[n - 1].trim();
    if ((boundary && size > CHUNK * 0.5) || size > CHUNK || n === lines.length) {
      const body = lines.slice(start - 1, n).join('\n');
      if (body.trim()) chunks.push({ id: `${file}#${start}`, title: file, text: body, meta: { file, line: start, endLine: n, kind, labels: [], keys: [] } });
      start = n + 1;
      size = 0;
    }
  }
  return chunks;
}

function chunksFor(file, text) {
  if (/\.bib$/i.test(file)) return bibChunks(file, text);
  if (/\.(sty|cls|def|bbx|cbx)$/i.test(file)) return plainChunks(file, text, 'macro');
  if (/\.md$/i.test(file)) return plainChunks(file, text, 'markdown');
  if (/\.txt$/i.test(file) && !/\\documentclass|\\section|\\begin\{/.test(text)) return plainChunks(file, text, 'text');
  return texChunks(file, text);
}

// ── Loading ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Reads changed files and re-indexes them. Cheap when nothing changed (one directory walk + stat). */
export async function refreshProject(projectId) {
  const entry = state(projectId);
  if (entry.refreshing) return entry.refreshing;
  if (Date.now() - entry.checked < 1500 && entry.root) return entry;
  entry.refreshing = (async () => {
    const root = await getProjectRoot(projectId);
    entry.root = root;
    const items = (await listFilesRecursive(root)).filter((item) => item.type === 'file' && !item.path.split(path.sep).some((part) => part.startsWith('.')));
    const seen = new Set();
    entry.assets = items.filter((item) => GRAPHIC.test(item.path)).map((item) => item.path.split(path.sep).join('/'));
    entry.allFiles = items.map((item) => item.path.split(path.sep).join('/'));
    for (const item of items.filter((file) => TEXT.test(file.path)).slice(0, MAX_FILES)) {
      const rel = item.path.split(path.sep).join('/');
      seen.add(rel);
      let stat;
      try { stat = await fs.stat(path.join(root, item.path)); } catch { continue; }
      if (stat.size > MAX_FILE) continue;
      const sig = `${stat.size}:${stat.mtimeMs}`;
      if (entry.files.get(rel)?.sig === sig) continue;
      const text = await fs.readFile(path.join(root, item.path), 'utf8').catch(() => null);
      if (text === null) continue;
      entry.files.set(rel, { sig, text, mtime: stat.mtimeMs });
      entry.index.replace(rel, chunksFor(rel, text));
    }
    for (const rel of [...entry.files.keys()]) {
      if (!seen.has(rel)) { entry.files.delete(rel); entry.index.remove(rel); }
    }
    entry.meta = await fs.readFile(path.join(root, 'project.json'), 'utf8').then(JSON.parse).catch(() => ({}));
    entry.checked = Date.now();
    return entry;
  })().finally(() => { entry.refreshing = null; });
  return entry.refreshing;
}

/** Puts unsaved editor text in place of the file's disk copy for this request (the editor sends its live buffer). */
export function overlay(entry, file, text) {
  if (!file || typeof text !== 'string' || entry.files.get(file)?.text === text) return;
  entry.files.set(file, { sig: `live:${text.length}`, text, mtime: Date.now() });
  entry.index.replace(file, chunksFor(file, text));
}

export async function readProjectFile(projectId, file) {
  const entry = await refreshProject(projectId);
  const hit = entry.files.get(file);
  if (hit) return hit.text;
  throw new Error(`${file} is not a text file of this project.`);
}

// ── Profile and graph ─────────────────────────────────────────────────────────────────────────────────────────

export function mainFileOf(entry) {
  const stored = entry.meta?.mainFile;
  if (stored && entry.files.has(stored)) return stored;
  const roots = [...entry.files.entries()].filter(([file, { text }]) => /\.(tex|ltx|txt)$/i.test(file) && /\\documentclass/.test(uncomment(text)));
  return (roots.find(([file]) => /(^|\/)main\.tex$/i.test(file)) || roots[0] || [''])[0];
}

const texPath = (from, target, ext) => {
  const base = path.posix.normalize(target.replace(/^\.\//, ''));
  return path.posix.extname(base) ? base : `${base}${ext}`;
};

/** Files reached from the main file through \input / \include, in reading order (cycles are ignored). */
function readingOrder(entry, main) {
  const order = [];
  const visit = (file) => {
    if (!file || order.includes(file) || !entry.files.has(file)) return;
    order.push(file);
    for (const dep of dependencies(entry.files.get(file).text)) {
      if (!['input', 'include', 'subfile'].includes(dep.command)) continue;
      for (const target of dep.targets) visit(texPath(file, target, '.tex'));
    }
  };
  visit(main);
  return order;
}

export async function projectProfile(projectId) {
  const entry = await refreshProject(projectId);
  const main = mainFileOf(entry);
  const order = readingOrder(entry, main);
  const tex = [...entry.files.keys()].filter((file) => /\.(tex|ltx|txt|sty|cls)$/i.test(file));
  const all = order.length ? order : tex;
  const deps = all.flatMap((file) => dependencies(entry.files.get(file)?.text || '').map((dep) => ({ ...dep, file })));
  const docClass = deps.find((dep) => dep.command === 'documentclass')?.targets[0] || '';
  const packages = [...new Set(deps.filter((dep) => /usepackage|RequirePackage/.test(dep.command)).flatMap((dep) => dep.targets))];
  const customMacros = tex.flatMap((file) => macros(entry.files.get(file).text).map((macro) => ({ ...macro, file })));
  const bib = deps.filter((dep) => /bibliography|addbibresource/.test(dep.command)).flatMap((dep) => dep.targets.map((target) => texPath(dep.file, target, '.bib')));
  const engine = packages.some((name) => /fontspec|unicode-math|polyglossia|xeCJK/.test(name)) ? 'xelatex or lualatex' : 'pdflatex';
  const outline = all.flatMap((file) => headings(entry.files.get(file)?.text || '').map((heading) => ({ ...heading, file })));
  return {
    main, order, docClass, packages, macros: customMacros, bibFiles: bib, engine,
    biblatex: packages.includes('biblatex'), outline, fileCount: entry.files.size, assets: entry.assets.length
  };
}

/** The dependency graph and cross-reference tables. */
export async function projectGraph(projectId) {
  const entry = await refreshProject(projectId);
  const profile = await projectProfile(projectId);
  const nodes = [...entry.files.keys(), ...entry.assets].map((file) => ({ file, kind: GRAPHIC.test(file) ? 'asset' : path.posix.extname(file).slice(1) }));
  const edges = [];
  const missing = [];
  const labelDefs = new Map();
  const refUses = [];
  const citeUses = [];
  const exists = (file) => entry.files.has(file) || entry.allFiles.includes(file);
  for (const [file, { text }] of entry.files) {
    if (!/\.(tex|ltx|txt)$/i.test(file)) continue;
    for (const dep of dependencies(text)) {
      for (const target of dep.targets) {
        let resolved = target;
        if (['input', 'include', 'subfile'].includes(dep.command)) resolved = texPath(file, target, '.tex');
        else if (['bibliography', 'addbibresource'].includes(dep.command)) resolved = texPath(file, target, '.bib');
        else if (dep.command === 'includegraphics') {
          const base = target.replace(/^\.\//, '');
          resolved = path.posix.extname(base) ? base : (['.pdf', '.png', '.jpg', '.jpeg', '.eps'].map((ext) => base + ext).find(exists) || base);
        } else if (/usepackage|RequirePackage|documentclass/.test(dep.command)) {
          const local = `${target}${dep.command === 'documentclass' ? '.cls' : '.sty'}`;
          edges.push({ from: file, to: exists(local) ? local : target, command: dep.command, line: dep.line, external: !exists(local) });
          continue;
        }
        edges.push({ from: file, to: resolved, command: dep.command, line: dep.line });
        if (!exists(resolved)) missing.push({ file, line: dep.line, command: dep.command, target });
      }
    }
    for (const item of labels(text)) {
      const list = labelDefs.get(item.key) || [];
      list.push({ file, line: item.line });
      labelDefs.set(item.key, list);
    }
    for (const item of refs(text)) for (const key of item.keys) refUses.push({ key, file, line: item.line, command: item.command });
    for (const item of cites(text)) for (const key of item.keys) citeUses.push({ key, file, line: item.line });
  }
  const bibKeys = new Map();
  for (const [file, { text }] of entry.files) {
    if (!/\.bib$/i.test(file)) continue;
    for (const item of bibEntries(text)) {
      const list = bibKeys.get(item.key) || [];
      list.push({ file, line: item.line, fields: item.fields, type: item.type });
      bibKeys.set(item.key, list);
    }
  }
  return { profile, nodes, edges, missing, labelDefs, refUses, citeUses, bibKeys };
}

// ── Static checks (no AI): used by the agent's tools and the Project Completion Review ───────────────────────

const ACRONYM_OK = new Set(['PDF', 'URL', 'HTML', 'USA', 'UK', 'EU', 'AI', 'ID', 'OK', 'TODO', 'FIXME', 'XXX', 'LaTeX', 'TeX', 'BibTeX', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII']);
const VARIANTS = [
  ['dataset', 'data set', 'data-set'], ['fine-tuning', 'finetuning', 'fine tuning'], ['pre-training', 'pretraining', 'pre training'],
  ['state-of-the-art', 'state of the art'], ['real-time', 'realtime', 'real time'], ['e-mail', 'email'], ['web site', 'website'],
  ['multi-head', 'multihead', 'multi head'], ['hyper-parameter', 'hyperparameter', 'hyper parameter'], ['back-propagation', 'backpropagation'],
  ['large language model', 'large-language model'], ['zero-shot', 'zero shot', 'zeroshot'], ['few-shot', 'few shot', 'fewshot']
];

/** Every check that needs no model: [{ category, severity, file, line, original, replacement?, explanation }]. */
export async function staticIssues(projectId, { only } = {}) {
  const graph = await projectGraph(projectId);
  const entry = state(projectId);
  const issues = [];
  const add = (issue) => issues.push({ id: `${issue.category}:${issue.file}:${issue.line}:${issues.length}`, severity: 'warning', ...issue });
  const want = (category) => !only || only.includes(category);
  const texFiles = [...entry.files.keys()].filter((file) => /\.(tex|ltx|txt)$/i.test(file) && (/\.(tex|ltx)$/i.test(file) || /\\(section|begin|documentclass)/.test(entry.files.get(file).text)));

  if (want('cross-references')) {
    for (const use of graph.refUses) {
      if (!graph.labelDefs.has(use.key)) add({ category: 'cross-references', severity: 'critical', file: use.file, line: use.line, original: `\\${use.command}{${use.key}}`, explanation: `There is no \\label{${use.key}} in the project, so this prints “??”.` });
    }
    const used = new Set(graph.refUses.map((use) => use.key));
    for (const [key, defs] of graph.labelDefs) {
      if (defs.length > 1) for (const def of defs.slice(1)) add({ category: 'cross-references', severity: 'critical', file: def.file, line: def.line, original: `\\label{${key}}`, explanation: `\\label{${key}} is defined ${defs.length} times (first in ${defs[0].file}:${defs[0].line}); references go to the last one.` });
      if (!used.has(key)) add({ category: 'unused-labels', severity: 'info', file: defs[0].file, line: defs[0].line, original: `\\label{${key}}`, explanation: 'This label is never referenced.' });
    }
    // \ref to an equation label: \eqref is the usual form with amsmath.
    for (const use of graph.refUses) {
      if (use.command === 'ref' && /^eq(n|uation)?[:.-]/i.test(use.key)) add({ category: 'equation-references', severity: 'info', file: use.file, line: use.line, original: `\\ref{${use.key}}`, replacement: `\\eqref{${use.key}}`, explanation: 'Equations are usually referenced with \\eqref (adds the parentheses).' });
    }
  }
  if (want('citations')) {
    const bibUsed = new Set(graph.citeUses.map((use) => use.key));
    const hasBib = graph.bibKeys.size > 0 || [...entry.files.values()].some(({ text }) => /\\bibitem/.test(text));
    const bibitems = new Set([...entry.files.values()].flatMap(({ text }) => Array.from(text.matchAll(/\\bibitem\s*(?:\[[^\]]*\])?\{([^}]+)\}/g), (m) => m[1])));
    for (const use of graph.citeUses) {
      if (use.key === '*') continue;
      if (!graph.bibKeys.has(use.key) && !bibitems.has(use.key)) add({ category: 'citations', severity: 'critical', file: use.file, line: use.line, original: use.key, explanation: hasBib ? `No bibliography entry has the key “${use.key}”.` : 'The project has no bibliography file with this key.' });
    }
    for (const [key, defs] of graph.bibKeys) {
      if (defs.length > 1) for (const def of defs.slice(1)) add({ category: 'bibliography', severity: 'warning', file: def.file, line: def.line, original: key, explanation: `Duplicate BibTeX key “${key}” (also in ${defs[0].file}:${defs[0].line}).` });
      if (!bibUsed.has(key) && !bibUsed.has('*')) add({ category: 'bibliography', severity: 'info', file: defs[0].file, line: defs[0].line, original: key, explanation: 'This reference is never cited.' });
      const fields = defs[0].fields;
      const needs = { article: ['author', 'title', 'journal', 'year'], inproceedings: ['author', 'title', 'booktitle', 'year'], book: ['title', 'year'], misc: ['title'] }[defs[0].type] || ['title'];
      const lacking = needs.filter((field) => !fields[field] && !(field === 'year' && fields.date) && !(field === 'author' && fields.editor) && !(field === 'journal' && fields.journaltitle));
      if (lacking.length) add({ category: 'bibliography', severity: 'warning', file: defs[0].file, line: defs[0].line, original: key, explanation: `@${defs[0].type}{${key}} is missing: ${lacking.join(', ')}.` });
    }
    // The same title twice under different keys.
    const titles = new Map();
    for (const [key, defs] of graph.bibKeys) {
      const title = String(defs[0].fields.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (title.length < 12) continue;
      if (titles.has(title)) add({ category: 'bibliography', severity: 'warning', file: defs[0].file, line: defs[0].line, original: key, explanation: `Same title as “${titles.get(title)}” — probably a duplicate reference.` });
      else titles.set(title, key);
    }
  }
  if (want('files')) {
    for (const item of graph.missing) add({ category: item.command === 'includegraphics' ? 'figures' : 'files', severity: 'critical', file: item.file, line: item.line, original: `\\${item.command}{${item.target}}`, explanation: `${item.target} is not in the project.` });
  }
  for (const file of texFiles) {
    const text = entry.files.get(file).text;
    const lines = text.split('\n');
    if (want('captions')) {
      for (const env of environments(text, ['figure', 'figure*', 'table', 'table*'])) {
        if (!env.caption) add({ category: 'captions', severity: 'warning', file, line: env.begin, original: `\\begin{${env.name}}`, explanation: `This ${env.name.replace('*', '')} has no \\caption.` });
        if (!env.label) add({ category: 'captions', severity: 'info', file, line: env.begin, original: `\\begin{${env.name}}`, explanation: `This ${env.name.replace('*', '')} has no \\label, so it can't be referenced.` });
        else if (env.caption) {
          const body = text.slice(env.from, env.to);
          if (body.indexOf('\\label') < body.indexOf('\\caption')) add({ category: 'captions', severity: 'warning', file, line: env.begin, original: `\\label{${env.label}}`, explanation: '\\label comes before \\caption, so references point at the section, not the float. Put \\label after \\caption.' });
        }
      }
    }
    if (want('todos') || want('placeholders')) {
      lines.forEach((line, index) => {
        if (/(%.*\b(TODO|FIXME|XXX)\b)|\\todo\b|\\(TODO|fixme)\b/i.test(line)) add({ category: 'todos', severity: 'warning', file, line: index + 1, original: line.trim().slice(0, 200), explanation: 'A TODO is still in the text.' });
        if (/\blorem ipsum\b|\[(citation needed|cite|ref|TBD|TBA|placeholder)\]|\?\?\?|\bXX+\b(?!X)|\\lipsum/i.test(stripComment(line))) add({ category: 'placeholders', severity: 'critical', file, line: index + 1, original: line.trim().slice(0, 200), explanation: 'A placeholder is still in the text.' });
      });
    }
    if (want('typography')) {
      lines.forEach((line, index) => {
        const code = stripComment(line);
        if (/(^|[^\\])"[A-Za-z]/.test(code) && !/\\begin\{(verbatim|lstlisting|minted)/.test(code)) add({ category: 'typography', severity: 'info', file, line: index + 1, original: code.trim().slice(0, 160), explanation: "A straight double quote: LaTeX uses ``…'' (or \\enquote{…})." });
        if (/[a-z]\s+\\(cite|ref|eqref)\{/.test(code)) add({ category: 'typography', severity: 'info', file, line: index + 1, original: code.match(/\S+\s+\\(cite|ref|eqref)\{[^}]*\}/)?.[0] || code.trim().slice(0, 120), replacement: (code.match(/\S+\s+\\(cite|ref|eqref)\{[^}]*\}/)?.[0] || '').replace(/\s+\\/, '~\\'), explanation: 'Use a non-breaking space (~) before \\cite/\\ref so the number never starts a line.' });
        if (/ {2,}[.,;:]| [.,;:](?!\d)/.test(code.replace(/^\s+/, '')) && !/[&$\\]/.test(code)) add({ category: 'typography', severity: 'info', file, line: index + 1, original: code.trim().slice(0, 160), explanation: 'A space before punctuation.' });
      });
    }
  }
  if (want('acronyms') || want('terminology')) {
    const body = texFiles.map((file) => ({ file, text: entry.files.get(file).text }));
    const defined = new Set();
    for (const { text } of body) {
      for (const match of text.matchAll(/\(([A-Z][A-Za-z]{1,8})\)/g)) { defined.add(match[1]); defined.add(match[1].replace(/s$/, '')); }
      for (const match of text.matchAll(/\\(?:newacronym|acro|DeclareAcronym)\s*(?:\[[^\]]*\])?\{([^}]+)\}/g)) defined.add(match[1]);
    }
    const firstUse = new Map();
    for (const { file, text } of body) {
      prose(text).split('\n').forEach((line, index) => {
        for (const match of line.matchAll(/\b([A-Z]{2,7})s?\b/g)) {
          const word = match[1];
          if (ACRONYM_OK.has(word) || defined.has(word) || firstUse.has(word)) continue;
          firstUse.set(word, { file, line: index + 1 });
        }
      });
    }
    if (want('acronyms')) for (const [word, at] of firstUse) add({ category: 'acronyms', severity: 'info', file: at.file, line: at.line, original: word, explanation: `The acronym ${word} is used without being spelled out, e.g. “Full Name (${word})”, at its first use.` });
    if (want('terminology')) {
      for (const group of VARIANTS) {
        const found = group.map((variant) => {
          const re = new RegExp(`\\b${variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}\\b`, 'i');
          const hit = body.find(({ text }) => re.test(prose(text)));
          return hit ? { variant, file: hit.file, line: prose(hit.text).split('\n').findIndex((line) => re.test(line)) + 1 } : null;
        }).filter(Boolean);
        if (found.length > 1) {
          add({ category: 'terminology', severity: 'warning', file: found[1].file, line: found[1].line, original: found[1].variant, replacement: found[0].variant,
            explanation: `The project writes both “${found.map((item) => item.variant).join('” and “')}”. Pick one spelling throughout.` });
        }
      }
      // -ise / -ize mixed (British and American spelling).
      const ise = []; const ize = [];
      for (const { file, text } of body) {
        prose(text).split('\n').forEach((line, index) => {
          for (const match of line.matchAll(/\b([a-z]{3,}i)(s|z)(e|es|ed|ing|ation|ations)\b/g)) {
            if (/^(ra|prai|wi|si|noi|exerci|advertis|compri|surpri|desp|superv|televi|revi|exerc|devi|precis|conc|cru)/.test(match[1])) continue;
            (match[2] === 's' ? ise : ize).push({ word: match[0], file, line: index + 1 });
          }
        });
      }
      if (ise.length >= 2 && ize.length >= 2) {
        const minority = ise.length < ize.length ? ise : ize;
        for (const hit of minority.slice(0, 12)) add({ category: 'terminology', severity: 'info', file: hit.file, line: hit.line, original: hit.word, explanation: `The project mixes British (-ise) and American (-ize) spellings; most of it uses ${ise.length < ize.length ? '-ize' : '-ise'}.` });
      }
    }
  }
  if (want('notation')) {
    // The same letter set as a vector in several ways (\mathbf{x}, \boldsymbol{x}, \bm{x}, \vec{x}).
    const styles = new Map();
    for (const file of texFiles) {
      entry.files.get(file).text.split('\n').forEach((line, index) => {
        for (const match of stripComment(line).matchAll(/\\(mathbf|boldsymbol|bm|vec|mathbfit)\s*\{?\s*\\?([A-Za-z]+)\s*\}?/g)) {
          const key = match[2];
          const list = styles.get(key) || new Map();
          if (!list.has(match[1])) list.set(match[1], { file, line: index + 1 });
          styles.set(key, list);
        }
      });
    }
    for (const [symbol, list] of styles) {
      if (list.size < 2) continue;
      const [[firstStyle], [secondStyle, at]] = [...list.entries()];
      add({ category: 'notation', severity: 'warning', file: at.file, line: at.line, original: `\\${secondStyle}{${symbol}}`, replacement: `\\${firstStyle}{${symbol}}`, explanation: `${symbol} is written both as \\${firstStyle}{${symbol}} and \\${secondStyle}{${symbol}}; use one notation.` });
    }
  }
  if (want('duplicates')) {
    const seen = new Map();
    for (const file of texFiles) {
      const text = entry.files.get(file).text;
      const at = lineIndex(text);
      // Paragraphs = runs of prose lines; headings, labels and environment markers end a paragraph.
      const lines = text.split('\n');
      const isBreak = (line) => !line.trim() || /^\s*(%|\\(part|chapter|section|subsection|subsubsection|paragraph|label|begin|end|caption|includegraphics|centering|item)\b)/.test(line);
      for (let i = 0; i < lines.length; i++) {
        if (isBreak(lines[i])) continue;
        let j = i;
        while (j < lines.length && !isBreak(lines[j])) j++;
        const paragraph = lines.slice(i, j).join('\n');
        const norm = prose(paragraph).replace(/\s+/g, ' ').trim().toLowerCase();
        if (norm.length > 100) {
          const hit = seen.get(norm);
          if (hit) add({ category: 'duplicates', severity: 'warning', file, line: i + 1, original: paragraph.trim().slice(0, 200), explanation: `The same paragraph is also in ${hit.file}:${hit.line}.` });
          else seen.set(norm, { file, line: i + 1 });
        }
        i = j;
      }
    }
  }
  return issues;
}

// ── Retrieval ────────────────────────────────────────────────────────────────────────────────────────────────

/** Text of the last compiled PDF, page by page (via pdftotext when it is installed). */
export async function pdfPages(projectId) {
  const entry = await refreshProject(projectId);
  const dir = path.join(entry.root, '.compile', 'last');
  const pdf = (await fs.readdir(dir).catch(() => [])).find((name) => name.endsWith('.pdf'));
  if (!pdf) return { available: false, reason: 'Compile the project first.', pages: [] };
  const file = path.join(dir, pdf);
  const stat = await fs.stat(file);
  const sig = `${stat.size}:${stat.mtimeMs}`;
  if (entry.pdf.sig === sig) return { available: true, pages: entry.pdf.pages };
  const text = await new Promise((resolve) => {
    execFile('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { maxBuffer: 40 * 1024 * 1024, timeout: 30000, env: { ...process.env, PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin:/Library/TeX/texbin` } },
      (error, stdout) => resolve(error ? null : stdout));
  });
  if (text === null) return { available: false, reason: 'pdftotext (poppler) is not installed, so the PDF text can’t be read. Install it with “brew install poppler”.', pages: [] };
  entry.pdf = { sig, pages: text.split('\f').map((page, index) => ({ page: index + 1, text: page.trim() })).filter((page) => page.text) };
  entry.index.replace('#pdf', entry.pdf.pages.map((page) => ({
    id: `#pdf#${page.page}`, title: `PDF page ${page.page}`, text: page.text.slice(0, 5000), meta: { file: '#pdf', page: page.page, line: 0, kind: 'pdf', labels: [], keys: [] }
  })));
  return { available: true, pages: entry.pdf.pages };
}

let embedFailures = 0;
async function queryVectorFor(index, query, signal) {
  const settings = await getSettings();
  const { endpoint, model, hasKey } = settings.rag.embeddings;
  if (!endpoint || !model || embedFailures > 3) return undefined;
  const loopback = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(endpoint);
  if (settings.privacy.localOnly && !loopback) return undefined;
  try {
    const embed = embeddingClient({ endpoint, model, key: hasKey ? await readKey('embeddings', signal) : '' });
    await index.embedMissing(embed, signal);
    const [vector] = await embed([query], signal);
    embedFailures = 0;
    return vector;
  } catch {
    embedFailures++;
    return undefined;
  }
}

/** Project retrieval with metadata filters: kinds (text, equation, figure, table, bib, macro, preamble, pdf), files. */
export async function searchProject(projectId, query, { limit = 8, kinds, files, boostFiles, signal } = {}) {
  const entry = await refreshProject(projectId);
  if (kinds?.includes('pdf')) await pdfPages(projectId).catch(() => {});
  const filter = (chunk) => (!kinds || kinds.includes(chunk.meta.kind)) && (!files || files.includes(chunk.meta.file)) && (kinds?.includes('pdf') || chunk.meta.kind !== 'pdf');
  const queryVector = await queryVectorFor(entry.index, query, signal);
  return entry.index.search(query, { limit, filter, queryVector, boostFiles });
}

export async function projectFiles(projectId) {
  const entry = await refreshProject(projectId);
  return { text: [...entry.files.keys()].sort(), assets: entry.assets };
}

export async function stateFor(projectId) {
  return refreshProject(projectId);
}
