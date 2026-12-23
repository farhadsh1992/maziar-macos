// LaTeX reading helpers for OO-shee: comments, structure, labels, references, citations, file dependencies, macros
// and BibTeX entries — with line numbers, so every finding can point at its place in the source.
// These are deliberately tolerant scanners, not a TeX engine: they read what authors actually write.

/** The line without its comment (an unescaped % to the end of the line). */
export function stripComment(line) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (line[i] === '%') return line.slice(0, i);
  }
  return line;
}

/** The text with comments blanked out but every line kept, so offsets and line numbers still match the file. */
export function uncomment(text) {
  return text.split('\n').map((line) => {
    const kept = stripComment(line);
    return kept + ' '.repeat(line.length - kept.length);
  }).join('\n');
}

/** Line number (1-based) of each offset, via a sorted table of line starts. */
export function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

export const SECTION_LEVELS = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };
const SECTION_RE = /\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g;

/** Headings of a .tex file: [{ level, kind, title, line, offset }]. */
export function headings(text) {
  const clean = uncomment(text);
  const at = lineIndex(clean);
  return Array.from(clean.matchAll(SECTION_RE), (match) => ({
    kind: match[1], level: SECTION_LEVELS[match[1]], title: match[2].replace(/\s+/g, ' ').trim(), line: at(match.index), offset: match.index
  }));
}

const each = (re, text, map) => {
  const clean = uncomment(text);
  const at = lineIndex(clean);
  return Array.from(clean.matchAll(re), (match) => map(match, at(match.index)));
};

export const labels = (text) => each(/\\label\s*\{([^{}]+)\}/g, text, (m, line) => ({ key: m[1].trim(), line }));

const REF_RE = /\\(ref|eqref|autoref|cref|Cref|pageref|nameref|vref|Vref|labelcref|subref)\*?\s*\{([^{}]+)\}/g;
export const refs = (text) => each(REF_RE, text, (m, line) => ({ command: m[1], keys: m[2].split(',').map((key) => key.trim()).filter(Boolean), line }));

const CITE_RE = /\\((?:[a-zA-Z]*cite[a-zA-Z]*|nocite))\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^{}]+)\}/g;
export const cites = (text) => each(CITE_RE, text, (m, line) => ({ command: m[1], keys: m[2].split(',').map((key) => key.trim()).filter(Boolean), line }));

const DEP_RE = /\\(input|include|subfile|includegraphics|bibliography|addbibresource|usepackage|RequirePackage|documentclass|includepdf|lstinputlisting|includestandalone)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g;
/** \input / \include / \includegraphics / \bibliography / \addbibresource / \usepackage / \documentclass … */
export const dependencies = (text) => each(DEP_RE, text, (m, line) => ({
  command: m[1], targets: m[2].split(',').map((target) => target.trim()).filter(Boolean), line
}));

/** \newcommand, \renewcommand, \DeclareMathOperator, \def, \newenvironment: { name, args, body, line }. */
export function macros(text) {
  const out = [];
  const clean = uncomment(text);
  const at = lineIndex(clean);
  const re = /\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s*\{?\\([a-zA-Z@]+)\}?\s*(?:\[(\d)\])?(?:\[[^\]]*\])?\s*\{/g;
  for (const match of clean.matchAll(re)) {
    const body = balanced(clean, match.index + match[0].length - 1);
    out.push({ name: `\\${match[1]}`, args: Number(match[2] || 0), body: body.slice(0, 200), line: at(match.index) });
  }
  for (const match of clean.matchAll(/\\DeclareMathOperator\*?\s*\{\\([a-zA-Z]+)\}\s*\{([^{}]*)\}/g)) {
    out.push({ name: `\\${match[1]}`, args: 0, body: match[2], line: at(match.index), operator: true });
  }
  for (const match of clean.matchAll(/\\def\\([a-zA-Z@]+)/g)) out.push({ name: `\\${match[1]}`, args: 0, body: '', line: at(match.index) });
  for (const match of clean.matchAll(/\\(?:re)?newenvironment\s*\{([^{}]+)\}/g)) out.push({ name: match[1], env: true, args: 0, body: '', line: at(match.index) });
  return out;
}

/** The contents of a {...} group starting at the "{" at `start`. */
export function balanced(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(start + 1, i);
  }
  return text.slice(start + 1);
}

/** Environments: { name, begin, end (lines), from, to (offsets), label?, caption? } — figure, table, equation … */
export function environments(text, names = ['figure', 'figure*', 'table', 'table*', 'equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*', 'algorithm', 'tikzpicture', 'theorem', 'lemma', 'definition', 'proof', 'abstract']) {
  const clean = uncomment(text);
  const at = lineIndex(clean);
  const out = [];
  const stack = [];
  for (const match of clean.matchAll(/\\(begin|end)\s*\{([^{}]+)\}/g)) {
    const name = match[2].trim();
    if (!names.includes(name)) continue;
    if (match[1] === 'begin') stack.push({ name, from: match.index });
    else {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name !== name) continue;
        const open = stack.splice(i, 1)[0];
        const to = match.index + match[0].length;
        const body = clean.slice(open.from, to);
        const caption = body.match(/\\caption\s*(?:\[[^\]]*\])?\s*\{/);
        out.push({
          name, from: open.from, to, begin: at(open.from), end: at(to),
          label: body.match(/\\label\s*\{([^{}]+)\}/)?.[1]?.trim() || '',
          caption: caption ? balanced(body, caption.index + caption[0].length - 1).replace(/\s+/g, ' ').trim() : ''
        });
        break;
      }
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

/** Unbalanced braces and \begin/\end pairs: [{ line, message }]. A cheap check before compiling. */
export function syntaxProblems(text) {
  const clean = uncomment(text);
  const at = lineIndex(clean);
  const problems = [];
  let depth = 0;
  let opened = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '{') { depth++; opened.push(i); }
    else if (ch === '}') {
      if (depth === 0) problems.push({ line: at(i), message: 'A closing brace } without an opening one.' });
      else { depth--; opened.pop(); }
    }
  }
  for (const offset of opened.slice(0, 5)) problems.push({ line: at(offset), message: 'An opening brace { that is never closed.' });
  const stack = [];
  for (const match of clean.matchAll(/\\(begin|end)\s*\{([^{}]+)\}/g)) {
    const name = match[2].trim();
    if (match[1] === 'begin') stack.push({ name, line: at(match.index) });
    else if (!stack.length) problems.push({ line: at(match.index), message: `\\end{${name}} without a matching \\begin.` });
    else if (stack[stack.length - 1].name !== name) {
      const open = stack.pop();
      problems.push({ line: at(match.index), message: `\\end{${name}} closes \\begin{${open.name}} (line ${open.line}).` });
    } else stack.pop();
  }
  for (const open of stack.slice(0, 5)) problems.push({ line: open.line, message: `\\begin{${open.name}} is never closed.` });
  return problems;
}

/** BibTeX entries: [{ key, type, fields: { title, author, year, doi … }, line, raw }]. */
export function bibEntries(text) {
  const at = lineIndex(text);
  const out = [];
  const re = /@([a-zA-Z]+)\s*[{(]\s*([^,\s]+)\s*,/g;
  for (const match of text.matchAll(re)) {
    const type = match[1].toLowerCase();
    if (['comment', 'preamble', 'string'].includes(type)) continue;
    const start = match.index;
    const open = text.indexOf(match[0].includes('(') ? '(' : '{', start);
    let depth = 0;
    let end = text.length;
    for (let i = open; i < text.length; i++) {
      if (text[i] === '{' || text[i] === '(') depth++;
      else if ((text[i] === '}' || text[i] === ')') && --depth === 0) { end = i + 1; break; }
    }
    const raw = text.slice(start, end);
    const fields = {};
    for (const field of raw.matchAll(/(\w+)\s*=\s*(?:\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}|"([^"]*)"|(\d+))/g)) {
      fields[field[1].toLowerCase()] = (field[2] ?? field[3] ?? field[4] ?? '').replace(/\s+/g, ' ').trim();
    }
    out.push({ key: match[2], type, fields, line: at(start), raw });
  }
  return out;
}

/** Plain prose from LaTeX for reading and spell checks: commands dropped, arguments of text commands kept. */
export function prose(text) {
  return uncomment(text)
    .replace(/\\begin\{(equation|align|gather|multline|eqnarray|math|displaymath|tikzpicture|verbatim|lstlisting|minted)\*?\}[\s\S]*?\\end\{\1\*?\}/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^$\n]*\$|\\\([\s\S]*?\\\)/g, ' ')
    .replace(/\\(?:cite[a-zA-Z]*|ref|eqref|autoref|cref|Cref|label|includegraphics|input|include|url|href|usepackage|documentclass|bibliography\w*|addbibresource)\*?(?:\[[^\]]*\])*\{[^{}]*\}/g, ' ')
    .replace(/\\[a-zA-Z@]+\*?/g, ' ')
    .replace(/[{}~\\&#^_]/g, ' ');
}

/** The paragraph (text between blank lines) after `lineNumber`, skipping comment-only lines. */
export function paragraphAfter(text, lineNumber) {
  const lines = text.split('\n');
  let i = lineNumber; // 0-based index of the line after the command line
  while (i < lines.length && (!lines[i].trim() || /^\s*%/.test(lines[i]))) i++;
  const start = i;
  while (i < lines.length && lines[i].trim() && !/^\s*%%/.test(lines[i])) i++;
  return { text: lines.slice(start, i).join('\n'), from: start + 1, to: i };
}

/** The section that contains `lineNumber`: its title and line range. */
export function sectionAt(text, lineNumber) {
  const list = headings(text);
  let current = null;
  for (const heading of list) {
    if (heading.line <= lineNumber && heading.level <= 3) current = heading;
  }
  if (!current) return { title: '', from: 1, to: text.split('\n').length };
  const next = list.find((heading) => heading.line > current.line && heading.level <= current.level);
  return { title: current.title, kind: current.kind, from: current.line, to: next ? next.line - 1 : text.split('\n').length };
}
