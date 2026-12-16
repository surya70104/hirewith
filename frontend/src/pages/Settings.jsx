import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';

function Zoho({ me, saved }) {
  const s = me.company.settings || {};
  const [form, setForm] = useState({ from: s.fromEmail || me.company.email, dc: 'in', clientId: '', clientSecret: '', code: '' });
  const [testTo, setTestTo] = useState(s.zohoFrom || '');
  const [message, setMessage] = useState({ text: '', ok: false });
  const [busy, setBusy] = useState(false);
  const bind = (key, id) => ({ id, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const run = async (action) => {
    setBusy(true);
    try { await action(); } catch (e) { setMessage({ text: e.message, ok: false }); }
    setBusy(false);
  };
  const note = <p className={message.ok ? 'ok' : 'err'} role="status">{message.text}</p>;

  if (s.zohoFrom) {
    return (
      <div className="card">
        <h2>Email from your Zoho mailbox</h2>
        <p className="ok">Connected. Candidate emails are sent from <b>{s.zohoFrom}</b> (Zoho {s.zohoDc}) and appear in that mailbox's Sent folder. Replies come to the same inbox.</p>
        <label htmlFor="zt">Send a test to</label><input id="zt" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
        {note}
        <div className="actions-r">
          <button onClick={() => window.confirm('Disconnect Zoho Mail? Emails will go back to the outbox only.') && run(async () => { await api('DELETE', '/settings/zoho'); await saved(); })}>Disconnect</button>
          <button className="p" onClick={() => run(async () => { const r = await api('POST', '/settings/zoho/test', { to: testTo }); setMessage({ text: `Sent to ${r.to}. Check that inbox.`, ok: true }); })}>Send test email</button>
        </div>
      </div>
    );
  }
  return (
    <div className="card">
      <h2>Email from your Zoho mailbox</h2>
      <p className="hint">Send candidate emails from your own address (for example rs@whhoohh.com) through the Zoho Mail API. Takes about three minutes, once.</p>
      <div className="grid g2" style={{ gap: 32 }}>
        <ol className="steps-num" style={{ marginTop: 14 }}>
          <li>Open <a href="https://api-console.zoho.in" target="_blank" rel="noopener noreferrer">api-console.zoho.in</a> (use the .com / .eu console if your Zoho account is there), signed in as the mailbox owner.</li>
          <li><b>Add Client</b> → <b>Self Client</b> → Create. Copy the <b>Client ID</b> and <b>Client Secret</b>.</li>
          <li>Open the <b>Generate Code</b> tab. Scope: <code>ZohoMail.messages.CREATE,ZohoMail.accounts.READ</code>. Time duration: 10 minutes. Description: Hirewith. Click Create and copy the code.</li>
          <li>Paste it here and click Connect within the 10 minutes. The code works once.</li>
        </ol>
        <div>
          <label htmlFor="zf">Send emails from</label><input placeholder="rs@whhoohh.com" {...bind('from', 'zf')} />
          <label htmlFor="zdc">Zoho data centre</label><select {...bind('dc', 'zdc')}>{['in', 'com', 'eu', 'com.au', 'jp', 'ca', 'sa', 'uk'].map((d) => <option key={d} value={d}>zoho.{d}</option>)}</select>
          <div className="grid g2" style={{ rowGap: 0 }}>
            <div><label htmlFor="zi">Client ID</label><input autoComplete="off" {...bind('clientId', 'zi')} /></div>
            <div><label htmlFor="zk">Client Secret</label><input type="password" autoComplete="off" {...bind('clientSecret', 'zk')} /></div>
          </div>
          <label htmlFor="zc">Grant code</label><input autoComplete="off" {...bind('code', 'zc')} />
          {note}
          <div className="actions-r"><button className="p" disabled={busy} onClick={() => run(async () => { await api('POST', '/settings/zoho', form); await saved(); })}>Connect Zoho Mail</button></div>
        </div>
      </div>
    </div>
  );
}

function Telegram({ me, saved }) {
  const s = me.company.settings || {};
  const [token, setToken] = useState(s.telegramToken || '');
  const [chat, setChat] = useState(s.telegramChat || '');
  const [message, setMessage] = useState({ text: '', ok: true });
  const run = async (action, done) => {
    setMessage({ text: 'Working…', ok: true });
    try { await action(); setMessage({ text: done, ok: true }); } catch (e) { setMessage({ text: e.message, ok: false }); }
  };
  return (
    <div className="card">
      <h2>Telegram channel</h2>
      <p className="hint">Post jobs to your own channel. Free: create a bot with @BotFather, add it as an <b>administrator</b> of your channel, then enter its token and the channel name here.</p>
      <div className="grid g2" style={{ rowGap: 0 }}>
        <div><label htmlFor="tgt">Bot token</label><input id="tgt" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></div>
        <div><label htmlFor="tgc">Channel (like @mychannel)</label><input id="tgc" value={chat} onChange={(e) => setChat(e.target.value)} /></div>
      </div>
      <p className={message.ok ? 'ok' : 'err'} role="status">{message.text}</p>
      <div className="actions-r">
        <button onClick={() => run(async () => { await api('PUT', '/settings', { telegramToken: token, telegramChat: chat }); await saved(); }, 'Saved')}>Save</button>
        <button className="p" onClick={() => run(() => api('POST', '/settings/telegram/test', {}), 'Test message sent to the channel. Check it in Telegram.')}>Send test message</button>
      </div>
    </div>
  );
}

function Google({ local }) {
  const [state, setState] = useState(null);
  const load = () => api('GET', '/google/status').then(setState).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!state) return null;
  return (
    <div className="card">
      <h2>Google Calendar and Meet</h2>
      {state.connected ? (
        <>
          <p className="ok">Connected as <b>{state.email}</b>. Interviews can be added to that calendar with a Meet link.</p>
          <div className="actions-r"><button onClick={() => window.confirm('Disconnect Google? Events already made stay in your calendar.') && api('POST', '/google/disconnect', {}).then(load)}>Disconnect</button></div>
        </>
      ) : (
        <>
          <p className="hint">{state.available
            ? 'When you schedule an interview, Hirewith creates the calendar event and the Meet link. The candidate is told only when you click Send.'
            : local ? 'Not switched on yet: the server needs the Google keys (HIRING_GOOGLE_CLIENT_ID and HIRING_GOOGLE_CLIENT_SECRET).'
              : 'Google Calendar and Meet is not switched on in this demo. Interviews can still be scheduled, and the Send button opens WhatsApp and email with the message ready.'}</p>
          {state.available && <div className="actions-r"><a className="btn p" href="/api/google/auth/start">Connect Google</a></div>}
        </>
      )}
    </div>
  );
}

export default function Settings({ me, go, saved }) {
  const s = me.company.settings || {};
  const [form, setForm] = useState({ fromEmail: s.fromEmail || '', resendKey: s.resendKey || '', waToken: s.waToken || '', waPhoneId: s.waPhoneId || '', waTemplate: s.waTemplate || '', waInterviewTemplate: s.waInterviewTemplate || '', waTemplateLang: s.waTemplateLang || 'en' });
  const [testTo, setTestTo] = useState('');
  const [tested, setTested] = useState({ text: '', ok: true });
  const [message, setMessage] = useState({ text: '', ok: true });
  const field = (key, id, label) => <div><label htmlFor={id}>{label}</label><input id={id} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></div>;
  const save = async () => {
    try { await api('PUT', '/settings', form); await saved(); setMessage({ text: 'Saved', ok: true }); } catch (e) { setMessage({ text: e.message, ok: false }); }
  };
  const test = async () => {
    setTested({ text: 'Sending…', ok: true });
    try { const r = await api('POST', '/settings/whatsapp/test', { to: testTo }); setTested({ text: `WhatsApp accepted the test to ${r.to}. Check that phone.`, ok: true }); } catch (e) { setTested({ text: e.message, ok: false }); }
  };
  return (
    <>
      <PageHeader crumbs={<b>Messaging settings</b>} title="Messaging settings" />
      <p className="page-intro">Without keys, every message is saved to the outbox only (dry run). Email goes through Resend; WhatsApp through the Meta WhatsApp Cloud API (business-initiated messages need approved templates; free text only reaches people who messaged you in the last 24 hours).</p>
      <div className="card">
        <h2>Email & WhatsApp API keys</h2>
        <p className="hint">Configure Resend and the Meta WhatsApp Cloud API for live candidate communication.</p>
        <div className="grid g2" style={{ rowGap: 0 }}>
          {field('fromEmail', 's1', 'From email (verified in Resend)')}{field('resendKey', 's2', 'Resend API key')}
          {field('waToken', 's3', 'WhatsApp access token')}{field('waPhoneId', 's4', 'WhatsApp phone number ID')}
          {field('waTemplate', 's5', 'Template name for automatic messages (optional)')}{field('waInterviewTemplate', 's7', 'Template name for interview invites (optional)')}{field('waTemplateLang', 's6', 'Template language code')}
        </div>
        <p className={message.ok ? 'ok' : 'err'} role="status">{message.text}</p>
        <div className="actions-r"><button onClick={() => go('roles')}>Back</button><button className="p" onClick={save}>Save changes</button></div>
      </div>
      <div className="card">
        <h2>Test WhatsApp</h2>
        <p className="hint">Save your keys first. This sends Meta's ready-made "hello_world" message to the number.</p>
        <label htmlFor="wt">Phone number with country code</label><input id="wt" placeholder="+91 98765 43210" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
        <p className={tested.ok ? 'ok' : 'err'} role="status">{tested.text}</p>
        <div className="actions-r"><button className="p" onClick={test}>Send test WhatsApp</button></div>
      </div>
      <Telegram key={s.telegramToken || 'none'} me={me} saved={saved} />
      <Google local={!me.demo && /localhost|127\.0\.0\.1/.test(me.base || '')} />
      <Zoho key={s.zohoFrom || 'off'} me={me} saved={saved} />
    </>
  );
}
