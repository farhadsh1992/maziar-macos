// "Project is Done" — the Project Completion Review (spec §13).
//   Stage 1  the server checks the whole project (static checks, LaTeX syntax, a compile, spelling, an AI pass)
//   Stage 2  this report: issues grouped by category, filters by severity / category / file / status / text
//   Stage 3  approve or reject each correction, or many at once (selected, all spelling, all grammar, all), edit a
//            correction by hand, export the report (Markdown / JSON)
//   Stage 4  apply the approved corrections only: a checkpoint first, then the diffs, a recompile, new errors traced
//            to the change near them, the final report — and Revert (all, or one file) from the checkpoint.
// Nothing is changed in the project before "Apply approved corrections".
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ooshee, type ReviewIssue, type ReviewReport as Report } from './api';
import type { EditorBridge } from './bridge';

type Decision = { decision: 'approve' | 'reject'; replacement?: string };

const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 } as const;
const SEVERITY_LABEL = { critical: 'Critical', warning: 'Warning', info: 'Suggestion' } as const;
const CATEGORY_LABELS: Record<string, string> = {
  spelling: 'Spelling', grammar: 'Grammar', style: 'Style', clarity: 'Clarity', repetition: 'Repetition', consistency: 'Consistency',
  'unsupported-claims': 'Claims that may need support', compilation: 'Compilation', 'latex-syntax': 'LaTeX syntax',
  'cross-references': 'Cross-references', 'unused-labels': 'Unused labels', 'equation-references': 'Equation references',
  citations: 'Citations', bibliography: 'Bibliography', figures: 'Figures and files', files: 'Figures and files', captions: 'Captions and labels',
  todos: 'TODOs', placeholders: 'Placeholders', typography: 'Typography', acronyms: 'Acronyms', terminology: 'Terminology',
  notation: 'Notation', duplicates: 'Duplicated text', formatting: 'Layout (overfull boxes)'
};
const label = (category: string) => CATEGORY_LABELS[category] || category;

type Props = {
  projectId: string;
  bridge: EditorBridge | null;
  provider: string;
  /** A report to show (from a conversation); otherwise the latest one, or a Start button. */
  reportId?: string;
  autoStart?: boolean;
  onClose: () => void;
  onActivity?: (state: 'retrieving' | 'editing' | 'compiling' | 'done' | 'error' | 'idle', detail?: string) => void;
};

export default function ReviewReport({ projectId, bridge, provider, reportId, autoStart, onClose, onActivity }: Props) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [filters, setFilters] = useState({ severity: 'all', category: 'all', file: 'all', status: 'all', text: '' });
  const [useAI, setUseAI] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [showFinal, setShowFinal] = useState(true);

  const load = useCallback(async (id: string) => {
    const { report: next } = await ooshee.review(projectId, id);
    setReport(next);
    return next;
  }, [projectId]);

  // The report to show first: the one asked for, or the most recent.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (reportId) { await load(reportId); return; }
        if (autoStart) return;
        const { reports } = await ooshee.reviews(projectId);
        if (!cancelled && reports[0]) await load(reports[0].id);
      } catch (err) { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); }
    })();
    return () => { cancelled = true; };
  }, [projectId, reportId, autoStart, load]);

  // While the review runs: poll its progress.
  useEffect(() => {
    if (report?.status !== 'running') return;
    onActivity?.(report.progress?.stage === 'compile' ? 'compiling' : 'retrieving', report.progress?.detail);
    const timer = window.setTimeout(() => { load(report.id).then((next) => { if (next.status !== 'running') onActivity?.(next.status === 'done' ? 'done' : 'error'); }).catch(() => {}); }, 1500);
    return () => window.clearTimeout(timer);
  }, [report, load, onActivity]);

  const start = useCallback(async () => {
    setError(''); setBusy('start'); setDecisions({}); setSelected(new Set());
    try {
      await bridge?.save();
      const ctx = bridge ? await bridge.context() : {};
      const { report: next } = await ooshee.startReview(projectId, { provider, compileLog: ctx.compileLog, mainFile: ctx.mainFile, engine: ctx.engine, useAI });
      setReport(next);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); onActivity?.('error'); } finally { setBusy(''); }
  }, [bridge, projectId, provider, useAI, onActivity]);

  const started = useRef(false);
  useEffect(() => {
    if (autoStart && !reportId && !started.current) { started.current = true; void start(); }
  }, [autoStart, reportId, start]);

  const issues = report?.issues || [];
  const files = useMemo(() => [...new Set(issues.map((issue) => issue.file).filter(Boolean))].sort(), [issues]);
  const categories = useMemo(() => [...new Set(issues.map((issue) => issue.category))].sort((a, b) => label(a).localeCompare(label(b))), [issues]);
  const statusOf = (issue: ReviewIssue) => issue.status || decisions[issue.id]?.decision || (issue.fixable ? 'open' : 'remark');
  const visible = useMemo(() => issues.filter((issue) => {
    if (filters.severity !== 'all' && issue.severity !== filters.severity) return false;
    if (filters.category !== 'all' && issue.category !== filters.category) return false;
    if (filters.file !== 'all' && issue.file !== filters.file) return false;
    if (filters.status !== 'all') {
      const s = statusOf(issue);
      if (filters.status === 'fixable' ? !issue.fixable : s !== filters.status) return false;
    }
    if (filters.text) {
      const needle = filters.text.toLowerCase();
      if (![issue.original, issue.replacement, issue.explanation, issue.file].some((part) => (part || '').toLowerCase().includes(needle))) return false;
    }
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [issues, filters, decisions]);
  const groups = useMemo(() => {
    const map = new Map<string, ReviewIssue[]>();
    for (const issue of [...visible].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.file.localeCompare(b.file) || (a.line || 0) - (b.line || 0))) {
      const list = map.get(issue.category) || [];
      list.push(issue);
      map.set(issue.category, list);
    }
    return [...map.entries()].sort((a, b) => Math.min(...a[1].map((i) => SEVERITY_ORDER[i.severity])) - Math.min(...b[1].map((i) => SEVERITY_ORDER[i.severity])) || label(a[0]).localeCompare(label(b[0])));
  }, [visible]);

  const decide = (ids: string[], decision: Decision['decision'] | null) => {
    setDecisions((current) => {
      const next = { ...current };
      for (const id of ids) {
        const issue = issues.find((item) => item.id === id);
        if (!issue || issue.status === 'applied') continue;
        if (decision === 'approve' && !issue.fixable && !next[id]?.replacement) continue;
        if (decision === null) delete next[id];
        else next[id] = { ...next[id], decision };
      }
      return next;
    });
  };
  const approved = Object.entries(decisions).filter(([, value]) => value.decision === 'approve');
  const fixableIds = (filter: (issue: ReviewIssue) => boolean) => issues.filter((issue) => (issue.fixable || decisions[issue.id]?.replacement) && !issue.status && filter(issue)).map((issue) => issue.id);

  const apply = async () => {
    if (!report || !approved.length) return;
    if (!window.confirm(`Apply ${approved.length} approved correction${approved.length === 1 ? '' : 's'}? A checkpoint is saved first, so you can revert.`)) return;
    setBusy('apply'); setError(''); onActivity?.('editing', 'Applying approved corrections');
    try {
      await bridge?.save();
      const ctx = bridge ? await bridge.context() : {};
      onActivity?.('compiling', 'Recompiling');
      const { report: next } = await ooshee.applyReview(projectId, report.id, approved.map(([id, value]) => ({ id, decision: 'approve' as const, replacement: value.replacement })), ctx.mainFile, ctx.engine);
      setReport(next);
      setDecisions({});
      setSelected(new Set());
      setShowFinal(true);
      await bridge?.reload(next.final?.files.map((file) => file.path));
      onActivity?.(next.final?.compileAfter?.newErrors ? 'error' : 'done');
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); onActivity?.('error'); } finally { setBusy(''); }
  };
  const revert = async (files?: string[]) => {
    if (!report) return;
    if (!window.confirm(files ? `Revert OO-shee’s corrections in ${files.join(', ')}?` : 'Revert all corrections applied from this report?')) return;
    setBusy('revert'); setError('');
    try {
      await bridge?.save();
      const result = await ooshee.revertReview(projectId, report.id, files);
      setReport(result.report);
      await bridge?.reload(result.restored);
      if (result.conflicts.length) setError(`Not reverted (changed again since): ${result.conflicts.join(', ')}.`);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setBusy(''); }
  };

  const summary = report?.summary;
  const final = report?.final;

  return (
    <div className="oo-review">
      <div className="oo-review-head">
        <b>Project Completion Review</b>
        <span className="oo-spacer" />
        {report && report.status !== 'running' && <>
          <a className="btn ghost" href={ooshee.reviewExportUrl(projectId, report.id, 'md')} download>Export .md</a>
          <a className="btn ghost" href={ooshee.reviewExportUrl(projectId, report.id, 'json')} download>Export .json</a>
        </>}
        <button type="button" className="nm-icon-btn borderless" onClick={onClose} aria-label="Close the report">✕</button>
      </div>

      {!report && !busy && (
        <div className="oo-review-start">
          <p>OO-shee checks every file of the project: spelling, grammar, LaTeX syntax, compile errors and warnings, references, citations, the bibliography, figures, captions, labels, terminology, notation, TODOs and placeholders. It lists what it finds; <b>nothing is changed until you approve corrections.</b></p>
          <p className="muted">It checks writing, LaTeX and references — it does not verify scientific correctness or originality.</p>
          <label className="oo-check"><input type="checkbox" checked={useAI} onChange={(event) => setUseAI(event.target.checked)} /> Include an AI pass over the text (sends passages to the selected provider)</label>
          <button type="button" className="btn nm-primary" onClick={start}>Start the review</button>
        </div>
      )}
      {busy === 'start' && <div className="oo-review-progress">Starting…</div>}
      {report?.status === 'running' && (
        <div className="oo-review-progress">
          <div className="oo-progress"><span style={{ width: `${Math.round(100 * (report.progress?.done || 0) / Math.max(1, report.progress?.total || 1))}%` }} /></div>
          <span>{report.progress?.detail || 'Checking the project…'}</span>
          <button type="button" className="btn ghost" onClick={() => ooshee.cancelReview(projectId, report.id).then(() => load(report.id))}>Stop</button>
        </div>
      )}
      {report?.status === 'failed' && <div className="oo-error">The review failed: {report.error}</div>}
      {report?.status === 'cancelled' && <div className="oo-note">The review was stopped. <button type="button" className="oo-link" onClick={() => { setReport(null); void start(); }}>Start again</button></div>}
      {error && <div className="oo-error">{error}</div>}

      {final && showFinal && (
        <div className="oo-final">
          <div className="oo-row"><b>Final report</b><span className="oo-spacer" /><button type="button" className="oo-link" onClick={() => setShowFinal(false)}>Hide</button></div>
          <p>Applied {final.applied} correction{final.applied === 1 ? '' : 's'}{final.failed ? `, ${final.failed} could not be applied` : ''}. Checkpoint: “{final.checkpoint?.label}”.
            {final.reverted?.length ? ` Reverted: ${final.reverted.join(', ')}.` : ''}</p>
          {final.compileAfter?.ran ? (
            <p>Compilation before: {final.compileBefore.errors} error(s). After: {final.compileAfter.errors} error(s)
              {final.compileAfter.newErrors ? <b className="oo-bad"> — {final.compileAfter.newErrors} new</b> : <span className="oo-good"> — no new errors</span>}.</p>
          ) : <p className="muted">Not recompiled (compiling is off in Settings → OO-shee → Permissions).</p>}
          {final.compileAfter?.suspects?.length ? (
            <div className="oo-suspects">
              <b>New errors{final.compileAfter.suspects.some((item) => item.cause) ? ' and the change near each' : ''}:</b>
              {final.compileAfter.suspects.map((item, index) => (
                <div key={index} className="oo-suspect">
                  <button type="button" className="oo-link" onClick={() => bridge?.openFile(item.file, item.line)}>{item.file}:{item.line}</button> {item.message} {item.detail ? <code>{item.detail}</code> : null}
                  {item.cause && <div className="muted">Near the change “{item.cause.original}” → “{item.cause.replacement}”.{' '}
                    <button type="button" className="oo-link" onClick={() => revert([item.file])}>Revert {item.file}</button></div>}
                </div>
              ))}
              <p>OO-shee can revert the corrections: all of them, or a file at a time.</p>
            </div>
          ) : null}
          <details>
            <summary>Changes ({final.files.length} file{final.files.length === 1 ? '' : 's'})</summary>
            {final.files.map((file) => (
              <div key={file.path} className="oo-final-file">
                <div className="oo-row"><b>{file.path}</b><span className="oo-spacer" />
                  {!final.reverted?.includes(file.path) && <button type="button" className="oo-link" disabled={busy !== ''} onClick={() => revert([file.path])}>Revert this file</button>}</div>
                {file.failed.length ? <div className="oo-warn">{file.failed.length} not applied: {file.failed.map((item) => item.reason).join(' ')}</div> : null}
                <pre className="oo-diff">{file.diff.split('\n').filter((line) => !/^(Index:|={5,}|--- |\+\+\+ )/.test(line)).map((line, index) => (
                  <div key={index} className={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : line.startsWith('@@') ? 'hunk' : ''}>{line || ' '}</div>
                ))}</pre>
              </div>
            ))}
          </details>
          {(final.reverted?.length || 0) < final.files.length && <button type="button" className="btn ghost" disabled={busy !== ''} onClick={() => revert()}>Revert all corrections</button>}
        </div>
      )}

      {report && report.status !== 'running' && summary && (
        <>
          <div className="oo-summary">
            <span className={`oo-overall ${report.overall}`}>{report.overall === 'ready' ? 'Ready' : report.overall === 'needs-work' ? 'Needs work' : report.overall === 'almost-ready' ? 'Almost ready' : report.overall}</span>
            <span><b>{summary.critical}</b> critical</span>
            <span><b>{summary.warnings}</b> warnings</span>
            <span><b>{summary.info}</b> suggestions</span>
            <span><b>{summary.fixable}</b> with a correction</span>
            <span className="muted">{summary.files} files · {summary.compile?.ran ? (summary.compile.ok ? `compiled, ${summary.compile.errors} error(s)` : 'compile failed') : 'not compiled'}{summary.provider ? ` · AI: ${summary.provider}` : ''}</span>
          </div>
          {report.notes?.map((note, index) => <div key={index} className="oo-note">{note}</div>)}

          <div className="oo-filters">
            <select value={filters.severity} onChange={(event) => setFilters({ ...filters, severity: event.target.value })} aria-label="Severity">
              <option value="all">All severities</option><option value="critical">Critical</option><option value="warning">Warnings</option><option value="info">Suggestions</option>
            </select>
            <select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })} aria-label="Category">
              <option value="all">All categories</option>{categories.map((category) => <option key={category} value={category}>{label(category)} ({summary.byCategory[category] || 0})</option>)}
            </select>
            <select value={filters.file} onChange={(event) => setFilters({ ...filters, file: event.target.value })} aria-label="File">
              <option value="all">All files</option>{files.map((file) => <option key={file} value={file}>{file}</option>)}
            </select>
            <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })} aria-label="Status">
              <option value="all">Any status</option><option value="fixable">With a correction</option><option value="open">Not decided</option>
              <option value="approve">Approved</option><option value="reject">Rejected</option><option value="applied">Applied</option><option value="failed">Failed</option><option value="remark">Remarks only</option>
            </select>
            <input type="search" placeholder="Filter…" value={filters.text} onChange={(event) => setFilters({ ...filters, text: event.target.value })} />
          </div>

          <div className="oo-bulk">
            <span>{selected.size ? `${selected.size} selected:` : 'Approve:'}</span>
            {selected.size ? <>
              <button type="button" className="btn ghost" onClick={() => decide([...selected], 'approve')}>Approve selected</button>
              <button type="button" className="btn ghost" onClick={() => decide([...selected], 'reject')}>Reject selected</button>
              <button type="button" className="btn ghost" onClick={() => setSelected(new Set())}>Clear</button>
            </> : <>
              <button type="button" className="btn ghost" onClick={() => decide(fixableIds((issue) => issue.category === 'spelling'), 'approve')}>All spelling</button>
              <button type="button" className="btn ghost" onClick={() => decide(fixableIds((issue) => issue.category === 'grammar'), 'approve')}>All grammar</button>
              <button type="button" className="btn ghost" onClick={() => decide(fixableIds((issue) => visible.includes(issue)), 'approve')}>All shown</button>
              <button type="button" className="btn ghost" onClick={() => decide(fixableIds(() => true), 'approve')}>All</button>
              {Object.keys(decisions).length ? <button type="button" className="btn ghost" onClick={() => setDecisions({})}>Reset</button> : null}
            </>}
            <span className="oo-spacer" />
            <button type="button" className="btn nm-primary" disabled={!approved.length || busy !== ''} onClick={apply}>
              {busy === 'apply' ? 'Applying and recompiling…' : `Apply approved corrections (${approved.length})`}
            </button>
          </div>

          <div className="oo-issue-groups">
            {!groups.length && <div className="muted oo-empty">{issues.length ? 'Nothing matches the filters.' : 'No issues found.'}</div>}
            {groups.map(([category, list]) => (
              <section key={category} className="oo-group">
                <button type="button" className="oo-group-head" onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(category)) next.delete(category); else next.add(category); return next; })}>
                  {collapsed.has(category) ? '▸' : '▾'} {label(category)} <span className="muted">({list.length})</span>
                </button>
                {!collapsed.has(category) && list.map((issue) => {
                  const decision = decisions[issue.id];
                  const replacement = decision?.replacement ?? issue.replacement;
                  const s = statusOf(issue);
                  return (
                    <div key={issue.id} className={`oo-issue sev-${issue.severity} st-${s}`}>
                      <input type="checkbox" checked={selected.has(issue.id)} disabled={Boolean(issue.status)} aria-label="Select"
                        onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(issue.id); else next.delete(issue.id); return next; })} />
                      <div className="oo-issue-body">
                        <div className="oo-issue-top">
                          <span className={`oo-sev ${issue.severity}`}>{SEVERITY_LABEL[issue.severity]}</span>
                          <button type="button" className="oo-link" onClick={() => bridge?.openFile(issue.file, issue.line)} title="Show in the editor">
                            {issue.file}{issue.line ? `:${issue.line}` : ''}
                          </button>
                          {issue.section && <span className="muted">· {issue.section}</span>}
                          <span className="oo-spacer" />
                          {issue.status && <span className={`oo-pill ${issue.status}`}>{issue.covered ? 'applied (same change)' : issue.status}</span>}
                        </div>
                        <div className="oo-issue-why">{issue.explanation}</div>
                        {issue.original && (
                          <div className="oo-issue-change">
                            <code className="del">{issue.original}</code>
                            {(replacement || editing === issue.id) && <span aria-hidden="true">→</span>}
                            {editing === issue.id ? (
                              <input autoFocus defaultValue={replacement} onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  const value = (event.target as HTMLInputElement).value;
                                  setDecisions((current) => ({ ...current, [issue.id]: { decision: 'approve', replacement: value } }));
                                  setEditing(null);
                                } else if (event.key === 'Escape') setEditing(null);
                              }} onBlur={() => setEditing(null)} aria-label="Correction" />
                            ) : replacement ? <code className="add">{replacement}</code> : null}
                          </div>
                        )}
                        {issue.alternatives?.length ? (
                          <div className="oo-alts">Or: {issue.alternatives.map((alt) => (
                            <button key={alt} type="button" className="oo-mini" onClick={() => setDecisions((current) => ({ ...current, [issue.id]: { decision: 'approve', replacement: alt } }))}>{alt}</button>
                          ))}</div>
                        ) : null}
                        {issue.failure && <div className="oo-warn">{issue.failure}</div>}
                        {!issue.status && issue.original && (
                          <div className="oo-row">
                            <button type="button" className={`oo-mini${decision?.decision === 'approve' ? ' on' : ''}`} disabled={!replacement}
                              title={replacement ? 'Approve this correction' : 'No correction: use Edit to write one'}
                              onClick={() => decide([issue.id], decision?.decision === 'approve' ? null : 'approve')}>✓ Approve</button>
                            <button type="button" className={`oo-mini${decision?.decision === 'reject' ? ' on' : ''}`}
                              onClick={() => decide([issue.id], decision?.decision === 'reject' ? null : 'reject')}>✕ Reject</button>
                            <button type="button" className="oo-mini" onClick={() => setEditing(issue.id)}>Edit</button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
          <div className="oo-row">
            <button type="button" className="btn ghost" onClick={() => { setReport(null); void start(); }} disabled={busy !== ''}>Run the review again</button>
          </div>
        </>
      )}
    </div>
  );
}
