import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { readJson } from '../utils/fsUtils.js';

const pending = new Map();

export function updateProjectMetadata(root, update, rollback) {
  const filename = path.join(root, 'project.json');
  const job = (pending.get(root) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const current = await readJson(filename);
    const next = await update(current);
    if (next === current) return current;
    const staged = path.join(root, `.numenor-project-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(staged, JSON.stringify(next, null, 2), 'utf8');
      await fs.rename(staged, filename);
    } catch (error) {
      await rollback?.();
      throw error;
    } finally {
      await fs.rm(staged, { force: true }).catch(() => {});
    }
    return next;
  });
  pending.set(root, job);
  return job.finally(() => { if (pending.get(root) === job) pending.delete(root); });
}

export function writingStatus(value) {
  if (!value || !['todo', 'in-progress', 'done'].includes(value.status)) return null;
  const date = value.date ?? '';
  if (typeof date !== 'string') return null;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date) : null;
  if (date && (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)) return null;
  const note = value.note ?? '';
  if (typeof note !== 'string' || note.length > 2000) return null;
  return { status: value.status, date, note };
}

export function remapWritingStatuses(meta, from, to) {
  const entries = Object.entries(meta.writingStatuses ?? {});
  const matches = (file) => file === from || file.startsWith(from + '/');
  if (!entries.some(([file]) => matches(file))) return meta;
  return {
    ...meta,
    writingStatuses: Object.fromEntries(entries.flatMap(([file, status]) =>
      !matches(file) ? [[file, status]] : to ? [[to + file.slice(from.length), status]] : []
    ))
  };
}

export function validSourceComment(comment) {
  return comment && typeof comment.id === 'string' && typeof comment.file === 'string'
    && Number.isSafeInteger(comment.from) && comment.from >= 0
    && Number.isSafeInteger(comment.line) && comment.line >= 1
    && typeof comment.quote === 'string' && comment.quote.length > 0
    && typeof comment.note === 'string';
}

export function remapSourceComments(meta, from, to) {
  if (!Array.isArray(meta.sourceComments)) return meta;
  const matches = (file) => file === from || file.startsWith(from + '/');
  const comments = meta.sourceComments.filter(validSourceComment);
  if (!comments.some((comment) => matches(comment.file))) return meta;
  return {
    ...meta,
    sourceComments: comments.flatMap((comment) => !matches(comment.file) ? [comment]
      : to ? [{ ...comment, file: to + comment.file.slice(from.length) }] : [])
  };
}

// Tags (Settings → Tags): the project's own list of tags — a name, a colour and a description each — put on
// sections (both Outlines) and on TXT files (Project Files). All kept in project.json, so they travel with the
// project: `tagLibrary`, `sectionTags` { file: { heading title: [tag id] } } and `fileTags` { file: [tag id] }.
export const TAG_COLORS = ['gold', 'red', 'orange', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];

export function tagLibrary(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.flatMap((tag) => {
    if (!tag || typeof tag.id !== 'string' || !/^[\w-]{1,40}$/.test(tag.id) || seen.has(tag.id)) return [];
    const name = typeof tag.name === 'string' ? tag.name.trim().slice(0, 40) : '';
    if (!name) return [];
    seen.add(tag.id);
    return [{
      id: tag.id, name,
      color: TAG_COLORS.includes(tag.color) ? tag.color : 'gold',
      description: typeof tag.description === 'string' ? tag.description.trim().slice(0, 400) : ''
    }];
  }).slice(0, 60);
}

/** Tag ids that exist in the library, without repeats. */
export function tagIds(value, library) {
  const known = new Set(library.map((tag) => tag.id));
  return Array.isArray(value) ? [...new Set(value.filter((id) => typeof id === 'string' && known.has(id)))] : [];
}

/** The stored tags with anything malformed or no longer in the library left out. */
export function projectTags(meta) {
  const library = tagLibrary(meta?.tagLibrary);
  const sectionTags = {};
  for (const [file, headings] of Object.entries(meta?.sectionTags ?? {})) {
    if (!headings || typeof headings !== 'object') continue;
    for (const [title, ids] of Object.entries(headings)) {
      const clean = tagIds(ids, library);
      if (clean.length) (sectionTags[file] ??= {})[title] = clean;
    }
  }
  const fileTags = {};
  for (const [file, ids] of Object.entries(meta?.fileTags ?? {})) {
    const clean = tagIds(ids, library);
    if (clean.length) fileTags[file] = clean;
  }
  return { library, sectionTags, fileTags };
}

/** Section and file tags follow a renamed or moved file (or folder), and go with a deleted one. */
export function remapTags(meta, from, to) {
  const matches = (file) => file === from || file.startsWith(from + '/');
  const move = (record) => Object.fromEntries(Object.entries(record ?? {}).flatMap(([file, value]) =>
    !matches(file) ? [[file, value]] : to ? [[to + file.slice(from.length), value]] : []));
  const touched = Object.keys(meta.sectionTags ?? {}).some(matches) || Object.keys(meta.fileTags ?? {}).some(matches);
  return touched ? { ...meta, sectionTags: move(meta.sectionTags), fileTags: move(meta.fileTags) } : meta;
}
