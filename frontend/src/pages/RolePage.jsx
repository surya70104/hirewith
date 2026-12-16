import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';
import Candidates from './role/Candidates.jsx';
import { isApp, startView } from './role/common.jsx';
import { Activity, Import } from './role/ImportActivity.jsx';
import Journey from './role/Journey.jsx';
import LinkedInTracker from './role/LinkedInTracker.jsx';
import Messages from './role/Messages.jsx';
import Outreach from './role/Outreach.jsx';
import Pipeline from './role/Pipeline.jsx';
import Questions from './role/Questions.jsx';
import Review from './role/Review.jsx';
import Share from './role/Share.jsx';
import Sourcing from './role/Sourcing.jsx';
import RoleForm from './RoleForm.jsx';

const TABS = [['candidates', 'Candidates'], ['board', 'Pipeline'], ['outreach', 'Outreach'], ['qa', 'Q&A'], ['linkedin', 'LinkedIn'], ['activity', 'Activity'], ['portals', 'Post & Share'],
  ['sourcing', 'Sourcing Agent'], ['import', 'Import'], ['requirements', 'Requirements'], ['journey', 'Journey'], ['outbox', 'Messages']];

export default function RolePage({ id, me, start, go, changed }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const tab = start || 'candidates'; // the tab is part of the address history, so Back returns to the previous one
  const setTab = (next) => go('role', id, next === 'candidates' ? undefined : next);
  const [view, setView] = useState(null);
  const [review, setReview] = useState(null); // null when closed, otherwise the candidate to start with
  const [copied, setCopied] = useState(false);
  const [desk, setDesk] = useState(false);
  const [version, setVersion] = useState(0);
  // each candidate carries the other applications of the same person (same email or phone)
  const candidates = useMemo(() => (data ? data.candidates.map((c) => ({ ...c, dupes: data.dupes?.[c.id] || [] })) : []), [data]);
  const load = useCallback(() => api('GET', '/roles/' + id).then((d) => {
    setData(d);
    setView((v) => v || startView(d.candidates));
  }).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setReview(null); }, [start]);
  useEffect(() => { api('GET', '/wa/status').then((r) => setDesk(!!r.configured)).catch(() => {}); }, []);
  // after any change: this role, and the counts in the sidebar
  const reload = useCallback(async () => { await load(); await changed(); }, [load, changed]);

  if (!data || !view) return error ? <><PageHeader crumbs={<b>Role</b>} title="Role" /><p className="err">{error}</p></> : null;
  const { role, applyUrl, activity } = data;
  const applications = candidates.filter(isApp).length;
  const stats = [
    ['applied', applications, 'Applications'], ['fit', candidates.filter((c) => c.verdict === 'fit').length, 'Verified fit'], ['sourced', candidates.length - applications, 'Sourced'],
    ['approval', candidates.filter((c) => c.sourced && !c.outreachOk).length, 'Need approval'], ['assignment', candidates.filter((c) => c.assignment?.answers).length, 'Assignments in'],
  ];
  const copyLink = async () => { await navigator.clipboard.writeText(applyUrl); setCopied(true); };
  const saved = async () => { await reload(); setVersion((n) => n + 1); };
  return (
    <>
      <PageHeader crumbs={<><button onClick={() => go('roles')}>Roles</button><span>/</span><b>{role.title}</b></>}
        title={<>{role.title} <span className={'pill ' + (role.status === 'open' ? 'active' : '')}>{role.status === 'open' ? 'Active' : 'closed'}</span></>}>
        <div className="apply-link">
          <label htmlFor="apl">Apply link</label>
          <input id="apl" readOnly value={applyUrl} onFocus={(e) => e.target.select()} />
          <button className="p" onClick={copyLink}>{copied ? 'Copied' : 'Copy link'}</button>
        </div>
      </PageHeader>
      <div className="stats">
        {stats.map(([filter, n, label]) => (
          <div key={filter} className={'stat ' + (filter === 'applied' && n ? 'hot' : '')} onClick={() => { setView((v) => ({ ...v, filter, hideNotFit: true })); setTab('candidates'); }}><b>{n}</b><span>{label}</span></div>
        ))}
      </div>
      <div className="tabs">{TABS.map(([key, label]) => <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'candidates' && <Candidates role={role} people={candidates} view={view} setView={setView} reload={reload} review={(c) => setReview(c || '')} />}
      {tab === 'board' && <Pipeline role={role} people={candidates} view={view} review={(c) => setReview(c)} />}
      {tab === 'outreach' && <Outreach role={role} reload={reload} />}
      {tab === 'qa' && <Questions roleId={id} />}
      {tab === 'linkedin' && <LinkedInTracker reload={reload} />}
      {tab === 'activity' && <Activity activity={activity} people={candidates} />}
      {tab === 'portals' && <Share role={role} people={candidates} activity={activity} applyUrl={applyUrl} reload={reload} />}
      {tab === 'sourcing' && <Sourcing key={version} role={role} reload={reload} />}
      {tab === 'import' && <Import role={role} reload={reload} />}
      {tab === 'requirements' && <RoleForm key={version} id={id} go={go} changed={changed} saved={saved} company={me.company} />}
      {tab === 'journey' && <Journey role={role} reload={reload} />}
      {tab === 'outbox' && <Messages people={candidates} />}
      {review !== null && <Review role={role} people={candidates} me={me} desk={desk} view={view} setView={setView} reload={reload} start={review} close={() => setReview(null)} />}
    </>
  );
}
