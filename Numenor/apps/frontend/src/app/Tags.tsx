// Maziar: tags — the project's own list (Settings → Tags: a name, a colour and a description each), put on
// sections in both Outlines and on TXT files in Project Files. Stored in project.json (backend
// routes/projects.js PUT /api/projects/:id/tags), so they travel with the project.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { ProjectTags, TagColor, TagDef } from '../api/client';

export const TAG_COLORS: TagColor[] = ['gold', 'red', 'orange', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
export const emptyTags: ProjectTags = { library: [], sectionTags: {}, fileTags: {} };

/** A heading title as both Outlines can match it: the PDF's bookmarks are plain text, the editor's may differ in
 *  spaces, case, quotes or leftover TeX. */
export function normalTitle(title: string) {
  return title.normalize('NFKC').replace(/\\[a-zA-Z@]+\*?/g, ' ').replace(/[{}~$`'"“”‘’]/g, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The tags on a section of `file`. */
export function sectionTagIds(data: ProjectTags, file: string, title: string) {
  return data.sectionTags[file]?.[title] ?? [];
}

/** The tags of a PDF bookmark: matched by title, also without a leading number ("2.1 Method" → "Method"). */
export function pdfTagIds(byTitle: Map<string, string[]>, title: string) {
  return byTitle.get(normalTitle(title)) ?? byTitle.get(normalTitle(title.replace(/^\s*\d+(?:\.\d+)*\.?\s+/, ''))) ?? [];
}

/** For the PDF's outline, which knows titles but not files: the tags of the first section with that title. */
export function tagsByTitle(data: ProjectTags) {
  const map = new Map<string, string[]>();
  for (const headings of Object.values(data.sectionTags)) {
    for (const [title, ids] of Object.entries(headings)) {
      const key = normalTitle(title);
      if (!map.has(key)) map.set(key, ids);
    }
  }
  return map;
}

export function TagChips({ ids, library, active, onPick }: {
  ids: string[]; library: TagDef[];
  /** The tag the list is filtered by (shown pressed). */
  active?: string;
  /** Clicking a chip (e.g. to filter the Outline by it). */
  onPick?: (id: string) => void;
}) {
  const tags = ids.map((id) => library.find((tag) => tag.id === id)).filter((tag): tag is TagDef => Boolean(tag));
  if (!tags.length) return null;
  return (
    <span className="nm-tag-chips">
      {tags.map((tag) => {
        const title = tag.description ? `${tag.name} — ${tag.description}` : tag.name;
        return onPick
          ? <span key={tag.id} role="button" tabIndex={-1} className={`nm-tag-chip nm-tag-${tag.color}${active === tag.id ? ' active' : ''}`}
              title={title} aria-pressed={active === tag.id}
              onClick={(event) => { event.stopPropagation(); event.preventDefault(); onPick(tag.id); }}>{tag.name}</span>
          : <span key={tag.id} className={`nm-tag-chip nm-tag-${tag.color}`} title={title}>{tag.name}</span>;
      })}
    </span>
  );
}

/** A small menu at (x, y): tick the tags this item carries. */
export function TagMenu({ x, y, title, library, selected, onChange, onManage, onClose, readOnly }: {
  x: number; y: number; title: string; library: TagDef[]; selected: string[]; readOnly?: boolean;
  onChange: (ids: string[]) => void | Promise<void>;
  onManage?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const [chosen, setChosen] = useState(selected);
  const [error, setError] = useState('');
  useEffect(() => setChosen(selected), [selected]);
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8))
    });
  }, [x, y, library.length]);
  useEffect(() => {
    const away = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } };
    window.addEventListener('mousedown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  const toggle = async (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id];
    setChosen(next);
    setError('');
    try { await onChange(next); } catch (err) { setChosen(chosen); setError(err instanceof Error ? err.message : String(err)); }
  };
  return createPortal(
    <div ref={ref} className="nm-tag-menu" role="menu" aria-label={t('Tags for {{title}}', { title })}
      style={{ left: position.left, top: position.top }} onContextMenu={(event) => event.preventDefault()}>
      <div className="nm-tag-menu-title" title={title}>{t('Tags')} · {title}</div>
      {library.length === 0 && <div className="nm-tag-menu-empty">{t('No tags yet. Make some in Settings → Tags.')}</div>}
      {library.map((tag) => (
        <button key={tag.id} type="button" role="menuitemcheckbox" aria-checked={chosen.includes(tag.id)}
          className="nm-tag-menu-item" disabled={readOnly} title={tag.description || undefined}
          onClick={() => { void toggle(tag.id); }}>
          <span className="nm-tag-menu-check" aria-hidden="true">{chosen.includes(tag.id) ? '✓' : ''}</span>
          <span className={`nm-tag-dot nm-tag-${tag.color}`} aria-hidden="true" />
          <span className="nm-tag-menu-name">{tag.name}</span>
          {tag.description && <span className="nm-tag-menu-desc">{tag.description}</span>}
        </button>
      ))}
      {error && <div className="nm-tag-menu-error" role="alert">{error}</div>}
      {onManage && !readOnly && <>
        <div className="nm-tag-menu-sep" />
        <button type="button" className="nm-tag-menu-item" onClick={() => { onClose(); onManage(); }}>
          <span className="nm-tag-menu-check" aria-hidden="true">＋</span>{t('New or edit tags…')}
        </button>
      </>}
    </div>,
    document.body
  );
}

const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Settings → Tags: the project's tag list. Saves when a tag is added, changed (on leaving the field) or removed. */
export function TagLibraryEditor({ library, readOnly, save }: {
  library: TagDef[]; readOnly: boolean; save: (library: TagDef[]) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<TagDef[]>(library);
  const [status, setStatus] = useState('');
  useEffect(() => setDraft(library), [library]);
  const commit = async (next: TagDef[]) => {
    setDraft(next);
    setStatus(t('Saving…'));
    try { await save(next.filter((tag) => tag.name.trim())); setStatus(t('Saved.')); }
    catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
  };
  const edit = (id: string, change: Partial<TagDef>) => setDraft((tags) => tags.map((tag) => tag.id === id ? { ...tag, ...change } : tag));
  const changed = JSON.stringify(draft) !== JSON.stringify(library);
  return (
    <div className="nm-tag-library">
      <p className="muted">{t('Tags for this project. Put them on sections (right-click a heading in either Outline) and on TXT files (the tag button next to a TXT file in Project Files). The description shows when you rest the pointer on a tag. Clicking a tag in the Outline shows only the sections with that tag.')}</p>
      {draft.length === 0 && <p className="muted">{t('No tags yet.')}</p>}
      {draft.map((tag) => (
        <div key={tag.id} className="nm-tag-row">
          <div className="nm-tag-colors" role="radiogroup" aria-label={t('Colour')}>
            {TAG_COLORS.map((color) => (
              <button key={color} type="button" role="radio" aria-checked={tag.color === color} aria-label={color}
                disabled={readOnly} className={`nm-tag-dot nm-tag-${color}${tag.color === color ? ' chosen' : ''}`}
                onClick={() => { void commit(draft.map((item) => item.id === tag.id ? { ...item, color } : item)); }} />
            ))}
          </div>
          <input className="input nm-tag-name" value={tag.name} maxLength={40} disabled={readOnly}
            aria-label={t('Tag name')} placeholder={t('Tag name')}
            onChange={(event) => edit(tag.id, { name: event.target.value })}
            onBlur={() => { if (changed) void commit(draft); }} />
          <input className="input nm-tag-desc" value={tag.description} maxLength={400} disabled={readOnly}
            aria-label={t('Description')} placeholder={t('What this tag means (optional)')}
            onChange={(event) => edit(tag.id, { description: event.target.value })}
            onBlur={() => { if (changed) void commit(draft); }}
            onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }} />
          <button type="button" className="nm-icon-btn borderless" disabled={readOnly} aria-label={t('Remove tag {{name}}', { name: tag.name })}
            title={t('Remove this tag (it comes off every section and file)')}
            onClick={() => {
              if (window.confirm(t('Remove the tag “{{name}}”? It comes off every section and file that has it.', { name: tag.name }))) {
                void commit(draft.filter((item) => item.id !== tag.id));
              }
            }}>×</button>
        </div>
      ))}
      {!readOnly && (
        <button type="button" className="btn ghost" disabled={draft.length >= 60}
          onClick={() => setDraft((tags) => [...tags, { id: newId(), name: '', color: TAG_COLORS[tags.length % TAG_COLORS.length], description: '' }])}>
          {t('+ New tag')}
        </button>
      )}
      {status && <small className="muted" role="status">{status}</small>}
    </div>
  );
}
