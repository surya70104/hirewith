import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';

const STATUSES = ['scheduled', 'tbd', 'done', 'no-show', 'cancelled', 'rescheduled'];

export default function Interviews() {
  const [list, setList] = useState(null);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('GET', '/interviews?days=60').then(setList).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); api('GET', '/interviews/feed').then(setFeed).catch(() => {}); }, [load]);

  const change = async (iv, fields) => {
    setError('');
    try { await api('PUT', `/candidates/${iv.candidate.id}/interviews/${iv.id}`, fields); await load(); } catch (e) { setError(e.message); }
  };
  if (!list) return <p className="err">{error}</p>;
  return (
    <>
      <PageHeader crumbs={<b>Interviews</b>} title="Interviews" />
      <p className="err" role="alert">{error}</p>
      {!list.length && <div className="card blank"><h3>No interviews yet.</h3><p>Schedule one from a candidate's details.</p></div>}
      {list.map((iv) => (
        <div key={iv.id} className="card">
          <div className="row"><b>{iv.when}</b><span className="grow" /><span className="pill">{iv.mode}</span></div>
          <p>{iv.candidate.name} · {iv.role.title}{iv.interviewer && ` · with ${iv.interviewer}`}</p>
          <div className="row">
            <label htmlFor={'st' + iv.id}>Status</label>
            <select id={'st' + iv.id} value={iv.status} onChange={(e) => change(iv, { status: e.target.value })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
            <label htmlFor={'rt' + iv.id}>Rating</label>
            <select id={'rt' + iv.id} value={iv.rating || ''} onChange={(e) => change(iv, { rating: e.target.value })}>
              <option value="">—</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}/5</option>)}
            </select>
            <span className="grow" />
            {iv.link && <a className="btn" href={iv.link} target="_blank" rel="noopener noreferrer">Join</a>}
            {iv.gcal && <a className="btn" href={iv.gcal} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>}
            {iv.candidate.waNumber && <a className="btn" href={`https://wa.me/${iv.candidate.waNumber}?text=${encodeURIComponent(iv.message)}`} target="_blank" rel="noopener noreferrer">Confirm on WhatsApp</a>}
            {iv.candidate.email && <a className="btn" href={`mailto:${encodeURIComponent(iv.candidate.email)}?subject=${encodeURIComponent('Your interview')}&body=${encodeURIComponent(iv.message)}`}>Email</a>}
          </div>
        </div>
      ))}
      {feed && (
        <div className="card">
          <h3>Calendar feed</h3>
          <p className="hint">Subscribe once and every interview appears in your calendar. Keep the address private. It works from Google only after the app is online.</p>
          <div className="row">
            <input readOnly aria-label="Feed address" value={feed.url} onFocus={(e) => e.target.select()} />
            <a className="btn" href={feed.google} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>
            <button onClick={() => window.confirm('Make a new address? The old one stops working.') && api('POST', '/interviews/feed', {}).then(setFeed)}>New address</button>
          </div>
        </div>
      )}
    </>
  );
}
