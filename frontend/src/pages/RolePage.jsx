import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';
import RoleForm from './RoleForm.jsx';

function Applicants({ people }) {
  const [open, setOpen] = useState('');
  if (!people.length) return <div className="card blank"><h3>No applicants yet.</h3><p>Share the apply link. Everyone who applies appears here, ranked by score.</p></div>;
  return (
    <div className="card table-card">
      <div className="scroll-x">
        <table className="tbl applicants">
          <thead><tr><th>Candidate</th><th>Score</th><th>Stage</th><th>Notice</th><th>Resume</th><th></th></tr></thead>
          <tbody>
            {people.map((c) => [
              <tr key={c.id}>
                <td><b>{c.name}</b><div className="hint">{[c.title, c.location].filter(Boolean).join(' · ')}</div></td>
                <td><div className="score">{c.score}<div className="scbar"><span style={{ width: Math.max(4, c.score || 0) + '%' }} /></div></div></td>
                <td>{c.stage}</td>
                <td>{c.notice}</td>
                <td>
                  {c.resume && <a href={`/api/candidates/${c.id}/resume`}>Download</a>}
                  {!c.resume && c.resumeUrl && <a href={c.resumeUrl} target="_blank" rel="noopener noreferrer">Open link</a>}
                </td>
                <td><button onClick={() => setOpen(open === c.id ? '' : c.id)}>{open === c.id ? 'Hide' : 'Details'}</button></td>
              </tr>,
              open === c.id && (
                <tr key={c.id + 'd'}>
                  <td colSpan={6}>
                    <p><b>Why this score:</b> {c.reasons}</p>
                    <p className="hint">{[c.email, c.phone, c.source].filter(Boolean).join(' · ')}</p>
                    {(c.screening || []).map((x) => <p key={x.q}><b>{x.q}</b><br />{x.a}</p>)}
                    <p><a href={c.selfLink} target="_blank" rel="noopener noreferrer">Open the candidate's own page</a></p>
                  </td>
                </tr>
              ),
            ])}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function RolePage({ id, go, changed }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('applicants');
  const [copied, setCopied] = useState(false);
  useEffect(() => { api('GET', '/roles/' + id).then(setData).catch((e) => setError(e.message)); }, [id]);

  if (!data) return <p className="err">{error}</p>;
  const { role, candidates, applyUrl } = data;
  const copy = async () => { await navigator.clipboard.writeText(applyUrl); setCopied(true); };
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
        {[['applicants', `Candidates (${candidates.length})`], ['requirements', 'Requirements']].map(([key, label]) => (
          <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === 'applicants' ? <Applicants people={candidates} /> : <RoleForm id={id} go={go} changed={changed} embedded />}
    </>
  );
}
