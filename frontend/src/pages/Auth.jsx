// The public front page: what Hirewith does. Three buttons at the top (Sign in, Sign up, Request access) each open their form in a box.
// The address says which: /#auth, /#signup, /#request. Invite links (/signup?code=) open sign up. No hash and no invite: no box.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Legal, PricingBox } from './Pricing.jsx';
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
  if (hash === '#pricing') return 'pricing';
  return !hash && (code || window.location.pathname === '/signup') ? 'signup' : '';
};

const STEPS = [
  ['01', 'Tell us the role', 'A short hiring-manager form: skills, experience, location, pay, assignment.'],
  ['02', 'Find candidates', 'Apply page on Google Jobs, free portals, and a sourcing copilot you approve.'],
  ['03', 'Run your journey', 'One click sends each applicant a personal intro on your WhatsApp or email, asking for exactly what that role needs.'],
  ['04', 'Pay per hire', 'Free to start. Rs 4,999 only when a hire joins, or a flat monthly plan.'],
  ['05', 'Post everywhere, once', 'Your apply page is listed on Google Jobs, and ready-made posts for LinkedIn, Telegram and free job portals are one click away.'],
  ['06', 'Ranked, with reasons', 'Every applicant gets a score and the reasons behind it, so you see who fits and why, not just a number.'],
  ['07', 'Screening that checks itself', 'Must-have requirements, knowledge questions and assignments are checked for you, with a pass mark you set.'],
  ['08', 'Messages that go out for you', 'Move a candidate to Shortlisted, Interview or Offer and the right message goes by email and WhatsApp, only with their consent.'],
  ['09', 'Interviews without the chasing', 'Pick a time, get a Google Meet link, send it in one click, and reminders go out a day and an hour before.'],
  ['10', 'Source people, then approve', 'Search job feeds and GitHub, or import profiles. Nobody is contacted until you approve.'],
  ['11', 'A page for every candidate', 'Candidates see their status, upload a resume, answer questions and ask about the role on their own page.'],
  ['12', 'Your data stays yours', 'Repeat applicants are flagged, and everything can be downloaded or sent to Google Sheets whenever you want.'],
];

// a drawn sample of the review screen (made-up people), so visitors see what they get
const SAMPLE = [
  ['AK', 'Asha Kumar', 'Python Developer · Hyderabad', 92, 'Shortlisted', 'hi'],
  ['RM', 'Rohit Mehta', 'Python Developer · Pune', 84, 'Applied', 'hi'],
  ['SP', 'Sneha Patil', 'Data Analyst · Remote', 77, 'Assignment', 'mid'],
  ['VR', 'Vikram Reddy', 'Python Developer · Hyderabad', 63, 'Applied', 'mid'],
  ['MS', 'Meera Shah', 'QA Engineer · Mumbai', 41, 'Applied', 'low'],
];
const JOURNEY = ['Applied', 'Shortlisted', 'Assignment', 'Interview', 'Offer'];

function ProductPreview() {
  return (
    <div className="pv" role="img" aria-label="A sample of the Hirewith screen where applicants are reviewed. The names are made up.">
      <div className="pv-frame" aria-hidden="true">
        <div className="pv-bar"><span className="pv-dots"><i /><i /><i /></span><span className="pv-url">hirewith.whhoohh.com / Python Developer</span><span className="pv-tag">Sample data</span></div>
        <div className="pv-body">
          <div className="pv-list">
            <div className="pv-lh"><b>Applicants</b><span>24</span></div>
            {SAMPLE.map(([ini, name, sub, score, stage, tone], i) => (
              <div key={name} className={'pv-row' + (i === 0 ? ' on' : '')}>
                <span className="pv-av">{ini}</span>
                <span className="pv-who"><b>{name}</b><small>{sub}</small></span>
                <span className="pv-stage">{stage}</span>
                <span className={'pv-score ' + tone}>{score}</span>
              </div>
            ))}
          </div>
          <div className="pv-panel">
            <div className="pv-head"><div><h4>Asha Kumar</h4><small>Python Developer · Hyderabad · 3 yrs</small></div><span className="pv-big">92</span></div>
            <div className="pv-pills"><span className="on">Shortlisted</span><span className="ok">Verified fit</span><span>Applied via Google Jobs</span></div>
            <div className="pv-sec">Why this score</div>
            <div className="pv-chips"><span>must-have 4/4</span><span>nice-to-have 2/3</span><span>location match</span><span>knowledge 85%</span></div>
            <div className="pv-steps">{JOURNEY.map((j, i) => <span key={j} className={i < 2 ? 'done' : i === 2 ? 'now' : ''}><i />{j}</span>)}</div>
            <div className="pv-iv"><b>Interview · tomorrow, 10:30 am</b><small>Google Meet link sent by email and WhatsApp. Reminders go a day and an hour before.</small></div>
          </div>
        </div>
      </div>
    </div>
  );
}

// the steps as a loop with no start and no end: it drifts by itself, pauses when you touch it, and can be dragged or swiped
function HowItWorks({ frozen }) {
  const track = useRef(null);
  const hold = useRef(false);
  hold.current = frozen; // a sign in, sign up or request box is open: the loop stands still until it closes
  useEffect(() => {
    const t = track.current;
    if (!t) return undefined;
    const st = { x: 0, loop: 0, paused: false, drag: null, resume: 0 };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cards = () => t.querySelectorAll('.how-card');
    // the same cards three times; one set is `loop` pixels wide, and we stay in the middle set
    const norm = (v) => (st.loop ? st.loop + ((((v - st.loop) % st.loop) + st.loop) % st.loop) : v);
    const measure = () => {
      const all = cards();
      st.loop = all[STEPS.length].offsetLeft - all[0].offsetLeft;
      st.x = norm(t.scrollLeft || st.loop);
      t.scrollLeft = st.x;
    };
    measure();
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.min(now - last, 100) / 1000;
      last = now;
      if (!calm && !hold.current && !st.paused && !st.drag && st.loop) {
        st.x = norm(st.x + 38 * dt);
        t.scrollLeft = st.x;
      }
      frame = requestAnimationFrame(tick);
    });
    const onScroll = () => {
      if (Math.abs(t.scrollLeft - st.x) > 2) { // moved by the person (swipe, wheel, keys), not by us
        st.x = norm(t.scrollLeft);
        if (Math.abs(st.x - t.scrollLeft) > 0.5) t.scrollLeft = st.x;
      }
    };
    const pause = () => { clearTimeout(st.resume); st.paused = true; };
    const play = (wait = 0) => { clearTimeout(st.resume); st.resume = setTimeout(() => { st.paused = false; }, wait); };
    const down = (e) => { if (e.pointerType === 'mouse') st.drag = { x: e.clientX, left: st.x }; };
    const move = (e) => {
      if (!st.drag) return;
      const moved = e.clientX - st.drag.x;
      if (Math.abs(moved) > 4) t.classList.add('dragging');
      st.x = norm(st.drag.left - moved);
      t.scrollLeft = st.x;
    };
    const up = () => { st.drag = null; t.classList.remove('dragging'); };
    const handlers = [['scroll', onScroll], ['mouseenter', pause], ['mouseleave', () => { up(); play(); }], ['focusin', pause], ['focusout', () => play()],
      ['touchstart', pause], ['touchend', () => play(2500)], ['touchcancel', () => play(2500)], ['pointerdown', down], ['pointermove', move], ['pointerup', up]];
    handlers.forEach(([name, fn]) => t.addEventListener(name, fn, { passive: true }));
    const watch = new ResizeObserver(measure);
    watch.observe(t);
    return () => { cancelAnimationFrame(frame); clearTimeout(st.resume); watch.disconnect(); handlers.forEach(([name, fn]) => t.removeEventListener(name, fn)); };
  }, []);
  return (
    <section className="how" id="how" aria-label="What Hirewith does">
      <div className="how-track" ref={track} tabIndex={0}>
        {[0, 1, 2].map((copy) => STEPS.map(([n, title, text]) => (
          <div key={copy + n} className="how-card" aria-hidden={copy ? 'true' : undefined}><span className="how-num">{n}</span><h3>{title}</h3><p>{text}</p></div>
        )))}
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
  // a plan was chosen in the prices box: on to the request form with that plan chosen
  const pick = (id) => { window.history.replaceState(null, '', `/?plan=${id}`); window.location.hash = '#request'; };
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
          <div className="cta"><a className="btn glow" href="#signup">{code ? 'Create your account' : 'Get started'} →</a><a className="btn soft" href="#pricing">See pricing</a></div>
          <ul className="promise">{['Free to start', 'Pay only when a hire joins', 'Candidates apply with their consent', 'Use your own WhatsApp and email'].map((t) => <li key={t}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{t}</li>)}</ul>
        </div>
        <ProductPreview />
      </section>
      <HowItWorks frozen={!!box} />
      <section className="closer" aria-label="Get started">
        <h2>Ready to hire faster?</h2>
        <p>Start free. Pay only when a hire joins.</p>
        <div className="closer-btns"><a className="btn closer-main" href="#signup">Get started →</a><a className="btn closer-alt" href="#request">Request access</a><a className="btn closer-alt" href="#pricing">See pricing</a></div>
      </section>
      {box && (
        <div className="modal" role="dialog" aria-modal="true" aria-label={{ signin: 'Sign in', signup: 'Sign up', request: 'Request access', pricing: 'Pricing' }[box]}>
          <div className="modal-back" onClick={close} />
          <div className={'modal-box' + (box === 'request' ? ' wide' : box === 'pricing' ? ' xl' : '')} id="auth">
            {box !== 'pricing' && <button type="button" className="modal-x" aria-label="Close" onClick={close}>×</button>}
        {box === 'pricing' && <PricingBox onPick={pick} onClose={close} />}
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
      <Legal pricing="#pricing" />
    </>
  );
}
