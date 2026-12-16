import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';

const NEWS = [
  ['applicant', 'A new applicant', 'Name, role and score, with a link to review.'],
  ['question', 'A candidate asks a question', 'So you can answer it quickly.'],
  ['withdrew', 'A candidate withdraws and deletes their data', ''],
  ['activity', 'Other candidate activity', 'Resume uploaded, questions answered, assignment submitted.'],
];

const REMIND = [
  ['remindCandidates', 'Remind candidates before their interview', 'A day before and an hour before, only for interviews you sent with Send.'],
  ['remindMe', 'Remind me about my interviews', 'The same two times, by email.'],
];

function useNote() {
  const [note, setNote] = useState({ text: '', ok: true });
  const run = async (action, done) => {
    setNote({ text: 'Working…', ok: true });
    try { await action(); setNote({ text: done, ok: true }); } catch (e) { setNote({ text: e.message, ok: false }); }
  };
  return [note, run];
}

const Note = ({ note }) => <p className={note.ok ? 'ok' : 'err'} role="status">{note.text}</p>;

function Profile({ me, changed }) {
  const s = me.company.settings || {};
  const [name, setName] = useState(me.company.name);
  const [phone, setPhone] = useState(s.phone || '');
  const [website, setWebsite] = useState(s.website || '');
  const [note, run] = useNote();
  const pick = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 150000) { run(async () => { throw new Error('The logo is too big. Keep it under 150 KB'); }); return; }
    const reader = new FileReader();
    reader.onload = () => run(async () => { await api('PUT', '/account/logo', { data: reader.result }); await changed(); }, 'Logo saved');
    reader.readAsDataURL(file);
  };
  return (
    <div className="card narrow">
      <h2>Your company</h2>
      <div className="who" style={{ alignItems: 'center', marginBottom: 12 }}>
        {me.company.logo ? <img className="logo-big" alt="Company logo" src={`/api/public/logo/${me.company.id}?v=${me.company.logo}`} /> : <span className="avatar">{me.company.name.slice(0, 3)}</span>}
        <div>
          <b>{me.company.email}</b>
          <div className="hint">Your sign-in address. The logo shows in the menu and on your job pages (not on roles that hide the employer).</div>
          <div className="actions-l">
            <label className="btn" htmlFor="logo-file">{me.company.logo ? 'Change logo' : 'Upload logo'}</label>
            <input id="logo-file" type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} />
            {me.company.logo && <button type="button" onClick={() => run(async () => { await api('DELETE', '/account/logo'); await changed(); }, 'Logo removed')}>Remove</button>}
          </div>
        </div>
      </div>
      <div className="grid g2" style={{ rowGap: 0 }}>
        <div><label htmlFor="cn">Company name</label><input id="cn" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
        <div><label htmlFor="cp">Phone</label><input id="cp" value={phone} placeholder="+91 98765 43210" onChange={(e) => setPhone(e.target.value)} /></div>
      </div>
      <label htmlFor="cw">Website</label>
      <input id="cw" value={website} placeholder="https://" onChange={(e) => setWebsite(e.target.value)} />
      <Note note={note} />
      <div className="actions-r"><button className="p" onClick={() => run(async () => { await api('PUT', '/account/profile', { name, phone, website }); await changed(); }, 'Saved')}>Save profile</button></div>
    </div>
  );
}

function Notifications({ me, changed }) {
  const [choices, setChoices] = useState(null);
  const [note, run] = useNote();
  useEffect(() => { api('GET', '/account').then((a) => setChoices(a.notify)).catch(() => {}); }, [me.company.id]);
  if (!choices) return null;
  const flip = (key) => run(async () => { const r = await api('PUT', '/account/notify', { [key]: !choices[key] }); setChoices(r.notify); }, 'Saved');
  return (
    <div className="card narrow">
      <h2>Notifications</h2>
      <p className="hint">Email me at <b>{me.company.email}</b> when:</p>
      {NEWS.map(([key, label, hint]) => (
        <label key={key} className="check" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '8px 0' }}>
          <input type="checkbox" checked={!!choices[key]} onChange={() => flip(key)} />
          <span>{label}{hint && <span className="hint" style={{ display: 'block' }}>{hint}</span>}</span>
        </label>
      ))}
      <h3 style={{ marginTop: 14 }}>Interview reminders</h3>
      {REMIND.map(([key, label, hint]) => (
        <label key={key} className="check" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '8px 0' }}>
          <input type="checkbox" checked={!!choices[key]} onChange={() => flip(key)} />
          <span>{label}<span className="hint" style={{ display: 'block' }}>{hint}</span></span>
        </label>
      ))}
      <p className="hint">Sent through your own Gmail (Messaging settings → Google) or Zoho Mail.</p>
      <Note note={note} />
      <div className="actions-r"><button onClick={() => run(async () => { await api('POST', '/account/notify/test', {}); await changed(); }, 'Test email sent. Check your inbox.')}>Send test email</button></div>
    </div>
  );
}

function Connections({ go, changed }) {
  const [list, setList] = useState([]);
  const [note, run] = useNote();
  const load = () => api('GET', '/account/connections').then(setList).catch(() => {});
  useEffect(() => { load(); }, []);
  return (
    <div className="card narrow">
      <h2>Connected apps</h2>
      {list.map((c) => (
        <div key={c.id} className="conn">
          <span className={'dot ' + (c.connected ? 'on' : '')} aria-hidden="true" />
          <div className="grow"><b>{c.name}</b><div className="hint">{c.connected ? 'Connected' : 'Not connected'} · {c.detail}</div></div>
          {c.disconnect && (
            <button onClick={() => window.confirm(`Disconnect ${c.name}?`) && run(async () => { await api(c.disconnect.method, c.disconnect.path, c.disconnect.method === 'POST' ? {} : undefined); await load(); await changed(); }, `${c.name} disconnected`)}>Disconnect</button>
          )}
          {c.id !== 'linkedin' && <button onClick={() => go('settings')}>{c.connected ? 'Manage' : 'Set up'}</button>}
        </div>
      ))}
      <Note note={note} />
    </div>
  );
}

function Sessions({ changed }) {
  const [list, setList] = useState([]);
  const [note, run] = useNote();
  const load = () => api('GET', '/account/sessions').then(setList).catch(() => {});
  useEffect(() => { load(); }, []);
  const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const out = (s) => window.confirm(s.current ? 'Sign out of this browser? You will need to sign in again.' : `Sign out ${s.device}?`) &&
    run(async () => { const r = await api('DELETE', '/account/sessions/' + s.id); if (r.current) { await changed(); } else { await load(); } }, 'Signed out');
  return (
    <div className="card narrow">
      <h2>Where you are signed in</h2>
      {list.map((s) => (
        <div key={s.id} className="conn">
          <span className={'dot ' + (s.current ? 'on' : '')} aria-hidden="true" />
          <div className="grow"><b>{s.device}{s.current && ' (this browser)'}</b><div className="hint">{s.ip && `${s.ip} · `}signed in {when(s.signedInAt)}</div></div>
          <button onClick={() => out(s)}>Sign out</button>
        </div>
      ))}
      <Note note={note} />
      {list.length > 1 && <div className="actions-r"><button onClick={() => window.confirm('Sign out every other browser?') && run(async () => { await api('POST', '/account/sessions/sign-out-others', {}); await load(); }, 'Signed out everywhere else')}>Sign out all other browsers</button></div>}
    </div>
  );
}

export default function Account({ me, go, changed }) {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState({ text: '', ok: false });
  const save = async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/password', { old, next });
      setOld(''); setNext(''); setMessage({ text: 'Password changed. Your other browsers were signed out.', ok: true });
    } catch (err) { setMessage({ text: err.message, ok: false }); }
  };
  return (
    <>
      <PageHeader crumbs={<b>Account</b>} title="Account" />
      <Profile me={me} changed={changed} />
      <Notifications me={me} changed={changed} />
      <Connections go={go} changed={changed} />
      <Sessions changed={changed} />
      <div className="card narrow">
        <h2>Your data</h2>
        <p className="hint">Download everything you have in Hirewith (roles, candidates, messages, questions, activity and templates) as one file. It holds no passwords or keys.</p>
        <div className="actions-r"><a className="btn" href="/api/account/export">⬇ Download my data</a></div>
      </div>
      <form className="card narrow" onSubmit={save}>
        <h2>Change password</h2>
        <label htmlFor="p0">Current password</label>
        <input id="p0" type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} />
        <label htmlFor="p1">New password (8+ characters)</label>
        <input id="p1" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        <p className={message.ok ? 'ok' : 'err'} role="alert">{message.text}</p>
        <div className="actions-r"><button type="button" onClick={() => go('roles')}>Back</button><button className="p">Change password</button></div>
      </form>
    </>
  );
}
