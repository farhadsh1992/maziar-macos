// A change OO-shee proposes to a file: the diff, and Approve / Reject / Edit. Nothing is written before Approve.
// Approving saves the open file first, writes the change through the server (which keeps a checkpoint and records it
// in the project's history), then reloads the file in the editor; Undo restores the checkpoint.
import { useState } from 'react';
import { ooshee, type Proposal } from './api';
import type { EditorBridge } from './bridge';

export type ProposalState = { status: string; checkpoint?: string; note?: string };

function DiffView({ diff }: { diff: string }) {
  const lines = diff.split('\n').filter((line) => !/^(Index:|={5,}|--- |\+\+\+ )/.test(line));
  return (
    <pre className="oo-diff">
      {lines.map((line, index) => (
        <div key={index} className={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : line.startsWith('@@') ? 'hunk' : ''}>{line || ' '}</div>
      ))}
    </pre>
  );
}

type Props = {
  projectId: string;
  proposal: Proposal & { after?: string };
  state?: ProposalState;
  bridge: EditorBridge | null;
  onState: (id: string, state: ProposalState) => void;
};

export default function ProposalCard({ projectId, proposal: initial, state, bridge, onState }: Props) {
  const [proposal, setProposal] = useState(initial);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState((initial.diff || '').length < 4000);
  const status = state?.status || proposal.status;

  const approve = async () => {
    setBusy('apply'); setError('');
    try {
      await bridge?.save();
      const result = await ooshee.applyProposals(projectId, [proposal.id]);
      const stale = result.stale.find((item) => item.id === proposal.id);
      if (stale) throw new Error(stale.reason);
      await bridge?.reload([proposal.path]);
      onState(proposal.id, { status: 'applied', checkpoint: result.checkpoint?.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(''); }
  };
  const reject = async () => {
    setBusy('reject'); setError('');
    try {
      await ooshee.rejectProposals(projectId, [proposal.id]).catch(() => {});
      onState(proposal.id, { status: 'rejected' });
    } finally { setBusy(''); }
  };
  const undo = async () => {
    if (!state?.checkpoint) return;
    setBusy('undo'); setError('');
    try {
      await bridge?.save();
      let result = await ooshee.restore(projectId, state.checkpoint, [proposal.path]);
      if (result.conflicts.length) {
        if (!window.confirm(`${proposal.path} was changed again after OO-shee’s change. Undo anyway (those later changes are lost)?`)) return;
        result = await ooshee.restore(projectId, state.checkpoint, [proposal.path], true);
      }
      await bridge?.reload([proposal.path]);
      onState(proposal.id, { status: 'undone', checkpoint: state.checkpoint });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(''); }
  };
  const startEdit = async () => {
    setError('');
    try {
      const after = proposal.after ?? (await ooshee.proposal(proposal.id)).proposal.after ?? '';
      setEditing(after);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  };
  const saveEdit = async () => {
    if (editing === null) return;
    setBusy('edit'); setError('');
    try {
      const { proposal: next } = await ooshee.editProposal(projectId, proposal.id, editing);
      setProposal({ ...proposal, ...next });
      setEditing(null);
      setOpen(true);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setBusy(''); }
  };

  return (
    <div className={`oo-proposal status-${status}`}>
      <div className="oo-proposal-head">
        <button type="button" className="oo-link" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          {open ? '▾' : '▸'} {proposal.create ? 'New file ' : ''}<b>{proposal.path}</b>
        </button>
        <span className="oo-stats"><span className="add">+{proposal.stats?.added ?? 0}</span> <span className="del">−{proposal.stats?.removed ?? 0}</span></span>
        <span className="oo-spacer" />
        <span className={`oo-pill ${status}`}>{status === 'pending' ? 'Waiting for approval' : status}</span>
      </div>
      {proposal.explanation && <div className="oo-proposal-why">{proposal.explanation}</div>}
      {proposal.failed?.length ? <div className="oo-warn">Some edits could not be placed: {proposal.failed.join(' ')}</div> : null}
      {open && editing === null && <DiffView diff={proposal.diff || ''} />}
      {editing !== null && (
        <div className="oo-proposal-edit">
          <textarea value={editing} onChange={(event) => setEditing(event.target.value)} spellCheck={false} rows={14} />
          <div className="oo-row">
            <button type="button" className="btn nm-primary" disabled={busy !== ''} onClick={saveEdit}>Use this text</button>
            <button type="button" className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
      {error && <div className="oo-error">{error}</div>}
      {editing === null && (
        <div className="oo-row">
          {status === 'pending' && <>
            <button type="button" className="btn nm-primary" disabled={busy !== ''} onClick={approve}>{busy === 'apply' ? 'Applying…' : 'Approve'}</button>
            <button type="button" className="btn ghost" disabled={busy !== ''} onClick={reject}>Reject</button>
            <button type="button" className="btn ghost" disabled={busy !== ''} onClick={startEdit}>Edit…</button>
          </>}
          {status === 'applied' && <>
            <button type="button" className="btn ghost" onClick={() => bridge?.openFile(proposal.path)}>Open {proposal.path.split('/').pop()}</button>
            {state?.checkpoint && <button type="button" className="btn ghost" disabled={busy !== ''} onClick={undo}>{busy === 'undo' ? 'Undoing…' : 'Undo'}</button>}
          </>}
        </div>
      )}
    </div>
  );
}
