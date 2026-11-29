import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getCollabToken, listProjects, type ProjectMeta } from '../api/client';

type Client = { id: string; label: string; status: 'pending' | 'approved' | 'denied'; projects: string[]; canPropose: boolean };
type Access = { enabled: boolean; hasPassphrase: boolean; clients: Client[]; grants: { projectId: string }[] };
const OpenSettings = createContext<(id?: string) => void>(() => {});
export function useOpenMCPSettings() { return useContext(OpenSettings); }

async function request(body?: object): Promise<Access> {
  const response = await fetch('/api/max-agentic/settings', {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Numenor-Owner': 'review' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || 'Could not open MCP settings.');
  return data;
}

export function MCPSettingsProvider({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<Access>();
  const [selection, setSelection] = useState<string | undefined>();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<Client>();
  const [seen, setSeen] = useState<string[]>([]);
  const [ownerLocation] = useState(() => ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname));

  const show = useCallback((id?: string) => { setSelection(id); setOpen(true); }, []);
  useEffect(() => {
    if (!ownerLocation || getCollabToken()) return;
    let active = true;
    const refresh = () => request().then((data) => { if (active) setAccess(data); }).catch(() => {});
    void refresh();
    const timer = window.setInterval(refresh, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [ownerLocation]);
  useEffect(() => {
    if (!access?.enabled) { setNotice(undefined); return; }
    if (open) return;
    const next = access.clients.find((client) => client.status === 'pending' && !seen.includes(client.id));
    if (next) setNotice(next);
    else setNotice(undefined);
  }, [access, open, seen]);

  const dismiss = () => {
    if (notice) setSeen((current) => [...current, notice.id]);
    setNotice(undefined);
  };
  return <OpenSettings.Provider value={show}>
    {children}
    {notice && !open && <div role="status" className="modal" style={{ position: 'fixed', zIndex: 10000, right: 18, bottom: 18, width: 'min(420px, calc(100vw - 36px))' }}>
      <div className="modal-header"><strong>MCP access request</strong></div>
      <div className="modal-body">{notice.label} requested access. Client fingerprint <code>{notice.id.slice(0, 12)}</code>.</div>
      <div className="modal-actions">
        <button className="btn nm-primary" onClick={() => { show(notice.id); dismiss(); }}>Review permissions</button>
        <button className="btn" onClick={dismiss}>Later</button>
      </div>
    </div>}
    {open && <MCPSettings access={access} setAccess={setAccess} initialClient={selection} onClose={() => setOpen(false)} />}
  </OpenSettings.Provider>;
}

function MCPSettings({ access, setAccess, initialClient, onClose }: {
  access?: Access; setAccess: (access: Access) => void; initialClient?: string; onClose: () => void;
}) {
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [draft, setDraft] = useState<Client | undefined>(() => access?.clients.find((client) => client.id === initialClient));
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([request(), listProjects()]).then(([settings, result]) => {
      if (!active) return;
      setAccess(settings);
      setProjects(result.projects.filter((project) => !project.trashed));
    }).catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [setAccess]);

  const save = async (action: object, clientId?: string) => {
    setError('');
    setBusy(true);
    try {
      const next = await request({ ...action, passphrase });
      setAccess(next);
      setPassphrase('');
      if (clientId) setDraft(next.clients.find((client) => client.id === clientId));
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  };
  const grants = new Set(access?.grants.map((grant) => grant.projectId));
  return <div className="modal-backdrop" style={{ zIndex: 9999 }} onClick={onClose}>
    <div className="modal" role="dialog" aria-modal="true" aria-label="Numenor MCP Settings" onClick={(event) => event.stopPropagation()}>
      <div className="modal-header"><strong>Numenor Settings · MCP</strong><button className="btn" onClick={onClose}>Close</button></div>
      <div className="modal-body" style={{ maxHeight: '75vh', overflowY: 'auto', display: 'grid', gap: 12 }}>
        {error && <div className="share-error" role="alert">{error}</div>}
        {access && <>
          <label>{access.hasPassphrase ? 'Owner passphrase' : 'Set an owner passphrase (at least 12 characters)'}
            <input className="input" type="password" value={passphrase} autoComplete={access.hasPassphrase ? 'current-password' : 'new-password'}
              onChange={(event) => setPassphrase(event.target.value)} />
          </label>
          <div><strong>MCP is {access.enabled ? 'on' : 'off'}</strong>{' '}
            <button className="btn" disabled={busy} onClick={() => save({ action: 'toggle', enabled: !access.enabled })}>Turn {access.enabled ? 'off for all clients' : 'on'}</button>
          </div>
          <fieldset>
            <legend>Projects available to MCP</legend>
            {projects.map((project) => <div key={project.id}>
              <label><input type="checkbox" checked={grants.has(project.id)} disabled={busy}
                onChange={(event) => save({ action: 'project', projectId: project.id, shared: event.target.checked })} /> {project.name}</label>
            </div>)}
          </fieldset>
          <fieldset>
            <legend>Connecting apps</legend>
            {access.clients.length === 0 && <p className="muted">New apps appear here when they connect.</p>}
            {access.clients.map((client) => <div key={client.id}>
              <button className="btn" onClick={() => setDraft(client)}>{client.label}</button> {client.status} · <code>{client.id.slice(0, 12)}</code>
            </div>)}
          </fieldset>
          {draft && <fieldset>
            <legend>Permissions for {draft.label}</legend>
            {projects.filter((project) => grants.has(project.id)).map((project) => <div key={project.id}>
              <label><input type="checkbox" checked={draft.projects.includes(project.id)} onChange={(event) =>
                setDraft({ ...draft, projects: event.target.checked ? [...draft.projects, project.id] : draft.projects.filter((id) => id !== project.id) })} />
              {' '}Read {project.name}</label>
            </div>)}
            <div><label><input type="checkbox" checked={draft.canPropose} onChange={(event) => setDraft({ ...draft, canPropose: event.target.checked })} /> Prepare changes for review</label></div>
            <button className="btn nm-primary" disabled={busy || !access.enabled} onClick={() => save({
              action: 'client', id: draft.id, status: 'approved', projects: draft.projects.filter((id) => grants.has(id)), canPropose: draft.canPropose
            }, draft.id)}>{draft.status === 'approved' ? 'Save permissions' : 'Approve selected access'}</button>{' '}
            <button className="btn" disabled={busy} onClick={() => save({ action: 'client', id: draft.id, status: 'denied', projects: [], canPropose: false }, draft.id)}>Deny access</button>
          </fieldset>}
        </>}
      </div>
    </div>
  </div>;
}
