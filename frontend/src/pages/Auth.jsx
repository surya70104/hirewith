// The public front page: what Hirewith does, then one box at a time: sign in, sign up by invite, or "request access".
// The address says which: /#signup, /#request, anything else is sign in. Invite links (/signup?code=) open sign up.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Legal } from './Pricing.jsx';
import RequestAccess from './RequestAccess.jsx';

function Password({ id, label, value, onChange, onEnter, autoComplete }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="pw">
        <input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onEnter()} />
        <button type="button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
      </div>
    </>
  );
}

const boxFor = (code) => {
  const hash = window.location.hash;
  if (hash === '#request') return 'request';
  if (hash === '#signup') return 'signup';
  return !hash && (code || window.location.pathname === '/signup') ? 'signup' : 'signin';
};

export default function Auth({ onSignedIn }) {
  const code = new URLSearchParams(window.location.search).get('code') || '';
  const [login, setLogin] = useState({ email: '', password: '' });
  const [join, setJoin] = useState({ name: '', email: '', password: '', invite: code });
  const [errors, setErrors] = useState({});
  const [box, setBox] = useState(() => boxFor(code));
  useEffect(() => {
    const change = () => { setErrors({}); setBox(boxFor(code)); };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, [code]);
  // after choosing another box, bring it into view
  useEffect(() => {
    if (window.location.hash === '#how') document.getElementById('how')?.scrollIntoView();
    else if (window.location.hash) document.getElementById('auth')?.scrollIntoView();
  }, [box]);

  const signIn = async () => {
    setErrors({});
    if (!login.email.trim() || !login.password) return setErrors({ login: 'Enter your email and password.' });
    try { await api('POST', '/login', login); await onSignedIn(); } catch (e) { setErrors({ login: e.message }); }
  };
  const create = async () => {
    setErrors({});
    try { await api('POST', '/register', join); window.history.replaceState(null, '', '/'); await onSignedIn(); } catch (e) { setErrors({ join: e.message }); }
  };
  const field = (values, set, key, id, label, onEnter, extra = {}) => (
    <>
      <label htmlFor={id}>{label}</label>
      <input id={id} value={values[key]} onChange={(e) => set({ ...values, [key]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onEnter()} {...extra} />
    </>
  );
  return (
    <>
      <header className="top"><a className="brand" href="/"><img src="/logo.svg" alt="" />Hirewith<small>by Whhoohh</small></a><span className="sp" /><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a className="btn" href="/#auth">Sign in</a></header>
      <section className="hero">
        <div className="in">
          <span className="tag">Hirewith by Whhoohh</span>
          <h1>Hire the right people, fast.<br />Pay when it works.</h1>
          <p>Define your hiring journey once. Hirewith publishes your role to Google Jobs and free portals, scores applicants, sends assignments, and messages candidates on email and WhatsApp, with consent.</p>
          <div className="cta"><a className="btn p" href={code ? '#signup' : '#auth'}>{code ? 'Create your account' : 'Sign in or start free'} →</a><a className="btn" href="/pricing">See pricing</a></div>
        </div>
      </section>
      <div className="steps" id="how">
        {[['01', 'Tell us the role', 'A short hiring-manager form: skills, experience, location, pay, assignment.'],
          ['02', 'Find candidates', 'Apply page on Google Jobs, free portals, and a sourcing copilot you approve.'],
          ['03', 'Run your journey', 'One click sends each applicant a personal intro on your WhatsApp or email, asking for exactly what that role needs. Then your stages, assignments and ranked candidates with clear reasons.'],
          ['04', 'Pay per hire', 'Free to start. Rs 4,999 only when a hire joins, or a flat monthly plan.']].map(([n, title, text]) => (
            <div key={n} className="card"><span className="num">{n}</span><h3>{title}</h3><p className="hint">{text}</p></div>
        ))}
      </div>
      <div className={'authbox' + (box === 'request' ? '' : ' one')} id="auth">
        {box === 'signin' && (
          <div className="card" key="signin">
            <h2>Sign in</h2>
            <p className="hint">Access your hiring workspace</p>
            {field(login, setLogin, 'email', 'le', 'Work email', signIn, { autoComplete: 'username', placeholder: 'name@company.com' })}
            <Password id="lp" label="Password" autoComplete="current-password" value={login.password} onChange={(password) => setLogin({ ...login, password })} onEnter={signIn} />
            <p className="err" role="alert">{errors.login}</p>
            <button className="ink" onClick={signIn}>Sign in</button>
            <p className="hint swap">New to Hirewith? <a href="#signup">Sign up</a></p>
          </div>
        )}
        {box === 'signup' && (
          <div className="card" key="signup">
            <h2>Sign up</h2>
            <p className="hint">Set up your company workspace</p>
            {field(join, setJoin, 'name', 'rn', 'Company name', create)}
            {field(join, setJoin, 'email', 're', 'Work email', create, { placeholder: 'you@company.com' })}
            <Password id="rp" label="Password (8+ characters)" autoComplete="new-password" value={join.password} onChange={(password) => setJoin({ ...join, password })} onEnter={create} />
            {field(join, setJoin, 'invite', 'ri', 'Invite code', create, { placeholder: 'hw-xxxxxxxxxxxx' })}
            <p className="err" role="alert">{errors.join}</p>
            <button className="p" onClick={create}>Create account</button>
            <p className="hint swap">Don't have an invitation code? <a href="#request">Request access</a> and we reply within 1 day.</p>
            <p className="hint swap">Already have an account? <a href="#auth">Sign in</a></p>
          </div>
        )}
        {box === 'request' && (
          <>
            <RequestAccess />
            <p className="hint swap">Already have an account? <a href="#auth">Sign in</a></p>
          </>
        )}
      </div>
      <Legal />
    </>
  );
}
