// "Why is there no PDF?" — turns the log of a compile that produced nothing into one cause a person can act on:
// what is wrong, in which file and line, and how to fix it. The editor shows it in a window (CompileFailure.tsx).
//
// TeX reports some mistakes far from where they are: an unclosed { is only noticed at the end of the file, and
// is then blamed on the \input line in the main file. For those, the source is read to find the real place.
import { promises as fs } from 'fs';
import path from 'path';
import { listFilesRecursive } from '../utils/fsUtils.js';
import { safeJoin } from '../utils/pathUtils.js';

const SOURCE = /\.(tex|ltx|txt)$/i;
const FILE_LINE = /^(.+?\.(?:tex|ltx|txt|sty|cls|bib|bbl|aux|toc|lof|lot|out)):(\d+): (.*)$/;
const EXCERPT_CHARS = 1200;

/** The output of the final TeX run (earlier passes repeat the same errors). */
function lastPass(log) {
  const re = /^This is (?:pdfTeX|XeTeX|LuaTeX|LuaHBTeX|e-TeX|TeX|Tectonic)/gm;
  let start = 0;
  for (let m = re.exec(log); m; m = re.exec(log)) start = m.index;
  return log.slice(start);
}

function parseErrors(log) {
  const lines = lastPass(log).split(/\r?\n/);
  const errors = [];
  const seen = new Set();
  lines.forEach((text, i) => {
    const located = text.match(FILE_LINE);
    if (!located && !text.startsWith('! ')) return;
    const context = [];
    for (let j = i + 1; j < Math.min(i + 10, lines.length); j += 1) {
      if (FILE_LINE.test(lines[j]) || lines[j].startsWith('! ')) break;
      context.push(lines[j]);
      if (/^l\.\d+/.test(lines[j])) break;
    }
    const at = context.map((c) => c.match(/^l\.(\d+)/)).find(Boolean);
    const message = (located ? located[3] : text.slice(2)).replace(/^LaTeX Error: /, '').trim();
    const file = located ? located[1].replace(/^(\.\/)+/, '') : undefined;
    const line = located ? Number(located[2]) : at ? Number(at[1]) : undefined;
    // "Emergency stop" and "Fatal error" only say that TeX gave up, not why.
    if (/^(Emergency stop|==> Fatal error)/.test(message)) return;
    const key = `${file}|${line}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    errors.push({ file, line, message, context: context.join('\n').trim() });
  });
  return errors;
}

/** Where a % starts a comment in this line, or -1 (\% is a percent sign, \\% is a line break and a comment). */
function commentStart(line) {
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '\\') i += 1;
    else if (line[i] === '%') return i;
  }
  return -1;
}

/** The { without a matching } in `lines`, in order. */
function openBraces(lines) {
  const open = [];
  lines.forEach((text, index) => {
    const end = commentStart(text);
    const code = end < 0 ? text : text.slice(0, end);
    for (let i = 0; i < code.length; i += 1) {
      if (code[i] === '\\') i += 1;
      else if (code[i] === '{') open.push({ line: index + 1, column: i });
      else if (code[i] === '}') open.pop();
    }
  });
  return open;
}

export async function explainCompileFailure(projectRoot, log, { missing = [], timedOut = false, mainFile } = {}) {
  const cache = new Map();
  const read = async (file) => {
    if (!file) return null;
    if (!cache.has(file)) {
      let lines = null;
      try { lines = (await fs.readFile(safeJoin(projectRoot, file), 'utf8')).split(/\r?\n/); } catch { /* not a project file */ }
      cache.set(file, lines);
    }
    return cache.get(file);
  };

  const errors = parseErrors(log || '');

  // The file read by the \input / \include on this line, if there is one.
  const inputAt = async (file, line) => {
    const text = (await read(file))?.[line - 1] || '';
    const end = commentStart(text);
    const name = (end < 0 ? text : text.slice(0, end)).match(/\\(?:input|include|subfile)\s*\{([^}]+)\}/)?.[1]?.trim().replace(/^(\.\/)+/, '');
    if (!name) return null;
    for (const candidate of [name, `${name}.tex`]) if (await read(candidate)) return candidate;
    return null;
  };

  const unclosedBrace = async (error) => {
    const endOfFile = /^File ended/.test(error.message);
    // At the end of the main file TeX has no file open any more, so it names none.
    const file = (endOfFile && await inputAt(error.file, error.line)) || error.file || mainFile;
    const lines = await read(file);
    const open = lines ? openBraces(endOfFile ? lines : lines.slice(0, error.line)) : [];
    const brace = endOfFile ? open[0] : open[open.length - 1];
    if (!brace) {
      return {
        file, line: endOfFile ? undefined : error.line, title: 'A { is never closed',
        explain: 'LaTeX kept reading, looking for the } that ends a command, and never found it.',
        fix: 'Look for a command such as \\caption{…}, \\textbf{…} or \\footnote{…} without its closing }.'
      };
    }
    const text = lines[brace.line - 1];
    const command = text.slice(0, brace.column).match(/\\[A-Za-z@]+\*?(?:\[[^\]]*\])?$/)?.[0].replace(/\[.*$/, '');
    const what = command ? `${command}{` : 'a {';
    const hidden = commentStart(text);
    const inComment = hidden > brace.column && text.slice(hidden).includes('}');
    return {
      file, line: brace.line,
      title: command ? `${command}{…} is never closed` : 'A { is never closed',
      explain: inComment
        ? `The } that should close ${what} is after a % on this line. Everything after % is a comment, so LaTeX doesn’t see that }.`
        : `LaTeX kept reading, looking for the } that closes ${what} opened on this line, and never found it.`,
      fix: inComment ? 'Put the closing } before the %.' : 'Add the missing } where the text of this command ends.'
    };
  };

  const unclosedEnvironment = async (error) => {
    const [, name, line, other] = error.message.match(/\\begin\{([^}]+)\} on input line (\d+) ended by \\end\{([^}]+)\}/);
    const begins = async (file) => ((await read(file))?.[Number(line) - 1] || '').includes(`\\begin{${name}}`);
    let file = error.file && await begins(error.file) ? error.file : undefined;
    if (!file) {
      const files = await listFilesRecursive(projectRoot).catch(() => []);
      const hits = [];
      for (const item of files) if (item.type === 'file' && SOURCE.test(item.path) && await begins(item.path)) hits.push(item.path);
      if (hits.length === 1) [file] = hits;
    }
    return {
      file: file || error.file, line: file ? Number(line) : error.line,
      title: `\\begin{${name}} is never closed`,
      explain: `\\begin{${name}} on line ${line} should be closed by \\end{${name}}, but LaTeX reached \\end{${other}} first.`,
      fix: `Add \\end{${name}} where it ends, or check that the \\begin and \\end names match.`
    };
  };

  const RULES = [
    [/^(File ended|Paragraph ended|Forbidden control sequence found) .*while scanning|^Paragraph ended before/, unclosedBrace],
    [/\\begin\{[^}]+\} on input line \d+ ended by \\end\{[^}]+\}/, unclosedEnvironment],
    [/^File [`'"]([^'"]+)['"] not found/, (e, m) => ({
      title: `${m[1]} is missing`,
      explain: `The document uses ${m[1]}, but LaTeX can’t find it.`,
      fix: /\.(sty|cls)$/.test(m[1]) ? 'Install the package in your TeX distribution, or check the name.' : 'Check the name and folder, or add the file to the project.'
    })],
    [/^TeX capacity exceeded/, () => ({
      title: 'LaTeX ran out of memory',
      explain: 'This is usually a command that calls itself without end, not a document that is too large.',
      fix: 'Check the \\newcommand or \\renewcommand definitions used on this line.'
    })],
    [/^Missing \\begin\{document\}/, () => ({
      title: 'Text before \\begin{document}',
      explain: 'LaTeX found text in the preamble, where only settings and packages are allowed.',
      fix: 'Move the text below \\begin{document}, or add \\begin{document} if it is missing.'
    })],
    [/requires either XeTeX or LuaTeX|fontspec.*(XeTeX|LuaTeX)/i, () => ({
      title: 'This document needs XeLaTeX or LuaLaTeX',
      explain: 'It uses a package that doesn’t work with pdfLaTeX.',
      fix: 'Choose XeLaTeX or LuaLaTeX in the menu next to Compile.'
    })]
  ];
  const ruleFor = (error) => {
    for (const [pattern, explain] of RULES) {
      const match = error.message.match(pattern);
      if (match) return { explain, match };
    }
    return null;
  };

  // The first error of a kind that stops LaTeX is the cause; the ones after it are usually its consequences.
  let cause = errors.find((error) => ruleFor(error)) || errors[0];
  let found = null;
  if (cause) {
    const rule = ruleFor(cause);
    found = rule ? await rule.explain(cause, rule.match) : {
      title: cause.message.slice(0, 160),
      explain: 'LaTeX stopped without making a PDF. This is the first error it reported.',
      fix: 'Fix this line and compile again. Later errors are often caused by the first one.'
    };
  } else if (missing.length) {
    found = {
      title: `${missing[0].file} is missing`, explain: `The document uses ${missing[0].file}, but LaTeX can’t find it.`,
      fix: 'Check the name and folder, or add the file to the project.'
    };
  } else if (/No pages of output/.test(log || '')) {
    found = {
      title: 'The document is empty', explain: 'LaTeX finished, but there was nothing to put on a page.',
      fix: 'Add some text between \\begin{document} and \\end{document}.'
    };
  } else {
    found = {
      title: 'LaTeX stopped without making a PDF', explain: 'The log doesn’t name a specific error.',
      fix: 'Open the full log and look at its last lines.'
    };
  }
  if (timedOut) {
    found.explain = `LaTeX was still running after the time limit and was stopped. ${cause ? `This is the most likely reason. ${found.explain}` : 'The document probably sends it into an endless loop.'}`;
    if (!cause) { found.title = 'LaTeX got stuck'; found.fix = 'Look for an environment that is never closed, such as \\begin{longtable} without \\end{longtable}.'; }
  }

  const file = found.file ?? cause?.file;
  const line = 'line' in found ? found.line : cause?.line;
  const source = line ? await read(file) : null;
  const excerpt = source
    ? source.slice(Math.max(0, line - 2), line + 1).map((text, i) => ({ line: Math.max(1, line - 1) + i, text: text.slice(0, EXCERPT_CHARS) }))
    : [];
  return {
    title: found.title, explain: found.explain, fix: found.fix, file, line, excerpt,
    message: cause ? [`${cause.file ? `${cause.file}:${cause.line}: ` : ''}${cause.message}`, cause.context].filter(Boolean).join('\n').slice(0, 2000) : '',
    otherErrors: Math.max(0, errors.length - 1)
  };
}
