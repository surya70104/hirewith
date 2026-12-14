import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';

const dayOf = (at) => (at ? new Date(at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) : 'No time set');
const timeOf = (at) => (at ? new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
const startOfDay = (offsetDays) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offsetDays); return d; };

export default function Calendar() {
  const [week, setWeek] = useState(0);
  const [roleId, setRoleId] = useState('');
  const [data, setData] = useState(null);
  const [task, setTask] = useState({ title: '', at: '', minutes: 30 });
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const query = new URLSearchParams({ from: startOfDay(week * 7).toISOString(), to: startOfDay(week * 7 + 7).toISOString(), roleId });
    return api('GET', '/calendar?' + query).then(setData).catch((e) => setError(e.message));
  }, [week, roleId]);
  useEffect(() => { load(); }, [load]);

  const run = async (action) => {
    setError('');
    try { await action(); await load(); } catch (e) { setError(e.message); }
  };
  const add = (e) => {
    e.preventDefault();
    if (!task.title.trim()) return setError('Give the task a name.');
    run(async () => {
      await api('POST', '/tasks', { ...task, roleId, at: task.at ? new Date(task.at).toISOString() : '' });
      setTask({ title: '', at: '', minutes: 30 });
    });
  };
  const keep = (item) => run(() => api('POST', '/tasks', { title: item.title, type: item.type, at: item.at, minutes: item.minutes, roleId: item.roleId }));

  if (!data) return <p className="err">{error}</p>;
  const days = [...new Set(data.items.map((i) => dayOf(i.at)))];
  return (
    <>
      <PageHeader crumbs={<b>Calendar</b>} title="Calendar">
        <select aria-label="Role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
          <option value="">All roles</option>
          {data.roles.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
        <button onClick={() => setWeek(week - 1)}>← Earlier</button>
        <button onClick={() => setWeek(0)}>Today</button>
        <button onClick={() => setWeek(week + 1)}>Later →</button>
      </PageHeader>
      <form className="card row" onSubmit={add}>
        <input aria-label="Task" placeholder="Add a task: what needs doing?" value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} />
        <input aria-label="When" type="datetime-local" value={task.at} onChange={(e) => setTask({ ...task, at: e.target.value })} />
        <input aria-label="Minutes" type="number" min="5" max="600" value={task.minutes} onChange={(e) => setTask({ ...task, minutes: e.target.value })} />
        <button className="p">Add task</button>
      </form>
      <p className="err" role="alert">{error}</p>
      {!days.length && <div className="card blank"><h3>Nothing in these seven days.</h3></div>}
      {days.map((day) => (
        <div key={day} className="card">
          <h3>{day}</h3>
          {data.items.filter((i) => dayOf(i.at) === day).map((i, n) => (
            <div key={i.id || n} className="pf">
              <span className="when">{timeOf(i.at)}</span>
              <div className="grow">
                <span className={i.status === 'done' ? 'struck' : ''}>{i.title}</span>
                <div className="hint">{[i.kind === 'suggested' ? 'suggested' : i.kind, i.role, i.minutes + ' min'].filter(Boolean).join(' · ')}</div>
              </div>
              {i.kind === 'suggested' && <button onClick={() => keep(i)}>Add to calendar</button>}
              {i.kind === 'task' && (
                <>
                  <button onClick={() => run(() => api('PUT', '/tasks/' + i.id, { status: i.status === 'done' ? 'open' : 'done' }))}>{i.status === 'done' ? 'Undo' : 'Done'}</button>
                  <button onClick={() => window.confirm('Delete this task?') && run(() => api('DELETE', '/tasks/' + i.id))}>Delete</button>
                </>
              )}
              {i.kind === 'interview' && i.link && <a className="btn" href={i.link} target="_blank" rel="noopener noreferrer">Join</a>}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
