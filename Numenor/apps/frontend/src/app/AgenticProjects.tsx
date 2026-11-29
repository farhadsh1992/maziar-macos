import { useOpenMCPSettings } from './MCPSettings';
import { useCallback, useEffect, useState } from 'react';

type Fields = {
  title: string; description: string; status: string; priority: string;
  dueDate: string | null; effortMinutes: number | null; dependsOn: string[]; source: string;
};
type Task = Fields & { id: string };
type Hours = { date: string; start: string; end: string };
type Plan = { startDate: string; days: number; workingHours: Hours[] };
type ProjectFields = { name: string; tags: string[] };
type Preview = {
  id: string; status: string; stale: boolean; previewVersion: number; createdAt: string;
  changes: { before: Task | null; after: Task }[];
  projectChange?: { before: ProjectFields; after: ProjectFields };
  plan: (Plan & { timeZone: string; blocks: (Hours & { title: string; dueDate: string | null })[];
    conflicts: { taskId: string; reason: string; remainingMinutes?: number }[]; assumptions: string[] }) | null;
  decidedAt?: string; decidedBy?: string;
};
type Overview = { tasks: Task[]; proposals: Preview[]; timeZone: string; shared: boolean; hasPassphrase: boolean };
type Change = { taskId?: string; fields: Fields };
type Draft = { changes: Change[]; plan?: Plan; projectFields?: { name: string; tags: string }; proposal?: Preview };

const emptyTask: Fields = { title: '', description: '', status: 'todo', priority: 'normal', dueDate: null, effortMinutes: null, dependsOn: [], source: '' };
const taskFields = ({ id: _id, ...fields }: Task): Fields => fields;

export default function AgenticProjects({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const openMCPSettings = useOpenMCPSettings();
  const [data, setData] = useState<Overview>();
  const [timeZone, setTimeZone] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [expanded, setExpanded] = useState('');
  const endpoint = '/api/max-agentic/owner/' + encodeURIComponent(projectId);

  const request = useCallback(async (body?: object) => {
    const response = await fetch(endpoint, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Numenor-Owner': 'review' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || result.error || 'MAX Agentic integration unavailable.');
    return result as Overview;
  }, [endpoint]);

  useEffect(() => {
    let active = true;
    const refresh = () => request().then((result) => {
      if (active) setData(result);
    }).catch((failure: Error) => { if (active) setError(failure.message); });
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [request]);

  const submit = async (action: string, values: object, done?: (result: Overview) => void) => {
    setBusy(true);
    setError('');
    try {
      const result = await request({ action, passphrase, ...values });
      setPassphrase('');
      setData(result);
      done?.(result);
    } catch (failure) {
      setError((failure as Error).message);
    } finally { setBusy(false); }
  };

  const editPreview = (proposal: Preview) => {
    const plan = proposal.plan && (({ startDate, days, workingHours }) => ({ startDate, days, workingHours }))(proposal.plan);
    const fields = proposal.projectChange?.after;
    setDraft({
      proposal, changes: proposal.changes.map(({ after }) => ({ taskId: after.id, fields: taskFields(after) })),
      ...(plan ? { plan } : {}), ...(fields ? { projectFields: { name: fields.name, tags: fields.tags.join(', ') } } : {})
    });
  };
  const decision = (action: string, proposal: Preview) => submit(action, { proposalId: proposal.id, previewVersion: proposal.previewVersion });

  return <div className="modal-backdrop" onClick={onClose}>
    <div className="modal" role="dialog" aria-modal="true" aria-label="Tasks and MAX Agentic" onClick={(event) => event.stopPropagation()}>
      <div className="modal-header"><strong>Tasks and MAX Agentic</strong><button className="btn" onClick={onClose}>Close</button></div>
      <div className="modal-body" style={{ maxHeight: '75vh', overflowY: 'auto', display: 'grid', gap: 12 }}>
        {error && <div className="share-error" role="alert">{error}</div>}
        {data && <>
          <label>{data.hasPassphrase ? 'Owner passphrase' : 'Set an owner passphrase (at least 12 characters)'}
            <input className="input" type="password" autoComplete={data.hasPassphrase ? 'current-password' : 'new-password'}
              value={passphrase} onChange={(event) => setPassphrase(event.target.value)} />
          </label>
          <label>Planning time zone <input className="input" value={timeZone || data.timeZone} onChange={(event) => setTimeZone(event.target.value)} /></label>
          <div>
            <button className="btn" disabled={busy} onClick={() => submit('share', { shared: true, timeZone: timeZone || data.timeZone }, () => setTimeZone(''))}>
              {data.shared ? 'Save sharing settings' : 'Make project available to MCP'}
            </button>{' '}
            {data.shared && <button className="btn" disabled={busy} onClick={() => submit('share', { shared: false, timeZone: data.timeZone }, () => setTimeZone(''))}>Remove project from MCP</button>}
          </div>

          <button className="btn" onClick={() => { onClose(); openMCPSettings(); }}>Manage permissions by client in Settings</button>
          <strong>Project tasks</strong>
          <button className="btn" onClick={() => setDraft({ changes: [{ fields: emptyTask }] })}>New task proposal</button>
          {data.tasks.map((task) => <div key={task.id}>
            <button className="btn" onClick={() => setDraft({ changes: [{ taskId: task.id, fields: taskFields(task) }] })}>Edit</button>{' '}
            <strong>{task.title}</strong> · {task.status} · {task.priority}{task.dueDate && ` · due ${task.dueDate}`}
            {task.source && <div className="muted">Source {task.source}</div>}
          </div>)}

          {draft && <section style={{ display: 'grid', gap: 8 }} aria-label="Edit proposal">
            <strong>{draft.proposal ? 'Edit proposal' : 'Draft a task change'}</strong>
            {draft.changes.map((change, index) => <fieldset key={index}>
              <legend>Task {index + 1}</legend>
              <TaskEditor fields={change.fields} options={data.tasks.filter((task) => task.id !== change.taskId)}
                onChange={(fields) => setDraft({ ...draft, changes: draft.changes.map((item, row) => row === index ? { ...item, fields } : item) })} />
            </fieldset>)}
            {draft.projectFields && <fieldset>
              <legend>Project name and tags</legend>
              <label>Name <input className="input" value={draft.projectFields.name}
                onChange={(event) => setDraft({ ...draft, projectFields: { ...draft.projectFields!, name: event.target.value } })} /></label>
              <label>Tags, separated by commas <input className="input" value={draft.projectFields.tags}
                onChange={(event) => setDraft({ ...draft, projectFields: { ...draft.projectFields!, tags: event.target.value } })} /></label>
            </fieldset>}
            {draft.plan && <PlanEditor plan={draft.plan} onChange={(plan) => setDraft({ ...draft, plan })} />}
            <div><button className="btn nm-primary" disabled={busy} onClick={() => {
              const { proposal, projectFields, ...values } = draft;
              const fields = projectFields && { name: projectFields.name, tags: projectFields.tags.split(',').map((tag) => tag.trim()).filter(Boolean) };
              void submit(proposal ? 'revise' : 'draft', { ...values, projectFields: fields, proposalId: proposal?.id, previewVersion: proposal?.previewVersion }, (result) => {
                setExpanded(proposal?.id ?? result.proposals[0]?.id ?? '');
                setDraft(undefined);
              });
            }}>Refresh preview</button>{' '}<button className="btn" onClick={() => setDraft(undefined)}>Cancel editing</button></div>
          </section>}

          <strong>Proposals and decisions</strong>
          {data.proposals.length === 0 && <span className="muted">No proposals yet.</span>}
          {data.proposals.map((proposal) => <details key={proposal.id} open={expanded === proposal.id} onToggle={(event) => {
            if (event.currentTarget.open) setExpanded(proposal.id);
            else setExpanded((current) => current === proposal.id ? '' : current);
          }}>
            <summary>{proposal.projectChange ? 'Project changes' : proposal.plan ? 'Time plan' : 'Task changes'} · {proposal.stale ? 'stale' : proposal.status} · {new Date(proposal.createdAt).toLocaleString()}</summary>
            {proposal.projectChange && <dl>
              <dt>Project name</dt><dd>Before {proposal.projectChange.before.name}</dd><dd>After {proposal.projectChange.after.name}</dd>
              <dt>Tags</dt><dd>Before {proposal.projectChange.before.tags.join(', ') || 'None'}</dd>
              <dd>After {proposal.projectChange.after.tags.join(', ') || 'None'}</dd>
            </dl>}
            {proposal.changes.map(({ before, after }) => <div key={after.id}>
              <strong>{after.title}</strong>
              <dl>{Object.entries(taskFields(after)).map(([key, value]) => {
                const original = before && taskFields(before)[key as keyof Fields];
                if (before && JSON.stringify(original) === JSON.stringify(value)) return null;
                return <div key={key}><dt>{key}</dt><dd>Before {before ? JSON.stringify(original) : 'New task'}</dd><dd>After {JSON.stringify(value)}</dd></div>;
              })}</dl>
            </div>)}
            {proposal.plan && <>
              <h4>Work-block draft · {proposal.plan.timeZone}</h4>
              {proposal.plan.blocks.map((block, i) => <div key={i}>{block.date} {block.start}–{block.end} · {block.title}{block.dueDate && ` · due ${block.dueDate}`}</div>)}
              {proposal.plan.conflicts.map((issue, i) => <p key={i}>{data.tasks.find((task) => task.id === issue.taskId)?.title ?? proposal.changes.find(({ after }) => after.id === issue.taskId)?.after.title ?? issue.taskId} · {issue.reason}</p>)}
              <ul>{proposal.plan.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
            </>}
            {proposal.decidedBy && <p>Reviewed by {proposal.decidedBy} · {new Date(proposal.decidedAt!).toLocaleString()}</p>}
            {proposal.status === 'pending' && <div>
              <button className="btn nm-primary" disabled={busy || proposal.stale} onClick={() => decision('approve', proposal)}>Approve exact preview</button>{' '}
              <button className="btn" disabled={busy || proposal.stale} onClick={() => editPreview(proposal)}>Edit preview</button>{' '}
              <button className="btn" disabled={busy} onClick={() => decision('reject', proposal)}>Reject</button>
            </div>}
          </details>)}
        </>}
      </div>
    </div>
  </div>;
}

function TaskEditor({ fields, options, onChange }: { fields: Fields; options: Task[]; onChange: (fields: Fields) => void }) {
  const change = (patch: Partial<Fields>) => onChange({ ...fields, ...patch });
  return <div style={{ display: 'grid', gap: 6 }}>
    <label>Title <input className="input" value={fields.title} onChange={(event) => change({ title: event.target.value })} /></label>
    <label>Description <textarea className="input" value={fields.description} onChange={(event) => change({ description: event.target.value })} /></label>
    <label>Status <select className="input" value={fields.status} onChange={(event) => change({ status: event.target.value })}>
      <option value="todo">To do</option><option value="in-progress">In progress</option><option value="blocked">Blocked</option><option value="done">Done</option>
    </select></label>
    <label>Priority <select className="input" value={fields.priority} onChange={(event) => change({ priority: event.target.value })}>
      <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
    </select></label>
    <label>Due date <input className="input" type="date" value={fields.dueDate ?? ''} onChange={(event) => change({ dueDate: event.target.value || null })} /></label>
    <label>Estimated minutes <input className="input" type="number" min="1" max="10080" value={fields.effortMinutes ?? ''}
      onChange={(event) => change({ effortMinutes: event.target.value ? event.target.valueAsNumber : null })} /></label>
    {options.length > 0 && <label>Dependencies <select className="input" multiple value={fields.dependsOn}
      onChange={(event) => change({ dependsOn: Array.from(event.target.selectedOptions, (item) => item.value) })}>
      {options.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
    </select></label>}
    <label>Source reference <input className="input" value={fields.source} onChange={(event) => change({ source: event.target.value })} /></label>
  </div>;
}

function PlanEditor({ plan, onChange }: { plan: Plan; onChange: (plan: Plan) => void }) {
  const update = (index: number, patch: Partial<Hours>) => onChange({
    ...plan, workingHours: plan.workingHours.map((slot, row) => row === index ? { ...slot, ...patch } : slot)
  });
  return <fieldset>
    <legend>Recalculate the work-block draft</legend>
    <label>Starts <input type="date" value={plan.startDate} onChange={(event) => onChange({ ...plan, startDate: event.target.value })} /></label>{' '}
    <label>Period <select value={plan.days} onChange={(event) => onChange({ ...plan, days: Number(event.target.value) })}>
      <option value={1}>One day</option><option value={7}>Seven days</option>
    </select></label>
    {plan.workingHours.map((slot, index) => <div key={index}>
      <label>Day <input type="date" value={slot.date} onChange={(event) => update(index, { date: event.target.value })} /></label>{' '}
      <label>From <input type="text" placeholder="09:00" value={slot.start} onChange={(event) => update(index, { start: event.target.value })} /></label>{' '}
      <label>To <input type="text" placeholder="17:00" value={slot.end} onChange={(event) => update(index, { end: event.target.value })} /></label>{' '}
      <button className="btn" onClick={() => onChange({ ...plan, workingHours: plan.workingHours.filter((_, row) => row !== index) })}>Remove interval</button>
    </div>)}
    <button className="btn" onClick={() => onChange({ ...plan, workingHours: [...plan.workingHours, { date: plan.startDate, start: '09:00', end: '17:00' }] })}>Add interval</button>
  </fieldset>;
}
