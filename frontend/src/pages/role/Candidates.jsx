import { Fragment, useState } from 'react';
import { api } from '../../api.js';
import CandidatePanel from './CandidatePanel.jsx';

const FILTERS = [
  ['all', 'All', (c) => c.verdict !== 'not-fit'],
  ['fit', 'Verified fit', (c) => c.verdict === 'fit'],
  ['maybe', 'Maybe', (c) => c.verdict === 'maybe'],
  ['not-fit', 'Not a fit', (c) => c.verdict === 'not-fit'],
];
const searchable = (c) => [c.name, c.title, c.location, c.email, c.phone, c.verdictNote, (c.skills || []).join(' '), c.text].join(' ').toLowerCase();

export default function Candidates({ roleId, people, journey, reload, open, setOpen }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('score');
  const [invited, setInvited] = useState('');
  // shows who would be emailed and asks first; nothing goes out without the confirmation
  const invite = async () => {
    const url = `/roles/${roleId}/invite-talk`;
    try {
      const preview = await api('POST', url, { preview: true });
      if (!preview.count) return setInvited('Nobody is waiting for an invitation.');
      const sample = preview.samples[0];
      if (!window.confirm(`Email ${preview.count} candidate(s) an invitation?\n\nExample, to ${sample.name}:\n${sample.subject}\n\n${sample.body.slice(0, 500)}…`)) return;
      setInvited('Sending…');
      const r = await api('POST', url, {});
      setInvited(`Sent ${r.sent}, failed ${r.failed}.`);
      await reload();
    } catch (e) { setInvited(e.message); }
  };

  if (!people.length) return <div className="card blank"><h3>No applicants yet.</h3><p>Share the apply link. Everyone who applies appears here, ranked by score.</p></div>;
  const keep = FILTERS.find(([key]) => key === filter)[2];
  const shown = people
    .filter((c) => keep(c) && searchable(c).includes(query.trim().toLowerCase()))
    .sort((a, b) => (sort === 'score' ? b.score - a.score : b.createdAt.localeCompare(a.createdAt)));

  return (
    <div className="card table-card">
      <div className="table-head tools">
        <input type="search" placeholder="Search name, skill, city…" aria-label="Search candidates" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="segc">
          {FILTERS.map(([key, label, test]) => (
            <button key={key} className={filter === key ? 'on' : ''} onClick={() => setFilter(key)}>{label} ({people.filter(test).length})</button>
          ))}
        </div>
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="score">Best score</option>
          <option value="new">Newest</option>
        </select>
        <button onClick={invite}>Invite to conversation</button>
        <span className="hint" role="status">{invited}</span>
      </div>
      <div className="scroll-x">
        <table className="tbl applicants">
          <thead><tr><th>Candidate</th><th>Score</th><th>Stage</th><th>Notice</th><th>Resume</th><th></th></tr></thead>
          <tbody>
            {shown.map((c) => (
              <Fragment key={c.id}>
                <tr>
                  <td>
                    <b>{c.name}</b>
                    {c.verdict && <span className={'pill ' + (c.verdict === 'fit' ? 'v-fit' : c.verdict === 'maybe' ? 'v-maybe' : 'v-no')}>{c.verdict === 'not-fit' ? 'not a fit' : c.verdict}</span>}
                    <div className="hint">{[c.title, c.location].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td><div className="score">{c.score}<div className="scbar"><span style={{ width: Math.max(4, c.score || 0) + '%' }} /></div></div></td>
                  <td>{c.stage}</td>
                  <td>{c.notice}</td>
                  <td>
                    {c.resume && <a href={`/api/candidates/${c.id}/resume`}>Download</a>}
                    {!c.resume && c.resumeUrl && <a href={c.resumeUrl} target="_blank" rel="noopener noreferrer">Open link</a>}
                  </td>
                  <td><button onClick={() => setOpen(open === c.id ? '' : c.id)}>{open === c.id ? 'Hide' : 'Details'}</button></td>
                </tr>
                {open === c.id && <tr><td colSpan={6}><CandidatePanel c={c} journey={journey} reload={reload} /></td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length && <div className="empty">No candidates match.</div>}
    </div>
  );
}
