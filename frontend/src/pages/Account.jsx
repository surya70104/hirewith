import { useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';

export default function Account({ me }) {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState({ text: '', ok: false });
  const save = async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/password', { old, next });
      setOld(''); setNext(''); setMessage({ text: 'Password changed', ok: true });
    } catch (err) { setMessage({ text: err.message, ok: false }); }
  };
  return (
    <>
      <PageHeader crumbs={<b>Account</b>} title="Account" />
      <div className="card narrow">
        <div className="who">
          <span className="avatar">{me.company.name.slice(0, 3)}</span>
          <div><b>{me.company.name}</b><div className="hint">{me.company.email}</div></div>
        </div>
      </div>
      <div className="card narrow">
        <h2>Plan: {me.usage.planName}</h2>
        <p className="hint">{me.usage.used.roles} of {me.usage.limits.roles} open roles, {me.usage.used.candidates} of {me.usage.limits.candidates} candidates.
          {me.usage.dueThisMonthInr ? ` Due this month: Rs ${me.usage.dueThisMonthInr.toLocaleString('en-IN')}.` : ''} <a href="/pricing">See all plans</a></p>
      </div>
      <form className="card narrow" onSubmit={save}>
        <h2>Change password</h2>
        <label htmlFor="p0">Current password</label>
        <input id="p0" type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} />
        <label htmlFor="p1">New password (8+ characters)</label>
        <input id="p1" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        <p className={message.ok ? 'ok' : 'err'} role="alert">{message.text}</p>
        <div className="actions-r"><button className="p">Change password</button></div>
      </form>
    </>
  );
}
