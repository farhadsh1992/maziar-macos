// The lock password (backend services/lockService.js): the dialog that asks for it when a locked file is deleted,
// renamed, moved or unlocked, and its field in Settings → General. The password is asked every time, never kept.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SafetyError, getLockPasswordSet, setLockPassword } from '../api/client';
import { IconLock } from './icons';

type Ask = { mode: 'enter' | 'set'; path: string; submit: (password: string) => Promise<void>; cancel: () => void };

/**
 * `run(action)` calls action() and, when the answer is that a password is needed, asks for it and tries again.
 * Resolves to undefined when the dialog is cancelled; other errors are thrown. Render `dialog` once.
 */
export function useLockPassword() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const run = useCallback(<T,>(action: (password?: string) => Promise<T>): Promise<T | undefined> => new Promise((resolve, reject) => {
    const prompt = (error: SafetyError) => {
      const mode = error.code === 'no-password' ? 'set' : 'enter';
      setAsk({
        mode,
        path: error.lock,
        cancel: () => { setAsk(null); resolve(undefined); },
        submit: async (password) => {
          if (mode === 'set') await setLockPassword(password);
          try {
            const result = await action(password);
            setAsk(null);
            resolve(result);
          } catch (failure) {
            if (failure instanceof SafetyError && failure.code === 'wrong-password') throw failure; // shown in the dialog
            setAsk(null);
            reject(failure);
          }
        }
      });
    };
    action().then(resolve, (error) => {
      if (error instanceof SafetyError && (error.code === 'locked' || error.code === 'no-password')) prompt(error);
      else reject(error);
    });
  }), []);
  return { run, dialog: ask && <LockDialog ask={ask} /> };
}

function LockDialog({ ask }: { ask: Ask }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);
  const setting = ask.mode === 'set';
  const submit = async () => {
    if (setting && password !== repeat) { setError(t('The two passwords are different.')); return; }
    setBusy(true);
    setError('');
    try {
      await ask.submit(password);
    } catch (failure) {
      setError(t((failure as Error).message));
      setBusy(false);
      setPassword('');
      setRepeat('');
      field.current?.focus();
    }
  };
  return (
    <div className="modal-backdrop nm-lock-backdrop" onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); ask.cancel(); } }}>
      <form className="modal nm-lock-modal" role="dialog" aria-modal="true" aria-label={setting ? t('Choose a lock password') : t('Lock password')}
        onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="modal-header"><div><IconLock size={15} /> {setting ? t('Choose a lock password') : t('Lock password')}</div></div>
        <div className="modal-body">
          <p>{setting
            ? t('You need it to unlock, delete, rename or move locked files. It is the same for all projects on this computer.')
            : ask.path ? t('“{{path}}” is locked. Enter the lock password to go on.', { path: ask.path }) : t('Enter the lock password to go on.')}</p>
          <input ref={field} className="input" type="password" autoFocus autoComplete={setting ? 'new-password' : 'off'} value={password}
            aria-label={t('Lock password')} placeholder={setting ? t('New password (at least 4 characters)') : t('Lock password')}
            onChange={(event) => setPassword(event.target.value)} />
          {setting && <input className="input" type="password" autoComplete="new-password" value={repeat} aria-label={t('Repeat the password')}
            placeholder={t('Repeat the password')} onChange={(event) => setRepeat(event.target.value)} />}
          {error && <div className="nm-lock-error" role="alert">{error}</div>}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn ghost" disabled={busy} onClick={ask.cancel}>{t('Cancel')}</button>
          <button type="submit" className="btn nm-primary" disabled={busy || !password || (setting && password.length < 4)}>{t('Continue')}</button>
        </div>
      </form>
    </div>
  );
}

/** Settings → General. */
export function LockPasswordField() {
  const { t } = useTranslation();
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { getLockPasswordSet().then(setIsSet).catch(() => {}); }, []);
  if (isSet === null) return null;
  return (
    <form className="field nm-lock-field" onSubmit={async (event) => {
      event.preventDefault();
      setNote('');
      try {
        await setLockPassword(password, isSet ? current : undefined);
        setIsSet(true);
        setCurrent('');
        setPassword('');
        setNote(t('Lock password saved.'));
      } catch (error) { setNote(t((error as Error).message)); }
    }}>
      <label>{t('Lock password')}</label>
      <div className="nm-lock-row">
        {isSet && <input className="input" type="password" autoComplete="off" value={current} aria-label={t('Current password')}
          placeholder={t('Current password')} onChange={(event) => setCurrent(event.target.value)} />}
        <input className="input" type="password" autoComplete="new-password" value={password} aria-label={t('New password (at least 4 characters)')}
          placeholder={t('New password (at least 4 characters)')} onChange={(event) => setPassword(event.target.value)} />
        <button className="btn small" disabled={password.length < 4 || (isSet && !current)}>{isSet ? t('Change') : t('Set')}</button>
      </div>
      {note && <div className="nm-lock-note" role="status">{note}</div>}
      <div className="muted">{t('Right-click a file or folder in Project Files → Lock. Locked files can be edited, but deleting, renaming, moving or unlocking them asks for this password.')}</div>
    </form>
  );
}
