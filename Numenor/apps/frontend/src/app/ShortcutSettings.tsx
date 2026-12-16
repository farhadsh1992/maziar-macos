import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { chatPrefixes } from '../latex/chatPrefixes';
import {
  DEFAULT_SHORTCUTS, FIXED_SHORTCUTS, SHORTCUTS, formatKey, keyFromEvent, sameKey, type ShortcutId, type Shortcuts
} from './shortcuts';

// Settings → Shortcuts: change the editor's keyboard shortcuts (app/shortcuts.ts).
export default function ShortcutSettings({ shortcuts, onChange }: { shortcuts: Shortcuts; onChange: (next: Shortcuts) => void }) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [message, setMessage] = useState('');
  const prefixes = chatPrefixes();

  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') { setRecording(null); setMessage(''); return; }
      const key = keyFromEvent(event);
      if (!key) {
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
          setMessage(t('Use Cmd, Ctrl or Alt together with a key (or a function key). Esc cancels.'));
        }
        return;
      }
      const taken = SHORTCUTS.find((item) => item.id !== recording && sameKey(shortcuts[item.id], key));
      if (taken) {
        setMessage(t('{{key}} is already used for “{{name}}”. Change that one first.', { key: formatKey(key), name: t(taken.label) }));
        return;
      }
      const fixed = FIXED_SHORTCUTS.find(([other]) => sameKey(other, key));
      setMessage(fixed ? t('{{key}} now replaces “{{name}}”.', { key: formatKey(key), name: t(fixed[1]) }) : '');
      onChange({ ...shortcuts, [recording]: key });
      setRecording(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, shortcuts, onChange, t]);

  return (
    <fieldset className="nm-latex-settings nm-shortcuts">
      <legend>{t('Keyboard shortcuts')}</legend>
      <p className="muted">{t('Click Change, then press the new keys. Esc cancels. Shortcuts work in the editor and are saved in this browser.')}</p>
      <table className="nm-shortcuts-table">
        <tbody>
          {SHORTCUTS.map((item) => (
            <tr key={item.id}>
              <td>
                <strong>{t(item.label)}</strong>{item.prefix && <> <code>{prefixes[item.prefix]}</code></>}
                <div className="muted">{t(item.note)}</div>
              </td>
              <td className="nm-shortcut-key">
                {recording === item.id ? <span className="nm-shortcut-recording">{t('Press keys…')}</span>
                  : shortcuts[item.id] ? <kbd>{formatKey(shortcuts[item.id])}</kbd> : <span className="muted">{t('None')}</span>}
              </td>
              <td className="nm-shortcut-actions">
                <button type="button" className="btn small" onClick={() => { setMessage(''); setRecording(recording === item.id ? null : item.id); }}>
                  {recording === item.id ? t('Cancel') : t('Change')}
                </button>
                <button type="button" className="btn small ghost" disabled={!shortcuts[item.id]}
                  onClick={() => { setRecording(null); onChange({ ...shortcuts, [item.id]: '' }); }}>{t('None')}</button>
                <button type="button" className="btn small ghost" disabled={shortcuts[item.id] === DEFAULT_SHORTCUTS[item.id]}
                  title={DEFAULT_SHORTCUTS[item.id] ? formatKey(DEFAULT_SHORTCUTS[item.id]) : t('None')}
                  onClick={() => {
                    setRecording(null);
                    const key = DEFAULT_SHORTCUTS[item.id];
                    const taken = SHORTCUTS.find((other) => other.id !== item.id && sameKey(shortcuts[other.id], key));
                    if (taken) { setMessage(t('{{key}} is already used for “{{name}}”. Change that one first.', { key: formatKey(key), name: t(taken.label) })); return; }
                    onChange({ ...shortcuts, [item.id]: key });
                  }}>{t('Default')}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {message && <p role="status" className="nm-shortcut-message">{message}</p>}
      <div className="nm-ai-actions">
        <button type="button" className="btn ghost" onClick={() => { setRecording(null); setMessage(''); onChange({ ...DEFAULT_SHORTCUTS }); }}>
          {t('Restore all defaults')}
        </button>
      </div>
      <p className="nm-ch-sub">{t('Fixed shortcuts')}</p>
      <table className="nm-shortcuts-table nm-shortcuts-fixed">
        <tbody>
          {FIXED_SHORTCUTS.map(([key, name]) => (
            <tr key={key}><td>{t(name)}</td><td className="nm-shortcut-key"><kbd>{formatKey(key)}</kbd></td></tr>
          ))}
        </tbody>
      </table>
    </fieldset>
  );
}
