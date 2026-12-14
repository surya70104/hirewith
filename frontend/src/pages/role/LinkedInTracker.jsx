// You send the invites and messages on LinkedIn yourself; this keeps track and enforces the safe limits (ADR-0003).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { ago, copy, openTab } from './common.jsx';

export default function LinkedInTracker({ reload }) {
  const [plan, setPlan] = useState(null);
  const [limits, setLimits] = useState({});
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState('');
  const load = useCallback(() => api('GET', '/linkedin/plan').then((p) => { setPlan(p); setLimits(p.limits); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!plan) return <p className="hint">{error || 'Loading…'}</p>;

  const { limits: L, usage: U } = plan;
  const run = async (action) => {
    setError('');
    try { await action(); await load(); await reload(); } catch (e) { setError(e.message); }
  };
  const post = (id, body) => api('POST', `/candidates/${id}/linkedin`, body);
  const mark = (x, event, label, primary) => (
    <button className={'n ' + (primary ? 'p' : '')} onClick={() => run(() => post(x.id, { event, by: 'manual', ...(event === 'greeted' ? { text: drafts[x.id] ?? x.greeting } : {}) }))}>{label}</button>
  );
  const bar = (n, m, label) => (
    <div className="li-q"><div className="li-ql"><span>{label}</span><b>{n} / {m}</b></div><div className="scbar"><span style={{ width: Math.min(100, Math.round((n / m) * 100)) + '%' }} /></div></div>
  );
  const row = (x, right) => (
    <div key={x.id} className="pf"><div className="grow"><b>{x.name}</b> <span className="sc">{x.score}</span><div className="hint clamp1">{x.headline} · {x.role}</div></div>{right}</div>
  );
  const profile = (x) => <a className="btn n" href={x.profileUrl} target="_blank" rel="noopener noreferrer">Profile ↗</a>;
  const limit = (key, label, max) => (
    <div><label htmlFor={key}>{label}</label><input id={key} type="number" min="1" max={max} value={limits[key] ?? ''} onChange={(e) => setLimits({ ...limits, [key]: e.target.value })} /></div>
  );
  return (
    <>
      <div className="li-layout">
        <div>
          <div className="card">
            <h2>Today (all open roles)</h2>
            <p><span className={'pill ' + (plan.window && !plan.paused ? 'active' : '')}>{plan.paused ? '⏸ Paused. Nothing is sent until you resume.' : plan.window ? 'Sending window is open (weekdays 09:30–19:30 IST).' : 'Outside the sending window (weekdays 09:30–19:30 IST). Nothing is sent now.'}</span></p>
            {bar(U.invitesToday, L.invitesDay, 'Invites today')}{bar(U.invitesWeek, L.invitesWeek, 'Invites in the last 7 days')}{bar(U.greetToday, L.greetDay, 'Greetings today')}
            <p className="hint">Pipeline: {plan.waitingInvite} to invite · {plan.counts.invited} invited · {plan.counts.accepted} to greet · {plan.counts.greeted} greeted · {plan.counts.replied} replied · {plan.counts.declined} not interested</p>
          </div>
          <div className="card">
            <h3>Greet ({plan.toGreet.length})</h3>
            {plan.toGreet.map((x) => (
              <div key={x.id} className="pf">
                <div className="grow">
                  <b>{x.name}</b> <span className="sc">{x.score}</span> <span className="hint">{x.role}</span>
                  <textarea rows={3} aria-label={'Greeting for ' + x.name} value={drafts[x.id] ?? x.greeting} onChange={(e) => setDrafts({ ...drafts, [x.id]: e.target.value })}
                    onBlur={() => drafts[x.id] != null && post(x.id, { greeting: drafts[x.id] }).catch((e) => setError(e.message))} />
                </div>
                <div className="row">
                  <button className="n" onClick={() => { copy(drafts[x.id] ?? x.greeting); openTab(x.profileUrl); }}>Copy & open</button>
                  {mark(x, 'greeted', 'Mark greeted', true)}
                </div>
              </div>
            ))}
            {!plan.toGreet.length && <p className="hint">Nobody to greet right now.</p>}
          </div>
          <div className="card">
            <h3>Invite today ({plan.toInvite.length} of {plan.waitingInvite} waiting)</h3>
            <p className="hint">Best score first, within today's limits. Send the invite without a note; the greeting follows when they accept.</p>
            {plan.toInvite.map((x) => row(x, <>{profile(x)}{mark(x, 'invited', 'Mark invited', true)}</>))}
            {!plan.toInvite.length && <p className="hint">Nothing to invite today.</p>}
          </div>
          <div className="card">
            <h3>Waiting to accept ({plan.pending.length})</h3>
            {plan.pending.map((x) => row(x, <><span className="hint">{x.li.invitedAt && ago(x.li.invitedAt)}</span>{mark(x, 'accepted', 'Accepted', true)}</>))}
            {!plan.pending.length && <p className="hint">No pending invites.</p>}
          </div>
          <div className="card">
            <h3>Withdraw ({plan.toWithdraw.length})</h3>
            <p className="hint">Invites older than {L.withdrawAfterDays} days. Withdraw them on LinkedIn (My Network → Manage → Sent), then mark here.</p>
            {plan.toWithdraw.map((x) => row(x, <>{profile(x)}{mark(x, 'withdrawn', 'Withdrawn')}</>))}
            {!plan.toWithdraw.length && <p className="hint">None.</p>}
          </div>
        </div>
        <div className="card">
          <h2>Limits</h2>
          <p className="hint">Hirewith refuses anything over these. LinkedIn restricts accounts that invite or message too much; stay well under about 100 invites a week.</p>
          <div className="grid g2">
            {limit('invitesDay', 'Invites per day (max 25)', 25)}{limit('invitesWeek', 'Invites per 7 days (max 100)', 100)}
            {limit('greetDay', 'Greetings per day (max 40)', 40)}{limit('withdrawAfterDays', 'Withdraw invites after (days)', 60)}
          </div>
          <div className="row">
            <button className="p n" onClick={() => run(() => api('PUT', '/linkedin/settings', { invitesDay: Number(limits.invitesDay), invitesWeek: Number(limits.invitesWeek), greetDay: Number(limits.greetDay), withdrawAfterDays: Number(limits.withdrawAfterDays) }))}>Save limits</button>
            <button className="n" onClick={() => run(() => api('PUT', '/linkedin/settings', { paused: !plan.paused }))}>{plan.paused ? '▶ Resume sending' : '⏸ Pause sending'}</button>
          </div>
          <p className="hint">A scheduled Claude task runs on weekdays at 10:30 IST in your signed-in browser. It marks who accepted, prepares this batch and asks you once ("go"). Then it sends at a human pace, logs each one here, and stops on any LinkedIn warning.</p>
        </div>
      </div>
      <p className="err" role="alert">{error}</p>
    </>
  );
}
