// OO-shee's chat history: the project's earlier chats by day, with a search over their names. Opening one continues it.
import { useState } from 'react';
import type { ConversationSummary } from './api';

type Props = {
  items: ConversationSummary[];
  current: string;
  /** An answer is being written: switching chats waits until it is there. */
  busy: boolean;
  onOpen: (id: string) => void;
  onRename: (item: ConversationSummary, title: string) => void;
  onDelete: (item: ConversationSummary) => void;
  onClose: () => void;
};

function dayOf(value: string) {
  const date = new Date(value);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(value).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function ChatHistory({ items, current, busy, onOpen, onRename, onDelete, onClose }: Props) {
  const [query, setQuery] = useState('');
  const chats = items.filter((item) => item.count > 0);
  const shown = chats.filter((item) => (item.title || '').toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="oo-history" role="region" aria-label="Chat history">
      <div className="oo-history-head">
        <b>Chat history</b>
        <button type="button" className="nm-icon-btn borderless" onClick={onClose} title="Close the history" aria-label="Close the history">✕</button>
      </div>
      {chats.length > 5 && <input className="input oo-history-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search chats…" aria-label="Search chats" />}
      <div className="oo-history-list">
        {!shown.length && <div className="muted">{chats.length ? 'No chat with this name.' : 'No earlier chats in this project yet.'}</div>}
        {shown.map((item, index) => (
          <div key={item.id}>
            {(!index || dayOf(shown[index - 1].updated) !== dayOf(item.updated)) && <div className="oo-history-day">{dayOf(item.updated)}</div>}
            <div className={`oo-history-item${item.id === current ? ' on' : ''}`}>
              <button type="button" className="oo-link" disabled={busy} title={item.title} onClick={() => onOpen(item.id)}>
                <span>{item.title || 'Chat'}</span>
                <small className="muted">{new Date(item.updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {item.count} messages</small>
              </button>
              <button type="button" className="oo-mini" title="Rename" aria-label={`Rename ${item.title}`} onClick={() => {
                const title = window.prompt('Name of the chat', item.title);
                if (title?.trim()) onRename(item, title.trim());
              }}>✎</button>
              <button type="button" className="oo-mini" title="Delete" aria-label={`Delete ${item.title}`} disabled={busy} onClick={() => {
                if (window.confirm(`Delete “${item.title || 'this chat'}”?`)) onDelete(item);
              }}>🗑</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
