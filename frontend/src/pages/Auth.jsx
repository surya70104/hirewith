// The public front page: what Hirewith does. Three buttons at the top (Sign in, Sign up, Request access) each open their form in a box.
// The address says which: /#auth, /#signup, /#request. Invite links (/signup?code=) open sign up. No hash and no invite: no box.
import { useEffect, useRef, useState } from 'react';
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
  if (hash === '#auth') return 'signin';
  return !hash && (code || window.location.pathname === '/signup') ? 'signup' : '';
};

const STEPS = [
  ['01', 'Tell us the role', 'A short hiring-manager form: skills, experience, location, pay, assignment.'],
  ['02', 'Find candidates', 'Apply page on Google Jobs, free portals, and a sourcing copilot you approve.'],
  ['03', 'Run your journey', 'One click sends each applicant a personal intro on your WhatsApp or email, asking for exactly what that role needs. Then your stages, assignments and ranked candidates with clear reasons.'],
  ['04', 'Pay per hire', 'Free to start. Rs 4,999 only when a hire joins, or a flat monthly plan.'],
];

// the four steps, as a row that scrolls sideways: swipe, drag, or use the arrows
function HowItWorks() {
  const track = useRef(null);
  const drag = useRef(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const measure = () => {
    const t = track.current;
    if (t) setEdge({ start: t.scrollLeft < 8, end: t.scrollLeft + t.clientWidth >= t.scrollWidth - 8 });
  };
  useEffect(() => { measure(); window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }, []);
  const slide = (dir) => {
    const t = track.current;
    const card = t.querySelector('.how-card');
    t.scrollBy({ left: dir * (card.offsetWidth + 16), behavior: 'smooth' });
  };
  const stop = () => { drag.current = null; track.current?.classList.remove('dragging'); };
  return (
    <section className="how" id="how" aria-label="What Hirewith does">
      {!edge.start && <button type="button" className="how-arrow prev" aria-label="Previous" onClick={() => slide(-1)}>‹</button>}
      {!edge.end && <button type="button" className="how-arrow next" aria-label="Next" onClick={() => slide(1)}>›</button>}
      <div className="how-track" ref={track} tabIndex={0} onScroll={measure}
        onPointerDown={(e) => { if (e.pointerType === 'mouse') { drag.current = { x: e.clientX, left: track.current.scrollLeft }; } }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const moved = e.clientX - drag.current.x;
          if (Math.abs(moved) > 4) track.current.classList.add('dragging');
          track.current.scrollLeft = drag.current.left - moved;
        }}
        onPointerUp={stop} onPointerLeave={stop}>
        {STEPS.map(([n, title, text]) => (
          <div key={n} className="how-card"><span className="how-num">{n}</span><h3>{title}</h3><p>{text}</p></div>
        ))}
      </div>
    </section>
  );
}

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
  useEffect(() => { if (window.location.hash === '#how') document.getElementById('how')?.scrollIntoView(); }, []);
  const close = () => { window.history.replaceState(null, '', window.location.pathname); setErrors({}); setBox(''); };
  useEffect(() => {
    if (!box) return undefined;
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden'; // the page behind does not scroll
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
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
      <header className="top"><a className="brand" href="/"><img src="/logo.svg" alt="" />Hirewith<small>by Whhoohh</small></a><span className="sp" /><a className="btn tb tb-in" href="/#auth">Sign in</a><a className="btn tb tb-up" href="/#signup">Sign up</a><a className="btn tb tb-req" href="/#request"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 8 8 5.5L20 8" /></svg>Request access</a></header>
      <section className="hero">
        <div className="in">
          <span className="tag">Hirewith by Whhoohh</span>
          <h1>Hire the right people, fast.<br />Pay when it works.</h1>
          <p>Define your hiring journey once. Hirewith publishes your role to Google Jobs and free portals, scores applicants, sends assignments, and messages candidates on email and WhatsApp, with consent.</p>
          <div className="cta"><a className="btn glow" href="#signup">{code ? 'Create your account' : 'Get started'} →</a><a className="btn soft" href="/pricing">See pricing</a></div>
        </div>
      </section>
      <HowItWorks />
      {box && (
        <div className="modal" role="dialog" aria-modal="true" aria-label={box === 'signin' ? 'Sign in' : box === 'signup' ? 'Sign up' : 'Request access'}>
          <div className="modal-back" onClick={close} />
          <div className={'modal-box' + (box === 'request' ? ' wide' : '')} id="auth">
            <button type="button" className="modal-x" aria-label="Close" onClick={close}>×</button>
        {box === 'signin' && (
          <div className="card" key="signin">
            <h2>Sign in</h2>
            <p className="hint">Access your hiring workspace</p>
            {field(login, setLogin, 'email', 'le', 'Work email', signIn, { autoComplete: 'username', placeholder: 'name@company.com', autoFocus: true })}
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
            {field(join, setJoin, 'name', 'rn', 'Company name', create, { autoFocus: true })}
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
        </div>
      )}
      <Legal />
    </>
  );
}
