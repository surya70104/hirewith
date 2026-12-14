// The week's interviews, tasks and suggested work.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';

const TYPES = { portal: 'Portal time', review: 'Review applicants', 'interview-prep': 'Interview prep', prep: 'Prep', client: 'Client work', followup: 'Follow-up', sourcing: 'Sourcing', other: 'Other' };
export const weekStart = (from) => { const d = new Date(from || Date.now()); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
export const sameDay = (a, b) => a.toDateString() === b.toDateString();
export const dayLabel = (d) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
export const timeLabel = (x) => (x.at ? new Date(x.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');
const WEEK = 7 * 864e5;
const EMPTY = { title: '', type: 'portal', at: '', minutes: 30, roleId: '', notes: '' };
let remembered = { week: 0, role: '' }; // kept while you move between screens

export function WeekNav({ start, set }) {
  return (
    <div className="card weeknav">
      <button onClick={() => set(start.getTime() - WEEK)}>← Previous week</button>
      <b>Week of {start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</b>
      <button onClick={() => set(0)}>This week</button>
      <button onClick={() => set(start.getTime() + WEEK)}>Next week →</button>
    </div>
  );
}

export default function Calendar({ go }) {
  const [week, setWeek] = useState(remembered.week);
  const [roleId, setRoleId] = useState(remembered.role);
  const [data, setData] = useState(null);
  const [task, setTask] = useState(EMPTY);
  const [error, setError] = useState('');
  const start = weekStart(week);
  const from = start.toISOString();

  const load = useCallback(() => {
    remembered = { week, role: roleId };
    const to = new Date(new Date(from).getTime() + WEEK).toISOString();
    return api('GET', `/calendar?from=${from}&to=${to}${roleId ? '&roleId=' + roleId : ''}`).then(setData).catch((e) => setError(e.message));
  }, [week, roleId, from]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setTask((t) => ({ ...t, roleId })); }, [roleId]);

  const run = async (action) => {
    setError('');
    try { await action(); await load(); } catch (e) { setError(e.message); }
  };
  const add = () => {
    if (!task.title.trim()) return setError('Say what the task is.');
    run(async () => {
      await api('POST', '/tasks', { ...task, title: task.title.trim(), at: task.at ? new Date(task.at).toISOString() : '', minutes: Number(task.minutes) || 30 });
      setTask({ ...EMPTY, roleId });
    });
  };
  if (!data) return <p className="err">{error}</p>;
  const bind = (key) => ({ id: 'k' + key, value: task[key], onChange: (e) => setTask({ ...task, [key]: e.target.value }) });

  const item = (x, i) => (
    <div key={x.id || i} className={`ev ${x.kind}${x.status === 'done' ? ' done' : ''}`}>
      {x.kind === 'task' && (
        <>
          <button title="Delete" aria-label="Delete task" onClick={() => window.confirm('Delete this task?') && run(() => api('DELETE', '/tasks/' + x.id))}>×</button>
          <input type="checkbox" aria-label="Done" checked={x.status === 'done'} onChange={(e) => run(() => api('PUT', '/tasks/' + x.id, { status: e.target.checked ? 'done' : 'open' }))} />
        </>
      )}
      <b>{timeLabel(x)}</b>
      <div>{x.title}</div>
      <div className="hint">
        {x.kind === 'interview'
          ? <>{x.mode === 'online' ? (x.link ? <a href={x.link} target="_blank" rel="noopener noreferrer">Join</a> : 'online') : 'in person'} · {x.status}</>
          : TYPES[x.type] || x.type}
        {x.minutes && x.kind !== 'interview' ? ` · ${x.minutes} min` : ''}{x.role && !roleId ? ' · ' + x.role : ''}
      </div>
      {x.kind === 'suggested' && <button onClick={() => run(() => api('POST', '/tasks', { title: x.title, type: x.type, at: x.at, minutes: x.minutes, roleId: x.roleId }))}>+ Add to calendar</button>}
    </div>
  );
  const days = [...Array(7)].map((_, i) => new Date(start.getTime() + i * 864e5));
  return (
    <>
      <PageHeader crumbs={<b>Calendar</b>} title="Calendar">
        <button onClick={() => go('roles')}>← Roles</button>
        <button onClick={() => go('interviews')}>Interviews</button>
        <select aria-label="Role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
          <option value="">All roles</option>
          {data.roles.map((r) => <option key={r.id} value={r.id}>{r.title}{r.status === 'closed' ? ' (closed)' : ''}</option>)}
        </select>
        <button className="p" onClick={() => { const el = document.getElementById('ktitle'); el.scrollIntoView({ block: 'center' }); el.focus(); }}>+ Add event</button>
      </PageHeader>
      <p className="page-intro">Interviews (gold), your tasks (green, tick when done) and suggested legwork for today (grey, dashed): new applicants to review, interview prep, questions to answer, roles that need sourcing, LinkedIn time. Add your own: portal time, client calls, follow-ups.</p>
      <WeekNav start={start} set={setWeek} />
      <div className="week">
        {days.map((day) => {
          const today = data.items.filter((x) => x.at && sameDay(new Date(x.at), day));
          return (
            <div key={day.getTime()} className={'day ' + (sameDay(day, new Date()) ? 'today' : '')}>
              <h4>{dayLabel(day)}</h4>
              {today.map(item)}
              {!today.length && <p className="hint">Free</p>}
            </div>
          );
        })}
      </div>
      {data.items.some((x) => !x.at) && <div className="card"><h3>No time set</h3>{data.items.filter((x) => !x.at).map(item)}</div>}
      <div className="card">
        <h2>Add to the calendar</h2>
        <label htmlFor="ktitle">What</label><input placeholder="e.g. Naukri Resdex search: NISM VIII dealers" {...bind('title')} />
        <div className="form-grid">
          <div><label htmlFor="ktype">Type</label><select {...bind('type')}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label htmlFor="kat">When</label><input type="datetime-local" {...bind('at')} /></div>
          <div><label htmlFor="kminutes">Minutes</label><input type="number" {...bind('minutes')} /></div>
          <div><label htmlFor="kroleId">Role (optional)</label><select {...bind('roleId')}><option value="">General / client work</option>{data.roles.filter((r) => r.status !== 'closed').map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select></div>
        </div>
        <label htmlFor="knotes">Notes</label><textarea rows={2} {...bind('notes')} />
        <p className="err" role="alert">{error}</p>
        <div className="actions-r"><button className="p" onClick={add}>+ Add to calendar</button></div>
      </div>
    </>
  );
}
