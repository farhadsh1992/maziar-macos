// Requests to change files ("change [htbp] into [t!] for all figures in 11-evaluation.txt"): recognising them, showing
// the model the places in the *whole* file that matter (not only the lines around the cursor), and reading the
// ooshee-edit blocks it answers with.
import path from 'node:path';

// Common slips of the keyboard count too: a request with "chnage" is still a request to change.
const VERB = 'change|chnage|cahnge|chagne|chang|replace|repalce|replce|rename|convert|swap|switch|substitute|update|modify|edit|set|turn|move|remove|delete|fix|correct|make|put|add|insert|apply';
const CHANGE = new RegExp(`\\b(${VERB})\\b`, 'i');
const REPLACING = /\b(change|chnage|cahnge|chagne|replace|repalce|replce|rename|convert|swap|switch|substitute|remove|delete)\b/i;
const FROM_TO = /\S+\s*(?:->|→|=>|\b(?:into|with|to|by)\b)\s*\S+/i;
const QUESTION = /^\s*(how|what|why|when|where|which|who|is|are|does|do|did|explain|describe)\b/i;
export const EVERY = /\b(all|every|each|everywhere|throughout|any|both)\b/i;
const THIS_FILE = /\b(this|the|current|open)\s+(file|chapter|section|document)\b|\bhere\b/i;

/** Project text files the message names: by path, file name, or name without its extension (when that is distinctive). */
export function namedFiles(message, files) {
  const text = message.toLowerCase();
  const has = (name) => {
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
      if (!/[\w-]/.test(text[at - 1] || ' ') && !/[\w-]/.test(text[at + name.length] || ' ')) return true;
    }
    return false;
  };
  const byPath = files.filter((file) => has(file.toLowerCase()));
  if (byPath.length) return byPath;
  return files.filter((file) => {
    const base = path.posix.basename(file).toLowerCase();
    const stem = base.replace(/\.[^.]+$/, '');
    return has(base) || (/[\d_-]/.test(stem) && stem.length >= 5 && has(stem));
  });
}

/**
 * The files a request wants changed, or null when it isn't one. A request without a file name counts only when it
 * says which text becomes which, about the open file ("change htbp into t! for all tables").
 */
export function changeTargets(message, { files, openFile, intent }) {
  if (QUESTION.test(message)) return null;
  const verb = CHANGE.test(message);
  // "Add references for X" is a literature search; "change all citations to \citep" is an edit.
  if (intent === 'cite' && !REPLACING.test(message)) return null;
  const named = namedFiles(message, files);
  if (named.length) return verb || FROM_TO.test(message) ? named.slice(0, 4) : null;
  if (!openFile || !files.includes(openFile)) return null;
  return REPLACING.test(message) && FROM_TO.test(message) || (verb && THIS_FILE.test(message)) ? [openFile] : null;
}

const STRUCTURES = [
  [/\b(figures?|images?|pictures?|graphics?|plots?)\b/i, /\\begin\{(?:sub|wrap|sideways)?figure\*?\}|\\includegraphics|\\graphicspath/],
  [/\b(tables?|tabulars?)\b/i, /\\begin\{(?:(?:sideways|wrap|long)?table|tabular[xy]?)\*?\}/],
  [/\b(equations?|formulas?)\b/i, /\\begin\{(?:equation|align|gather|multline)\*?\}/],
  [/\b(algorithms?)\b/i, /\\begin\{algorithm\w*\*?\}/],
  [/\b(citations?|cites?|references?)\b/i, /\\\w*cite\w*\*?[[{]|\\(?:auto|eq|c|C)?ref\{/],
  [/\b(labels?)\b/i, /\\label\{/],
  [/\b(captions?)\b/i, /\\caption/],
  [/\b((?:sub)*sections?|headings?|titles?|chapters?)\b/i, /\\(?:chapter|(?:sub)*section|paragraph)\*?[[{]/]
];

/** The literal texts a request is about: quoted ones, ones with symbols (Figures/, \citep), and X in "X into Y". */
export function literals(message, files = []) {
  const names = new Set(files.flatMap((file) => [file, path.posix.basename(file), path.posix.basename(file).replace(/\.[^.]+$/, '')]).map((name) => name.toLowerCase()));
  const found = new Set();
  const add = (value) => {
    const clean = String(value || '').replace(/^[“”"'`‘’(]+|[“”"'`‘’),.;:]+$/g, '');
    if (clean.length >= 2 && !names.has(clean.toLowerCase())) found.add(clean);
  };
  for (const match of message.matchAll(/[“"`]([^“”"`\n]{1,200})[”"`]/g)) add(match[1]);
  for (const word of message.split(/\s+/)) if (/[\\/[\]{}_^$!]/.test(word)) add(word);
  for (const match of message.matchAll(/(\S+)\s*(?:->|→|=>|\b(?:into|with|to|by)\b)/gi)) if (!/^(it|them|this|that|these|those|want|have|need)$/i.test(match[1])) add(match[1]);
  return [...found].slice(0, 12);
}

/**
 * What the model sees of a file: all of it, numbered, when it fits; otherwise every line that matters for the request
 * with its neighbours, and how often each literal text occurs. null when nothing in a long file matches.
 */
export function fileExcerpt(text, message, budget, files = []) {
  const lines = text.split('\n');
  const numbered = (from, to) => lines.slice(from, to).map((line, i) => `${from + i + 1}: ${line}`).join('\n');
  const words = literals(message, files);
  const counts = words.map((word) => {
    const at = lines.flatMap((line, i) => (line.toLowerCase().includes(word.toLowerCase()) ? [i + 1] : []));
    return { word, at };
  }).filter((item) => item.at.length);
  const note = counts.map(({ word, at }) => `“${word}” is on ${at.length} line${at.length === 1 ? '' : 's'}: ${at.slice(0, 60).join(', ')}${at.length > 60 ? ', …' : ''}`).join('\n');
  const whole = numbered(0, lines.length);
  if (whole.length <= budget) return { text: whole, note, whole: true, from: 1, to: lines.length };
  const patterns = STRUCTURES.filter(([asked]) => asked.test(message)).map(([, re]) => re);
  const literal = new Set(counts.flatMap((item) => item.at.map((line) => line - 1)));
  const structural = lines.flatMap((line, i) => (patterns.some((re) => re.test(line)) ? [i] : []));
  const shown = new Set();
  let used = 0;
  const show = (i) => {
    if (i < 0 || i >= lines.length || shown.has(i)) return true;
    const size = lines[i].length + 8;
    if (used + size > budget) return false;
    shown.add(i);
    used += size;
    return true;
  };
  // First the lines themselves, then their neighbours while there is room.
  const centres = [...literal, ...structural];
  for (const i of centres) if (!show(i)) break;
  for (const i of centres) if (!show(i - 1) || !show(i + 1)) break;
  if (!shown.size) return null;
  const order = [...shown].sort((a, b) => a - b);
  const out = [];
  order.forEach((i, k) => {
    if (k && i !== order[k - 1] + 1) out.push('…');
    out.push(`${i + 1}: ${lines[i]}`);
  });
  return { text: out.join('\n'), note, whole: false, from: order[0] + 1, to: order[order.length - 1] + 1 };
}

// ── Reading edit blocks ──

/** JSON with LaTeX in it is often under-escaped ("\begin" reads as a backspace, "\includegraphics" is an error). */
function repairJson(body) {
  let out = '';
  let inString = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (!inString) { if (c === '"') inString = true; out += c; continue; }
    if (c === '"') { inString = false; out += c; continue; }
    if (c === '\n') { out += '\\n'; continue; }
    if (c === '\r') continue;
    if (c === '\t') { out += '\\t'; continue; }
    if (c !== '\\') { out += c; continue; }
    const rest = body.slice(i + 1);
    if (/^["\\/]/.test(rest) || /^u[0-9a-f]{4}/i.test(rest)) { out += c + rest[0]; i++; continue; }
    // A newline or tab escape, unless it starts a command such as \newline, \nu, \textbf, \toprule.
    if (/^n(?!(?:ewline|ewcommand|ewpage|oindent|ocite|onumber|otag|abla|eq|u|ot|ode|ormalsize|um)\b)/.test(rest) || /^t(?![a-zA-Z])/.test(rest)) { out += c + rest[0]; i++; continue; }
    out += '\\\\';
  }
  return out;
}

const editsOf = (spec) => (Array.isArray(spec?.edits) ? spec.edits : spec?.find ? [{ find: spec.find, replace: spec.replace, line: spec.line, all: spec.all }] : [])
  .filter((edit) => edit && typeof edit === 'object' && [edit.find, edit.append, edit.prepend].some((value) => typeof value === 'string' && value))
  .map((edit) => ({ ...edit, ...(typeof edit.find === 'string' ? { replace: String(edit.replace ?? '') } : {}) }));

/** { path, explanation, edits } from the inside of an ooshee-edit block; throws when it can't be read. */
export function parseEditBlock(body) {
  let strict = null;
  let repaired = null;
  try { strict = JSON.parse(body); } catch { /* try the repaired text */ }
  try { repaired = JSON.parse(repairJson(body)); } catch { /* the strict one may do */ }
  // Backspaces and form feeds never occur in LaTeX: they are \b… and \f… commands that lost their backslash.
  const lost = /[\b\f\v]|\t(?=ext|able|oprule|itle|imes|heta|au\b|ikz)|\r(?=ef|ule|ight|ow|enew)|\n(?=ewline|ewcommand|oindent|ocite|abla)/;
  const damaged = strict && editsOf(strict).some((edit) => [edit.find, edit.replace, edit.append, edit.prepend].some((value) => typeof value === 'string' && lost.test(value)));
  const spec = strict && !(damaged && repaired) ? strict : repaired;
  if (!spec || typeof spec !== 'object' || typeof spec.path !== 'string') throw new Error('A proposed edit could not be read.');
  return { path: spec.path.trim(), explanation: String(spec.explanation || ''), edits: editsOf(spec) };
}

export const EDIT_RULE = [
  'To change a project file, add one fenced block per file in this exact form (nothing is written until the author approves):',
  '```ooshee-edit',
  '{"path": "chapters/intro.tex", "explanation": "why", "edits": [{"find": "exact text copied from the file", "replace": "new text"}]}',
  '```',
  '"find" must be copied exactly from the file, without the "12: " line numbers. It is JSON: write every backslash twice (\\\\begin).',
  'For the same change in many places use one edit with "all": true, which changes every occurrence of "find" in that file:',
  '{"find": "[htbp]", "replace": "[t!]", "all": true}. Otherwise "find" must occur once, or add "line": the line number of the one you mean.'
].join('\n');

export const EDIT_TASK = [
  'The author wants the file itself changed, not a snippet or advice. Reply with one short sentence on what you change, then the ooshee-edit block(s).',
  'Cover every place the request is about, including its variants (e.g. [htbp], [!htbp] and [h] when placements are to be changed); use "all": true for repeated text.',
  'Change nothing else. Do not say that it is done: the author still approves it. If there is nothing to change, say why in one sentence, without a block.'
].join(' ');
