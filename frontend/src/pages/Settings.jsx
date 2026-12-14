import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';

const EMPTY_ZOHO = { dc: 'in', from: '', clientId: '', clientSecret: '', code: '' };

export default function Settings() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({});
  const [zoho, setZoho] = useState(EMPTY_ZOHO);
  const [message, setMessage] = useState({ text: '', ok: true });

  const take = (reply) => { setData(reply); setForm(reply.settings); };
  useEffect(() => { api('GET', '/settings').then(take).catch((e) => setMessage({ text: e.message, ok: false })); }, []);
  const run = async (action, done) => {
    setMessage({ text: 'Working…', ok: true });
    try { await action(); setMessage({ text: done, ok: true }); } catch (e) { setMessage({ text: e.message, ok: false }); }
  };
  const bind = (key) => ({ id: key, value: form[key] || '', onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const zbind = (key) => ({ id: 'z' + key, value: zoho[key], onChange: (e) => setZoho({ ...zoho, [key]: e.target.value }) });
  const save = () => run(async () => {
    const { fromEmail = '', resendKey = '', waToken = '', waPhoneId = '' } = form;
    take(await api('PUT', '/settings', { fromEmail, resendKey, waToken, waPhoneId }));
  }, 'Saved');

  if (!data) return <p className="err">{message.text}</p>;
  return (
    <>
      <PageHeader crumbs={<b>Messaging settings</b>} title="Messaging settings" />
      <p className={message.ok ? 'ok' : 'err'} role="status">{message.text}</p>
      <div className="card narrow">
        <h2>Email from your Zoho mailbox</h2>
        {data.zohoReady ? (
          <>
            <p>Connected: <b>{data.settings.zohoFrom}</b></p>
            <div className="row">
              <button className="p" onClick={() => run(() => api('POST', '/settings/zoho/test', {}), 'Test email sent')}>Send test email</button>
              <button onClick={() => run(async () => take(await api('DELETE', '/settings/zoho')), 'Disconnected')}>Disconnect</button>
            </div>
          </>
        ) : (
          <>
            <p className="hint">From Zoho's API console: a Self Client's ID, secret and a one-time grant code.</p>
            <label htmlFor="zdc">Zoho data centre</label>
            <select {...zbind('dc')}>{['in', 'com', 'eu', 'com.au', 'jp'].map((d) => <option key={d}>{d}</option>)}</select>
            <label htmlFor="zfrom">Send emails from</label><input {...zbind('from')} />
            <label htmlFor="zclientId">Client ID</label><input {...zbind('clientId')} />
            <label htmlFor="zclientSecret">Client Secret</label><input type="password" {...zbind('clientSecret')} />
            <label htmlFor="zcode">Grant code</label><input {...zbind('code')} />
            <button className="p" onClick={() => run(async () => { take(await api('POST', '/settings/zoho', zoho)); setZoho(EMPTY_ZOHO); }, 'Zoho Mail connected')}>Connect Zoho Mail</button>
          </>
        )}
      </div>
      <div className="card narrow">
        <h2>Or email through Resend</h2>
        <label htmlFor="fromEmail">From address</label><input {...bind('fromEmail')} />
        <label htmlFor="resendKey">Resend API key</label><input {...bind('resendKey')} />
        <h2>WhatsApp Business (Cloud API)</h2>
        <p className="hint">From Meta. Needs a paid plan. Saved keys show only their last three characters.</p>
        <label htmlFor="waPhoneId">Phone number ID</label><input {...bind('waPhoneId')} />
        <label htmlFor="waToken">Access token</label><input {...bind('waToken')} />
        <div className="actions-r"><button className="p" onClick={save}>Save</button></div>
      </div>
    </>
  );
}
