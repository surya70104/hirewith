import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';

// You send the invites and messages on LinkedIn yourself; this keeps track and enforces the safe limits (ADR-0003).
export default function LinkedInTracker({ roleId }) {
  const [plan, setPlan] = useState(null);
  const [limits, setLimits] = useState({});
  const [error, setError] = useState('');
  const load = useCallback(() => api('GET', '/linkedin/plan').then((p) => { setPlan(p); setLimits(p.limits); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const run = async (action) => {
    setError('');
    try { await action(); await load(); } catch (e) { setError(e.message); }
  };
  const mark = (p, event, extra = {}) => run(() => api('POST', `/candidates/${p.id}/linkedin`, { event, ...extra }));
  const copy = (text) => navigator.clipboard.writeText(text).catch(() => setError('Could not copy.'));
  if (!plan) return <p className="err">{error}</p>;

  const list = (title, people, actions, empty) => (
    <div className="card">
      <h3>{title} <span className="count">{people.length}</span></h3>
      {!people.length && <p className="hint">{empty}</p>}
      {people.map((p) => (
        <div key={p.id} className="pf">
          <div className="grow"><b>{p.name}</b><div className="hint">{[p.role, p.headline, `score ${p.score}`].filter(Boolean).join(' · ')}</div>{p.greeting && <pre className="intro">{p.greeting}</pre>}</div>
          {p.profileUrl && <a className="btn" href={p.profileUrl} target="_blank" rel="noopener noreferrer">Open profile</a>}
          {actions(p)}
        </div>
      ))}
    </div>
  );
  const mine = (people) => people.filter((p) => p.roleId === roleId);

  return (
    <>
      <p className="hint">
        {plan.paused ? 'Paused. Nothing is suggested until you resume.' : plan.window ? 'Sending window is open (weekdays 09:30–19:30 IST).' : 'Outside the sending window (weekdays 09:30–19:30 IST).'}
        {' '}Today: {plan.usage.invitesToday}/{plan.limits.invitesDay} invites, {plan.usage.greetToday}/{plan.limits.greetDay} greetings. This week: {plan.usage.invitesWeek}/{plan.limits.invitesWeek}.
      </p>
      <p className="err" role="alert">{error}</p>
      {list('Invite today', mine(plan.toInvite), (p) => <button onClick={() => mark(p, 'invited')}>I sent the invite</button>, 'People with a LinkedIn profile and a score of 40 or more appear here.')}
      {list('Greet those who accepted', mine(plan.toGreet), (p) => <><button onClick={() => copy(p.greeting)}>Copy</button><button onClick={() => mark(p, 'greeted')}>I sent it</button></>, 'Nobody waiting.')}
      {list('Waiting for them to accept', mine(plan.pending), (p) => <><button onClick={() => mark(p, 'accepted')}>Accepted</button><button onClick={() => mark(p, 'withdrawn')}>Withdrawn</button></>, 'No pending invites.')}
      <div className="card">
        <h3>Limits</h3>
        <div className="row">
          {[['invitesDay', 'Invites a day'], ['invitesWeek', 'Invites a week'], ['greetDay', 'Greetings a day'], ['withdrawAfterDays', 'Withdraw after (days)']].map(([key, label]) => (
            <label key={key}>{label}<input type="number" min="1" value={limits[key] || ''} onChange={(e) => setLimits({ ...limits, [key]: Number(e.target.value) })} /></label>
          ))}
        </div>
        <div className="row">
          <button className="p" onClick={() => run(() => api('PUT', '/linkedin/settings', limits))}>Save limits</button>
          <button onClick={() => run(() => api('PUT', '/linkedin/settings', { paused: !plan.paused }))}>{plan.paused ? 'Resume' : 'Pause'}</button>
        </div>
      </div>
    </>
  );
}
