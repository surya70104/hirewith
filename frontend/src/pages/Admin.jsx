import { useCallback, useEffect, useState } from 'react';
import { planPrice, rupees } from './Pricing.jsx';

const when = (ts) => (ts ? new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'no time');

// The key lives only in this tab's memory and travels in a header, never in the address.
async function call(key, method, url, body) {
  const reply = await fetch('/api' + url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined });
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(data.error || reply.statusText);
  return data;
}

function Table({ head, rows, empty }) {
  if (!rows.length) return <p className="hint">{empty}</p>;
  return (
    <div className="scroll-x">
      <table className="tbl">
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((cells, i) => <tr key={i}>{cells.map((c, n) => <td key={n}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export default function Admin() {
  const [typed, setTyped] = useState('');
  const [key, setKey] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState({ plan: 'free', note: '', days: 14 });
  const [made, setMade] = useState(null);

  const load = useCallback(async (k) => {
    const summary = await call(k, 'GET', '/admin/summary'); // first, so a wrong key fails once, not six times
    const [plans, calendar, requests, invites, alerts, log] = await Promise.all(
      ['/public/plans', '/admin/calendar', '/admin/requests', '/admin/invites', '/admin/alerts', '/admin/plan-log'].map((url) => call(k, 'GET', url)));
    setData({ summary, plans, calendar, requests, invites, alerts, log });
  }, []);
  useEffect(() => { document.title = 'Hirewith admin'; }, []);

  const run = async (action) => {
    setError('');
    try { await action(); } catch (e) { setError(e.message); }
  };
  const open = (e) => {
    e.preventDefault();
    run(async () => { await load(typed); setKey(typed); setTyped(''); });
  };

  if (!data) {
    return (
      <main className="wrap">
        <form className="card narrow" onSubmit={open}>
          <h2>Hirewith admin</h2>
          <p className="hint">Whhoohh staff only. The key is kept in this tab's memory and never stored.</p>
          <label htmlFor="ak">Admin key</label>
          <input id="ak" type="password" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <p className="err" role="alert">{error}</p>
          <button className="p">Open admin</button>
        </form>
      </main>
    );
  }

  const names = Object.fromEntries(data.plans.map((p) => [p.id, p.name]));
  const setPlan = (email, plan) => run(async () => { await call(key, 'POST', '/admin/plan', { email, plan }); await load(key); });
  const openAs = (email) => {
    const reason = window.prompt(`Open the workspace of ${email}? This is recorded. Reason:`);
    if (reason === null) return;
    run(async () => { await call(key, 'POST', '/admin/open-as', { email, reason }); window.location.href = '/'; });
  };
  const create = (e) => {
    e.preventDefault();
    run(async () => { setMade(await call(key, 'POST', '/admin/invites', invite)); await load(key); });
  };

  return (
    <main className="wrap">
      <h1>Hirewith admin</h1>
      <p className="err" role="alert">{error}</p>
      <form className="card" onSubmit={create}>
        <h2>Invite a company</h2>
        <p className="hint">A one-time sign-up link. Send it by email or WhatsApp; the company starts on the plan you pick.</p>
        <div className="row">
          <label>Plan<select value={invite.plan} onChange={(e) => setInvite({ ...invite, plan: e.target.value })}>
            {data.plans.map((p) => <option key={p.id} value={p.id}>{p.price || p.perHire ? `${p.name} (${planPrice(p).join(' ')})` : p.name}</option>)}
          </select></label>
          <label>Who is it for<input value={invite.note} onChange={(e) => setInvite({ ...invite, note: e.target.value })} /></label>
          <label>Valid for (days)<input type="number" min="1" max="90" value={invite.days} onChange={(e) => setInvite({ ...invite, days: e.target.value })} /></label>
        </div>
        <button className="p">Create invite link</button>
        {made && <p><code>{made.link}</code></p>}
      </form>
      <div className="card">
        <h2>Companies and billing this month</h2>
        <Table head={['Company', 'Plan', 'Roles', 'Candidates', 'Hires', 'Due', '']} empty="No companies yet." rows={data.summary.map((c) => [
          <>{c.name}<div className="hint">{c.email}</div></>,
          <select aria-label={'Plan for ' + c.name} value={c.plan} onChange={(e) => setPlan(c.email, e.target.value)}>{data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>,
          `${c.used.roles}/${c.limits.roles}`, c.used.candidates, c.hiresThisMonth, rupees(c.dueThisMonthInr),
          <button onClick={() => openAs(c.email)}>Open workspace</button>,
        ])} />
      </div>
      <div className="card">
        <h2>All clients: next 8 days</h2>
        <Table head={['When', 'Client', 'What', 'Role', 'Kind']} empty="Nothing scheduled." rows={data.calendar.map((x) => [
          when(x.at), x.company,
          <>{x.title}{x.link && <> · <a href={x.link} target="_blank" rel="noopener noreferrer">Join</a></>}</>,
          x.role || '', [x.kind, x.status].filter(Boolean).join(' · '),
        ])} />
      </div>
      <div className="card">
        <h2>Access requests</h2>
        <Table head={['When', 'Company', 'Contact', 'Plan', 'Roles', 'Message', 'Consent']} empty="No requests yet." rows={data.requests.map((r) => [
          when(r.ts), r.company, <>{r.name}<div><a href={'mailto:' + r.email}>{r.email}</a></div>{r.phone}</>,
          names[r.plan] || '', r.roles, r.message, [r.consentEmail && 'email', r.consentWhatsapp && 'WhatsApp'].filter(Boolean).join(', '),
        ])} />
      </div>
      <div className="card">
        <h2>Invites</h2>
        <Table head={['For', 'Plan', 'Link', 'Status']} empty="No invites yet." rows={data.invites.map((i) => [
          i.note, names[i.plan] || i.plan, i.usedBy ? '' : <code>{i.link}</code>,
          i.usedBy ? 'used by ' + i.usedBy : new Date(i.expires) < new Date() ? 'expired' : 'open until ' + new Date(i.expires).toLocaleDateString(),
        ])} />
      </div>
      <div className="card">
        <h2>WhatsApp alerts to the hiring desk</h2>
        <p className="hint">{data.alerts.configured ? `Sending to ${data.alerts.to || 'nobody: set HIRING_WA_ALERT_TO'}.` : 'Not connected. Set HIRING_WA_TOKEN and HIRING_WA_PHONE_ID on the server. Until then alerts are only listed here.'}</p>
        <Table head={['When', 'Alert', 'Status']} empty="No alerts yet." rows={data.alerts.alerts.slice(0, 30).map((a) => [
          when(a.ts), <pre className="intro">{a.text}</pre>, <>{a.status}{a.error && <div className="hint">{a.error}</div>}</>,
        ])} />
      </div>
      <div className="card">
        <h2>Plan changes</h2>
        <Table head={['When', 'Company', 'From', 'To']} empty="No plan changes yet." rows={data.log.map((l) => [when(l.ts), l.email, names[l.from] || l.from, names[l.to] || l.to])} />
      </div>
    </main>
  );
}
