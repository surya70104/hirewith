// Interviews as a list or a week, with status, rating and notes on each.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { Icon, PageHeader } from '../ui.jsx';
import { WeekNav, dayLabel, sameDay, timeLabel, weekStart } from './Calendar.jsx';

const STATUSES = ['scheduled', 'tbd', 'done', 'no-show', 'cancelled', 'rescheduled'];
let remembered = { mode: 'list', week: 0 };

export default function Interviews({ go }) {
  const [rows, setRows] = useState(null);
  const [mode, setMode] = useState(remembered.mode);
  const [week, setWeek] = useState(remembered.week);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState('');
  remembered = { mode, week };
  const load = useCallback(() => api('GET', '/interviews?days=42').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <p className="err">{error}</p>;

  const path = (r) => `/candidates/${r.candidate.id}/interviews/${r.id}`;
  const change = async (r, fields) => {
    setError('');
    try { await api('PUT', path(r), fields); await load(); } catch (e) { setError(e.message); }
  };
  const whatsapp = async (r) => {
    const message = await api('GET', path(r) + '/message');
    window.open(`https://web.whatsapp.com/send?phone=${r.candidate.waNumber}&text=${encodeURIComponent(message.text)}`, '_blank');
  };
  const edit = (r) => {
    const now = r.at ? new Date(new Date(r.at).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '';
    const at = window.prompt('Date and time (YYYY-MM-DDTHH:MM, your local time). Empty = to be confirmed:', now);
    if (at === null) return;
    const link = window.prompt('Meeting link (Google Meet etc.), empty for in person:', r.link || '');
    if (link === null) return;
    change(r, { at: at ? new Date(at).toISOString() : '', link, mode: link ? 'online' : r.mode });
  };
  const person = (r) => <a href={`#role=${r.role.id}`} onClick={(e) => { e.preventDefault(); go('role', r.role.id); }}>{r.candidate.name}</a>;
  const day = (r) => (r.at ? dayLabel(new Date(r.at)) : 'To be confirmed');
  const groups = {};
  rows.forEach((r) => { (groups[day(r)] = groups[day(r)] || []).push(r); });

  const card = (r) => (
    <div key={r.id} className="ev interview">
      <b>{timeLabel(r) || '—'}</b> {person(r)}
      <div className="hint">{r.role.title} · {r.mode === 'online' ? (r.link ? <a href={r.link} target="_blank" rel="noopener noreferrer">Join</a> : 'online') : 'in person'} · {r.status}{r.rating ? ` · ${r.rating}/5` : ''}</div>
    </div>
  );
  const start = weekStart(week);
  return (
    <>
      <PageHeader crumbs={<b>Interviews</b>} title="Interviews">
        <button onClick={() => go('roles')}>← Roles</button>
        <div className="segc">
          <button className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>List</button>
          <button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>Week</button>
          <button onClick={() => go('calendar')}>Full calendar</button>
        </div>
        <button onClick={() => api('GET', '/interviews/feed').then(setFeed).catch((e) => setError(e.message))}>Add to Google Calendar</button>
      </PageHeader>
      {feed && (
        <div className="card">
          <b>Your interview calendar feed.</b> Subscribe once and every interview scheduled in Hirewith appears in your calendar (Google refreshes subscribed calendars every few hours, so a brand-new interview can take a while to show).
          <p><a className="btn p" href={feed.google} target="_blank" rel="noopener noreferrer">Open in Google Calendar</a></p>
          <p className="hint">Outlook or Apple Calendar: subscribe to this URL. Keep it private.</p>
          <input readOnly aria-label="Feed address" value={feed.url} onFocus={(e) => e.target.select()} />
        </div>
      )}
      <p className="err" role="alert">{error}</p>
      {mode === 'week' ? (
        <>
          <WeekNav start={start} set={setWeek} />
          <div className="week">
            {[...Array(7)].map((_, i) => new Date(start.getTime() + i * 864e5)).map((d) => {
              const today = rows.filter((r) => r.at && sameDay(new Date(r.at), d));
              return <div key={d.getTime()} className={'day ' + (sameDay(d, new Date()) ? 'today' : '')}><h4>{dayLabel(d)}</h4>{today.map(card)}{!today.length && <p className="hint">No interviews</p>}</div>;
            })}
          </div>
          {rows.some((r) => !r.at) && <div className="card"><h3>Time to be confirmed</h3>{rows.filter((r) => !r.at).map(card)}</div>}
        </>
      ) : (
        <>
          <p className="page-intro">Times are your local time (IST). Rate each interview 1-5 and add notes right after the call; they stay on the candidate. Schedule new interviews from a candidate's panel.</p>
          {Object.entries(groups).map(([label, list]) => (
            <div key={label} className="card">
              <h3>{label} <span className="pill">{list.length}</span></h3>
              <div className="scroll-x">
                <table className="ivt">
                  <thead><tr><th>Time</th><th>Candidate</th><th>Role</th><th>Mode</th><th>Status</th><th>Rating</th><th>Notes</th><th /></tr></thead>
                  <tbody>
                    {list.map((r) => (
                      <tr key={r.id}>
                        <td><b>{timeLabel(r) || '—'}</b></td>
                        <td>{person(r)}<div className="hint">score {r.candidate.score}{r.candidate.hasResume ? ' · CV' : ' · no CV'}{r.interviewer ? ' · ' + r.interviewer : ''}</div></td>
                        <td>{r.role.title}</td>
                        <td>{r.mode === 'online' ? (r.link ? <a href={r.link} target="_blank" rel="noopener noreferrer">Join</a> : <>online · <span className="err">no link</span></>) : 'in person'}</td>
                        <td><select aria-label="Status" value={r.status} onChange={(e) => change(r, { status: e.target.value })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                        <td><select aria-label="Rating" value={r.rating || ''} onChange={(e) => change(r, { rating: e.target.value })}><option value="">–</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></td>
                        <td><textarea aria-label="Notes" rows={2} style={{ minWidth: 180 }} defaultValue={r.notes || ''} onBlur={(e) => e.target.value !== (r.notes || '') && change(r, { notes: e.target.value })} /></td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.candidate.waNumber && <button className="n" onClick={() => whatsapp(r)}>WhatsApp</button>}
                          {r.gcal && <a className="btn n" href={r.gcal} target="_blank" rel="noopener noreferrer" title="Opens Google Calendar prefilled; add Google Meet and save to email the invite"> Calendar</a>}{' '}
                          <button className="n" onClick={() => edit(r)}>Edit</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {!rows.length && (
            <div className="card blank"><span className="ico"><Icon name="calendar" /></span><h3>No interviews scheduled yet</h3><p>Open a candidate and use "Schedule interview" to book a call and track feedback here.</p><button className="p" onClick={() => go('roles')}>Browse candidates →</button></div>
          )}
        </>
      )}
    </>
  );
}
