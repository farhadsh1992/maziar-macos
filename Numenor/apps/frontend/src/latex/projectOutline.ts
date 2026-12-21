// The Outline of the whole project, in reading order: starting at the main file, the headings of each file with
// the headings of every \input / \include / \subfile spliced in where it is included. .tex files that nothing
// includes come after. Each item knows its file, so clicking one can open that file (EditorPage).
import { parseLatexStructure, type LatexHeading } from './structure';

export type ProjectOutlineItem = LatexHeading & { file: string; column: number };

const includeCommand = /\\(?:input|include|subfile|subfileinclude)\s*\{([^{}]+)\}/g;

/** The text with every % comment blanked out (same length, so positions still match). */
function withoutComments(text: string) {
  return text.replace(/(^|[^\\])(%.*)$/gm, (_, before: string, comment: string) => before + ' '.repeat(comment.length));
}

/** The project file an \input{target} means: LaTeX looks relative to the main file's folder; also try the includer's. */
function resolveInclude(target: string, includer: string, root: string, files: Set<string>) {
  const clean = target.trim().replace(/^\.\//, '').replace(/^\//, '');
  const folders = [root.includes('/') ? root.slice(0, root.lastIndexOf('/')) : '', includer.includes('/') ? includer.slice(0, includer.lastIndexOf('/')) : ''];
  for (const folder of folders) {
    for (const name of [clean, `${clean}.tex`]) {
      const candidate = folder ? `${folder}/${name}` : name;
      if (files.has(candidate)) return candidate;
    }
  }
  return '';
}

const isTex = (path: string) => /\.(tex|ltx)$/i.test(path);

export async function buildProjectOutline(options: {
  root: string;
  files: string[];
  read: (path: string) => Promise<string | undefined>;
}): Promise<ProjectOutlineItem[]> {
  const fileSet = new Set(options.files);
  const visited = new Set<string>();
  const items: ProjectOutlineItem[] = [];

  async function walk(file: string, depth: number) {
    if (visited.has(file) || depth > 12) return;
    visited.add(file);
    const text = await options.read(file);
    if (text === undefined) return;
    const headings = parseLatexStructure(text).headings;
    const lineStarts = [0];
    for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) lineStarts.push(at + 1);
    const includes: { pos: number; file: string }[] = [];
    const source = withoutComments(text);
    for (let match; (match = includeCommand.exec(source));) {
      const target = resolveInclude(match[1], file, options.root, fileSet);
      if (target) includes.push({ pos: match.index, file: target });
    }
    includeCommand.lastIndex = 0;
    const appendixAt = source.search(/\\appendix(?![a-zA-Z@])/);
    const events = [
      ...headings.map((heading) => ({ pos: heading.pos, heading, include: '', appendix: false })),
      ...includes.map((include) => ({ pos: include.pos, heading: undefined, include: include.file, appendix: false })),
      // \appendix letters the headings after it, including those of files \input after it.
      ...(appendixAt >= 0 ? [{ pos: appendixAt, heading: undefined, include: '', appendix: true }] : [])
    ].sort((a, b) => a.pos - b.pos);
    for (const event of events) {
      if (event.appendix) {
        inAppendix = true;
      } else if (event.heading) {
        const start = lineStarts[event.heading.line - 1] ?? 0;
        items.push({ ...event.heading, ...(inAppendix ? { appendix: true } : {}), file, column: event.heading.pos - start });
      } else {
        await walk(event.include, depth + 1);
      }
    }
  }

  let inAppendix = false;
  if (options.root) await walk(options.root, 0);
  inAppendix = false;
  // Files nothing includes (or no main file): after the main document, by path.
  for (const file of options.files.filter(isTex).sort((a, b) => a.localeCompare(b))) await walk(file, 0);
  return items;
}
