// Trash at the end of Project Files (backend services/projectTrash.js): what was deleted from this project. Emptied
// items stay in their own list for one day, where they can still be brought back.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteTrashItemNow, emptyProjectTrash, getProjectTrash, restoreTrashItem, type TrashItem } from '../api/client';
import { IconFile, IconFolder, IconLock, IconTrash, IconUndo } from './icons';

type Props = {
  projectId: string;
  /** Changes whenever the file tree was loaded again: the list is then loaded again too. */
  version: unknown;
  canRestore: boolean;
  /** Emptying is for the owner, on this computer. */
  canEmpty: boolean;
  run: <T>(action: (password?: string) => Promise<T>) => Promise<T | undefined>;
  onRestored: (result: { path: string; renamed: { from: string; to: string }[] }) => Promise<void> | void;
  onStatus: (text: string) => void;
  /** A file of the tree was dragged onto the Trash. */
  onDropPath?: (path: string) => void;
};

export default function ProjectTrash({ projectId, version, canRestore, canEmpty, run, onRestored, onStatus, onDropPath }: Props) {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState<TrashItem[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; item?: TrashItem } | null>(null);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    const next = await getProjectTrash(projectId);
    if (turn === latest.current) setItems(next);
  }, [projectId]);
  useEffect(() => { load().catch(() => {}); }, [load, version]);

  const inTrash = items.filter((item) => !item.expiresAt);
  const emptied = items.filter((item) => item.expiresAt);
  const nameOf = (item: TrashItem) => item.path.split('/').pop() || item.path;

  const act = async (job: () => Promise<void>) => {
    if (busy) return;
    setMenu(null);
    setBusy(true);
    try { await job(); } catch (error) { onStatus(t((error as Error).message)); } finally {
      setBusy(false);
      load().catch(() => {});
    }
  };
  const restore = (item: TrashItem) => act(async () => { await onRestored(await restoreTrashItem(projectId, item.id)); });
  const empty = (list: TrashItem[], question: string) => act(async () => {
    if (!window.confirm(question)) return;
    if (await run((password) => emptyProjectTrash(projectId, list.map((item) => item.id), password))) {
      onStatus(t('Removed from the Trash. You can still bring it back for one day.'));
    }
  });
  const emptyAll = () => empty(inTrash, t('Empty the Trash? For one day you can still bring things back; after that they are gone for good.'));
  const removeOne = (item: TrashItem) => empty([item], t('Remove “{{name}}” from the Trash? For one day you can still bring it back; after that it is gone for good.', { name: nameOf(item) }));
  const deleteNow = (item: TrashItem) => act(async () => {
    if (!window.confirm(t('Delete “{{name}}” now? This can’t be undone.', { name: nameOf(item) }))) return;
    if (await run((password) => deleteTrashItemNow(projectId, item.id, password))) onStatus(t('“{{name}}” was deleted for good.', { name: nameOf(item) }));
  });

  const left = (item: TrashItem) => {
    const minutes = Math.max(1, Math.ceil((Date.parse(item.expiresAt!) - Date.now()) / 60000));
    return minutes >= 60 ? t('{{count}} h left', { count: Math.floor(minutes / 60) }) : t('{{count}} min left', { count: minutes });
  };
  const details = (item: TrashItem) => [
    item.path,
    item.type === 'dir' ? t('Files: {{count}}', { count: item.files }) : '',
    t('Deleted {{when}} by {{who}}', { when: new Date(item.time).toLocaleString(i18n.language), who: item.author }),
    item.replaced ? t('Older version, replaced by an upload') : ''
  ].filter(Boolean).join('\n');
  const openMenu = (event: React.MouseEvent, item?: TrashItem) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: Math.min(event.clientX, window.innerWidth - 200), y: Math.min(event.clientY, window.innerHeight - 100), item });
  };

  const row = (item: TrashItem) => (
    <div key={item.id} className="nm-trash-item" title={details(item)} onContextMenu={(event) => openMenu(event, item)}>
      {item.type === 'dir' ? <IconFolder size={14} /> : <IconFile size={14} />}
      <span className="nm-trash-name">
        {nameOf(item)}{item.locked && <IconLock size={11} />}
        <small>{item.expiresAt ? left(item) : item.path.includes('/') ? item.path.slice(0, item.path.lastIndexOf('/')) : t('project root')}</small>
      </span>
      {canRestore && <button type="button" className="icon-btn" disabled={busy} title={t('Put back')} aria-label={t('Put back {{name}}', { name: nameOf(item) })}
        onClick={() => restore(item)}><IconUndo size={14} /></button>}
      {canEmpty && <button type="button" className="icon-btn" disabled={busy}
        title={item.expiresAt ? t('Delete now') : t('Remove from Trash')}
        aria-label={item.expiresAt ? t('Delete {{name}} now', { name: nameOf(item) }) : t('Remove {{name}} from Trash', { name: nameOf(item) })}
        onClick={() => (item.expiresAt ? deleteNow(item) : removeOne(item))}><IconTrash size={14} /></button>}
    </div>
  );

  return (
    <div className="nm-trash" onContextMenu={(event) => openMenu(event)}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(Boolean(onDropPath) && !event.dataTransfer.types.includes('Files'));
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        const path = event.dataTransfer.files.length ? '' : event.dataTransfer.getData('text/plain');
        if (path) onDropPath?.(path);
      }}>
      <button type="button" className={`tree-row folder nm-trash-row${over ? ' drag-over' : ''}`} aria-expanded={open}
        onClick={() => { setOpen(!open); if (!open) load().catch(() => {}); }}>
        <span className="tree-caret">{open ? '▾' : '▸'}</span>
        <IconTrash size={16} />
        <span className="tree-label">{t('Trash')}</span>
        {inTrash.length > 0 && <span className="nm-trash-count">{inTrash.length}</span>}
      </button>
      {open && <div className="nm-trash-body">
        {items.length === 0 && <div className="nm-trash-note">{t('The Trash is empty.')}</div>}
        {inTrash.map(row)}
        {canEmpty && inTrash.length > 0 && <button type="button" className="btn small ghost nm-trash-empty" disabled={busy} onClick={emptyAll}>{t('Empty Trash')}</button>}
        {emptied.length > 0 && <>
          <div className="nm-trash-note">{t('Emptied — can still be put back for one day')}</div>
          {emptied.map(row)}
        </>}
      </div>}
      {menu && (menu.item || canEmpty) && (
        <div className="ctx-menu-backdrop" onClick={() => setMenu(null)} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setMenu(null); }}>
          <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onClick={(event) => event.stopPropagation()}>
            {menu.item && canRestore && <button type="button" className="ctx-menu-item" onClick={() => restore(menu.item!)}>{t('Put back')}</button>}
            {menu.item && canEmpty && <button type="button" className="ctx-menu-item ctx-menu-danger"
              onClick={() => (menu.item!.expiresAt ? deleteNow(menu.item!) : removeOne(menu.item!))}>{menu.item.expiresAt ? t('Delete now') : t('Remove from Trash')}</button>}
            {!menu.item && <button type="button" className="ctx-menu-item ctx-menu-danger" disabled={!inTrash.length} onClick={emptyAll}>{t('Empty Trash')}</button>}
          </div>
        </div>
      )}
    </div>
  );
}
