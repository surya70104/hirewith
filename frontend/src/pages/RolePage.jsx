import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';
import Candidates from './role/Candidates.jsx';
import Journey from './role/Journey.jsx';
import Messages from './role/Messages.jsx';
import Pipeline from './role/Pipeline.jsx';
import Questions from './role/Questions.jsx';
import Share from './role/Share.jsx';
import { Activity, Import } from './role/ImportActivity.jsx';
import LinkedInTracker from './role/LinkedInTracker.jsx';
import Sourcing from './role/Sourcing.jsx';
import RoleForm from './RoleForm.jsx';

export default function RolePage({ id, go, changed }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('candidates');
  const [open, setOpen] = useState(''); // which candidate's details are showing
  const [copied, setCopied] = useState(false);
  const load = useCallback(() => api('GET', '/roles/' + id).then(setData).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p className="err">{error}</p>;
  const { role, candidates, applyUrl } = data;
  const copy = async () => { await navigator.clipboard.writeText(applyUrl); setCopied(true); };
  // after any change: the list, and the counts in the sidebar
  const reload = async () => { await load(); await changed(); };
  const show = (candidate) => { setOpen(candidate); setTab('candidates'); };
  const TABS = [['candidates', `Candidates (${candidates.length})`], ['pipeline', 'Pipeline'], ['questions', 'Q&A'], ['share', 'Post & Share'], ['sourcing', 'Sourcing'], ['import', 'Import'], ['linkedin', 'LinkedIn'], ['activity', 'Activity'],
    ['requirements', 'Requirements'], ['journey', 'Journey'], ['messages', 'Messages']];
  return (
    <>
      <PageHeader crumbs={<><span>Roles</span><span>/</span><b>{role.title}</b></>} title={role.title}>
        <div className="apply-link">
          <label htmlFor="apl">Apply link</label>
          <input id="apl" readOnly value={applyUrl} onFocus={(e) => e.target.select()} />
          <button className="p" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
        </div>
      </PageHeader>
      <div className="tabs">
        {TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === 'candidates' && <Candidates roleId={id} people={candidates} journey={role.journey} reload={reload} open={open} setOpen={setOpen} />}
      {tab === 'pipeline' && <Pipeline people={candidates} journey={role.journey} reload={reload} show={show} />}
      {tab === 'questions' && <Questions roleId={id} />}
      {tab === 'share' && <Share role={role} people={candidates} activity={data.activity} applyUrl={applyUrl} reload={reload} />}
      {tab === 'requirements' && <RoleForm id={id} go={go} changed={changed} embedded />}
      {tab === 'journey' && <Journey role={role} reload={reload} />}
      {tab === 'messages' && <Messages people={candidates} />}
      {tab === 'sourcing' && <Sourcing roleId={id} reload={reload} />}
      {tab === 'import' && <Import roleId={id} reload={reload} />}
      {tab === 'linkedin' && <LinkedInTracker roleId={id} />}
      {tab === 'activity' && <Activity activity={data.activity} people={candidates} />}
    </>
  );
}
