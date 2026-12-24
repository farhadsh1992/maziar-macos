// Which headings are unfolded in the PDF window's outline, per project. Everything is folded until the reader
// opens it; what they opened stays open across compiles and restarts (synced pref, see uiSettings.ts).
export const OUTLINE_OPEN_KEY = 'numenor-pdf-outline-open-v1';
const MAX_PROJECTS = 40;
const MAX_LENGTH = 19000; // the server keeps values up to 20000 characters

function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** One key per heading that survives a recompile: its title under its parents' titles (not its position or page),
 *  plus a count when the same heading repeats under the same parent. */
export function outlineKeys(items: { title: string }[], parents: number[]): string[] {
  const paths: string[] = [];
  const seen = new Map<string, number>();
  items.forEach((item, idx) => {
    const base = `${parents[idx] >= 0 ? paths[parents[idx]] : ''}\n${item.title.replace(/\s+/g, ' ').trim()}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    paths.push(count ? `${base}\t${count}` : base);
  });
  return paths.map(hash);
}

/** [project id, opened heading keys], most recently changed first. */
type Stored = [string, string[]][];

function readAll(): Stored {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(OUTLINE_OPEN_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is [string, string[]] =>
      Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1]));
  } catch { return []; }
}

export function loadOpened(projectId: string): Set<string> {
  return new Set(readAll().find(([id]) => id === projectId)?.[1] ?? []);
}

export function saveOpened(projectId: string, opened: Set<string>) {
  const rest = readAll().filter(([id]) => id !== projectId);
  const next: Stored = (opened.size ? [[projectId, [...opened]] as [string, string[]], ...rest] : rest).slice(0, MAX_PROJECTS);
  while (next.length > 1 && JSON.stringify(next).length > MAX_LENGTH) next.pop();
  try { localStorage.setItem(OUTLINE_OPEN_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}
