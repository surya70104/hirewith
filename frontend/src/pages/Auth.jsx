import { useState } from 'react';
import { api } from '../api.js';
import { Legal } from './Pricing.jsx';
import RequestAccess from './RequestAccess.jsx';

function Field({ id, label, type = 'text', value, onChange, ...rest }) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
    </>
  );
}

// A small form: one field per entry, one button, the server's message on failure.
function Card({ title, hint, fields, button, buttonClass, send }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.name, f.initial || ''])));
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try { await send(values); } catch (err) { setError(err.message); }
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>{title}</h2>
      <p className="hint">{hint}</p>
      {fields.map((f) => (
        <Field key={f.name} id={f.id} label={f.label} type={f.type} autoComplete={f.autoComplete}
          value={values[f.name]} onChange={(v) => setValues((old) => ({ ...old, [f.name]: v }))} />
      ))}
      <p className="err" role="alert">{error}</p>
      <button className={buttonClass}>{button}</button>
    </form>
  );
}

export default function Auth({ onSignedIn }) {
  const code = new URLSearchParams(window.location.search).get('code') || '';
  const post = (url) => async (values) => { await api('POST', url, values); await onSignedIn(); };
  return (
    <div className="authbox">
      <div className="grid g2">
        <Card title="Sign in" hint="Access your hiring workspace" button="Sign in" buttonClass="ink" send={post('/login')}
          fields={[
            { id: 'le', name: 'email', label: 'Work email', autoComplete: 'username' },
            { id: 'lp', name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
          ]} />
        <Card title="New company account" hint="Set up your company workspace" button="Create account" buttonClass="p" send={post('/register')}
          fields={[
            { id: 'rn', name: 'name', label: 'Company name' },
            { id: 're', name: 'email', label: 'Work email' },
            { id: 'rp', name: 'password', label: 'Password (8+ characters)', type: 'password', autoComplete: 'new-password' },
            { id: 'ri', name: 'invite', label: 'Invite code', initial: code },
          ]} />
      </div>
      <p className="hint">Hirewith is invite-only for now. No invite code? <a href="#request">Request access</a> · <a href="/pricing">See pricing</a></p>
      <RequestAccess />
      <Legal />
    </div>
  );
}
