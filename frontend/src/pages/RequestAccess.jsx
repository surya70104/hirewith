import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const PLANS = [['free', 'Free'], ['perhire', 'Pay per hire'], ['growth', 'Growth'], ['agency', 'Agency'], ['', 'Not sure yet']];

// Sign-up is by invite; this is the way in for everyone else.
export default function RequestAccess() {
  const wanted = new URLSearchParams(window.location.search).get('plan');
  const [form, setForm] = useState({
    company: '', name: '', email: '', phone: '', plan: PLANS.some(([id]) => id === wanted) ? wanted : 'free', roles: '', message: '',
    consentEmail: true, consentWhatsapp: false,
  });
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const card = useRef(null);
  useEffect(() => { if (window.location.hash === '#request') card.current?.scrollIntoView(); }, []);

  const bind = (key) => ({ id: 'q' + key, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const tick = (key) => ({ type: 'checkbox', checked: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.checked }) });
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try { await api('POST', '/public/request-access', form); setSent(true); } catch (err) { setError(err.message); }
  };

  if (sent) return <div className="card" id="request" ref={card}><h2>Thank you</h2><p>We have your request and will email your invite link, usually the same day.</p></div>;
  return (
    <form className="card" id="request" ref={card} onSubmit={submit} noValidate style={{ marginTop: 16 }}>
      <div className="req-head"><h2>Request access</h2><p className="hint">Tell us what you are hiring for. We send your invite link by email, usually the same day.</p></div>
      <div className="grid g2" style={{ marginTop: 14, rowGap: 12 }}>
        <div><label htmlFor="qcompany">Company</label><input {...bind('company')} /></div>
        <div><label htmlFor="qname">Your name</label><input {...bind('name')} /></div>
        <div><label htmlFor="qemail">Work email</label><input type="email" autoComplete="email" {...bind('email')} /></div>
        <div><label htmlFor="qphone">WhatsApp / phone (optional)</label><input type="tel" placeholder="+91 98765 43210" {...bind('phone')} /></div>
        <div><label htmlFor="qplan">Plan you are interested in</label><select {...bind('plan')}>{PLANS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></div>
        <div><label htmlFor="qroles">Roles to hire</label><input placeholder="e.g. 3 sales, 1 developer" {...bind('roles')} /></div>
      </div>
      <label htmlFor="qmessage">Anything else</label><textarea rows={3} {...bind('message')} />
      <label className="check"><input {...tick('consentEmail')} /> Email me my invite and Hirewith updates</label>
      <label className="check"><input {...tick('consentWhatsapp')} /> I am happy to be contacted on WhatsApp</label>
      <p className="err" role="alert">{error}</p>
      <button className="p">Request access</button>
    </form>
  );
}
