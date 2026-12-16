// The public front page: what Hirewith does. Three buttons at the top (Sign in, Sign up, Request access) each open their form in a box.
// The address says which: /#auth, /#signup, /#request. Invite links (/signup?code=) open sign up. No hash and no invite: no box.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { PricingBox } from './Pricing.jsx';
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

// a drawn "screen recording" from the company's side (made-up people): a pointer opens an applicant, moves them through the stages,
// books the interview with a Meet link and sends it. Every click is a real control of the review screen.
const OTHERS = [
  ['RM', 'Rohit Mehta', 'Python Developer · Pune', 84, 'Applied', 'hi'],
  ['SP', 'Sneha Patil', 'Data Analyst · Remote', 77, 'Assignment', 'mid'],
  ['VR', 'Vikram Reddy', 'Python Developer · Hyderabad', 63, 'Applied', 'mid'],
  ['MS', 'Meera Shah', 'QA Engineer · Mumbai', 41, 'Applied', 'low'],
];
const JOURNEY = ['Applied', 'Shortlisted', 'Assignment', 'Interview', 'Offer', 'Hired'];
const CHIPS = ['must-have 4/4', 'location match', 'knowledge 85%'];
const TOASTS = {
  new: ['New applicant', 'Asha Kumar · scored 92'],
  short: ['Shortlisted message sent', 'By email and WhatsApp'],
  interview: ['Interview message sent', 'By email and WhatsApp'],
  invite: ['Interview link sent', 'Google Meet, by email and WhatsApp'],
  offer: ['Offer message sent', 'By email'],
  hired: ['Candidate hired', 'Moved to the Hired stage'],
};
const REST = { show: false, x: 520, y: 380, down: false };
const START = { row: false, open: false, stage: 'Applied', pick: 'Applied', menu: false, iv: 0, toast: null, fade: false, cursor: REST };
const FINAL = { ...START, row: true, open: true, stage: 'Hired', pick: 'Hired', iv: 4 };
// choose a stage in the menu, then press Move
const chooseStage = (t, name, after) => [
  [t, 'move', '.pv-sel'], [t + 500, 'click', { menu: true }],
  [t + 900, 'move', `.pv-opt[data-o="${name}"]`], [t + 1300, 'click', { pick: name, menu: false }],
  [t + 1600, 'move', '.pv-move'], [t + 2000, 'click', after],
];
// [when in ms, what, detail]: set a state, move the pointer to something, or click
const TIMELINE = [
  [0, 'set', START], [600, 'set', { row: true, toast: 'new' }], [2300, 'set', { toast: null }],
  [2500, 'move', '.pv-new'], [3200, 'click', { open: true }],
  ...chooseStage(4000, 'Shortlisted', { stage: 'Shortlisted', toast: 'short' }), [7900, 'set', { toast: null }],
  ...chooseStage(8100, 'Interview', { stage: 'Interview', toast: 'interview' }), [11500, 'set', { toast: null }],
  [11700, 'move', '.pv-sched'], [12200, 'click', { iv: 1 }],
  [13000, 'move', '.pv-save'], [13500, 'click', { iv: 2 }],
  [14200, 'move', '.pv-send'], [14700, 'click', { iv: 3 }],
  [15400, 'move', '.pv-sendnow'], [15900, 'click', { iv: 4, toast: 'invite' }], [17600, 'set', { toast: null }],
  ...chooseStage(17800, 'Offer', { stage: 'Offer', toast: 'offer' }), [21300, 'set', { toast: null }],
  ...chooseStage(21500, 'Hired', { stage: 'Hired', toast: 'hired' }),
  [25200, 'set', { toast: null }], [25300, 'hide'], [27000, 'set', { fade: true }], [28000, 'end'],
];

// where the middle of an element is, measured inside the frame (not affected by the frame's tilt)
const place = (el, frame) => {
  let x = 0;
  let y = 0;
  for (let n = el; n && n !== frame; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { x: x + el.offsetWidth / 2, y: y + el.offsetHeight / 2 };
};
const Check = () => <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

function ProductPreview({ frozen }) {
  const calm = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const box = useRef(null);
  const frame = useRef(null);
  const [seen, setSeen] = useState(true);
  const [now, setNow] = useState(calm ? FINAL : START);
  const [score, setScore] = useState(calm ? 92 : 0);
  useEffect(() => {
    const el = box.current;
    if (!el || !('IntersectionObserver' in window)) return undefined;
    const watch = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.1 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (calm || frozen || !seen) return undefined;
    const timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    const play = () => {
      TIMELINE.forEach(([at, kind, arg]) => later(() => {
        if (kind === 'set') setNow((cur) => ({ ...cur, ...arg }));
        else if (kind === 'hide') setNow((cur) => ({ ...cur, cursor: { ...cur.cursor, show: false } }));
        else if (kind === 'move') {
          const el = frame.current?.querySelector(arg);
          if (el) { const { x, y } = place(el, frame.current); setNow((cur) => ({ ...cur, cursor: { show: true, x, y, down: false } })); }
        } else if (kind === 'click') {
          setNow((cur) => ({ ...cur, cursor: { ...cur.cursor, down: true } }));
          later(() => setNow((cur) => ({ ...cur, ...arg, cursor: { ...cur.cursor, down: false } })), 170);
        } else if (kind === 'end') play();
      }, at));
    };
    play();
    return () => timers.forEach(clearTimeout);
  }, [calm, frozen, seen]);
  // the score counts up when the applicant arrives
  useEffect(() => {
    if (calm) return undefined;
    if (!now.row) { setScore(0); return undefined; }
    const tick = setInterval(() => setScore((n) => (n >= 92 ? 92 : n + 4)), 40);
    return () => clearInterval(tick);
  }, [now.row, calm]);

  const { stage, pick, menu, iv, toast, cursor: c } = now;
  const rowIn = now.row && !now.fade;
  const panelOn = now.open && rowIn;
  const at = JOURNEY.indexOf(stage);
  const hired = stage === 'Hired';
  const note = toast && TOASTS[toast];
  return (
    <div className="pv" ref={box} role="img" aria-label="A sample of the Hirewith screen where a company reviews an applicant, moves them through the stages and sends the interview link. The names are made up.">
      <div className="pv-frame" ref={frame} aria-hidden="true">
        <div className="pv-bar"><span className="pv-dots"><i /><i /><i /></span><span className="pv-url">hirewith.whhoohh.com / Python Developer</span><span className="pv-tag">Sample data</span></div>
        <div className="pv-body">
          <div className="pv-list">
            <div className="pv-lh"><b>Applicants</b><span>{rowIn ? 25 : 24}</span></div>
            <div className={'pv-row pv-new' + (panelOn ? ' on' : '') + (rowIn ? ' in' : '')}>
              <span className="pv-av">AK</span>
              <span className="pv-who"><b>Asha Kumar {!now.open && <em className="pv-fresh">New</em>}</b><small>Python Developer · Hyderabad</small></span>
              <span className={'pv-stage s-' + stage.toLowerCase()}>{stage}</span>
              <span className="pv-score hi">{score}</span>
            </div>
            {OTHERS.map(([ini, name, sub, sc, st, tone]) => (
              <div key={name} className="pv-row">
                <span className="pv-av">{ini}</span>
                <span className="pv-who"><b>{name}</b><small>{sub}</small></span>
                <span className={'pv-stage s-' + st.toLowerCase()}>{st}</span>
                <span className={'pv-score ' + tone}>{sc}</span>
              </div>
            ))}
          </div>
          <div className={'pv-panel' + (panelOn ? ' show' : '')}>
            <div className="pv-head"><div><h4>Asha Kumar</h4><small>Python Developer · Hyderabad · 3 yrs</small></div><span className="pv-big">{score}</span></div>
            <div className="pv-chips">{CHIPS.map((x, i) => <span key={x} className={panelOn ? 'pop' : 'wait'} style={{ animationDelay: `${i * 200}ms` }}>{x}</span>)}</div>
            <div className="pv-steps">{JOURNEY.map((j, i) => <span key={j} className={i < at || (hired && i === at) ? 'done' : i === at ? 'now' : ''}><i />{j}</span>)}</div>
            <div className="pv-act">
              <div className="pv-selwrap">
                <div className="pv-sel"><small>Stage</small><b className={'s-' + pick.toLowerCase()}>{pick}</b><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></div>
                {menu && <div className="pv-menu">{JOURNEY.map((j) => <div key={j} className={'pv-opt s-' + j.toLowerCase() + (j === pick ? ' cur' : '')} data-o={j}>{j}</div>)}</div>}
              </div>
              <div className={'pv-move' + (pick !== stage ? ' ready' : '')}>Move</div>
              <span className="pv-hint">{pick !== stage ? 'Moving sends that stage\u2019s message.' : ''}</span>
            </div>
            <div className="pv-ivarea">
              {iv === 0 && <div className="pv-sched">+ Schedule interview</div>}
              {iv === 1 && (
                <div className="pv-form">
                  <div className="pv-f2"><span>Date and time<b>Tomorrow · 10:30 am</b></span><span>Mode<b>Online</b></span></div>
                  <div className="pv-ck"><i className="on"><Check /></i>Add to Google Calendar with a Meet link</div>
                  <div className="pv-save">Save interview</div>
                </div>
              )}
              {iv === 2 && <div className="pv-ivline"><span><b>Interview · tomorrow, 10:30 am</b><small>Google Meet link created</small></span><div className="pv-send">Send</div></div>}
              {iv === 3 && (
                <div className="pv-sendbox">
                  <b>Send the time and link by</b>
                  <div className="pv-checks"><div className="pv-ck"><i className="on"><Check /></i>WhatsApp</div><div className="pv-ck"><i className="on"><Check /></i>Email</div></div>
                  <div className="pv-sendnow">Send now</div>
                </div>
              )}
              {iv === 4 && <div className="pv-ivline done"><span><b>Interview · tomorrow, 10:30 am</b><small>Sent by email and WhatsApp · reminders a day and an hour before</small></span><span className="pv-sent"><Check /> Sent</span></div>}
            </div>
          </div>
        </div>
        <div className={'pv-toast' + (note ? ' show' : '')}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg><span><b>{note ? note[0] : ''}</b><small>{note ? note[1] : ''}</small></span></div>
        <div className={'pv-cursor' + (c.show ? ' on' : '') + (c.down ? ' down' : '')} style={{ transform: `translate(${c.x}px, ${c.y}px)` }}>
          <svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 3l14 8-6 2 4 7-3 1.5-4-7-5 4z" fill="#0B1220" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        </div>
      </div>
    </div>
  );
}

// a colour and a small icon for each of the twelve cards
const ACCENTS = [['#2563EB', '#EFF6FF'], ['#7C3AED', '#F3EEFF'], ['#0D9488', '#E3F8F5'], ['#D97706', '#FFF4DB'], ['#E11D48', '#FFEBF0'], ['#4F46E5', '#EEF0FF'],
  ['#16A34A', '#E8F8EE'], ['#0284C7', '#E6F4FC'], ['#DB2777', '#FDEAF4'], ['#EA580C', '#FFEFE4'], ['#0891B2', '#E3F6FA'], ['#475569', '#EEF1F5']];
const ICONS = [
  <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
  <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17.5" cy="9" r="2.5" /><path d="M17 14.2c2.4.3 4 2.2 4 4.8" /></>,
  <><rect x="3" y="4" width="6" height="6" rx="1.5" /><rect x="15" y="14" width="6" height="6" rx="1.5" /><path d="M9 7h3a3 3 0 0 1 3 3v4" /></>,
  <><path d="M4 7a2 2 0 0 1 2-2h11v4" /><path d="M4 7v10a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H6a2 2 0 0 1-2-2z" /><circle cx="16.5" cy="14" r="1.2" /></>,
  <><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a8 8 0 0 1 0 11" /></>,
  <path d="M5 20V10M12 20V4M19 20v-7" />,
  <><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /><path d="m9 12 2 2 4-4" /></>,
  <><path d="M21 3 3 10.5l7 2.5 2.5 7z" /><path d="m10 13 11-10" /></>,
  <><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10.5 5-3v9l-5-3z" /></>,
  <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5S15.5 16.4 15.5 20M19 8v6M16 11h6" /></>,
  <><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="11" r="2.2" /><path d="M5.5 17c.5-2 2-3 3.5-3s3 1 3.5 3M14.5 9.5h4M14.5 13h4" /></>,
  <><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
];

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
        {[0, 1, 2].map((copy) => STEPS.map(([n, title, text], i) => (
          <div key={copy + n} className="how-card" style={{ '--ac': ACCENTS[i][0], '--acbg': ACCENTS[i][1] }} aria-hidden={copy ? 'true' : undefined}>
            <span className="how-ic"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[i]}</svg></span>
            <span className="how-n">{n}</span><h3>{title}</h3><p>{text}</p>
          </div>
        )))}
      </div>
    </section>
  );
}

function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="foot">
      <div className="foot-in">
        <div className="foot-brand">
          <a className="foot-logo" href="/"><img src="/logo.svg" alt="" />Hirewith<small>by Whhoohh</small></a>
          <p>The hiring workspace that scores your applicants, messages them with their consent, and books the interviews. Free to start.</p>
        </div>
        <nav aria-label="Company"><h4>Company</h4><a href="https://www.whhoohh.com">Whhoohh Path LLP</a><a href="https://www.whhoohh.com/contact">Contact</a><a href="https://social.whhoohh.com">Whhoohh Social</a></nav>
        <nav aria-label="Legal"><h4>Legal</h4><a href="https://www.whhoohh.com/legal/privacy">Privacy</a><a href="https://www.whhoohh.com/legal/terms">Terms</a><a href="https://www.whhoohh.com/legal/refunds">Refunds</a></nav>
      </div>
      <div className="foot-bar"><span>© {year} Whhoohh Path LLP. Hirewith is a product of Whhoohh Path LLP.</span><span>Candidate data is processed only for the hiring you start, with consent.</span></div>
    </footer>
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
          <span className="tag">Hiring software for growing teams</span>
          <h1>Hire the right people, fast.<br /><span className="hl">Pay when it works.</span></h1>
          <p>Publish your role to Google Jobs and free portals. Hirewith scores applicants, sends assignments and messages candidates by email and WhatsApp, with their consent.</p>
          <div className="cta">
            <a className="btn soft" href="#pricing">See pricing</a>
            <a className="btn more" href="#more" onClick={(e) => { e.preventDefault(); document.querySelector('.how')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>See everything it does <span aria-hidden="true">↓</span></a>
          </div>
          <ul className="promise">{['Free to start', 'Pay only when a hire joins', 'Candidates apply with their consent', 'Use your own WhatsApp and email'].map((t) => <li key={t}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{t}</li>)}</ul>
        </div>
        <ProductPreview frozen={!!box} />
      </section>
      <section className="closer" aria-label="Get started">
        <h2>Ready to hire faster?</h2>
        <p>Start free. Pay only when a hire joins.</p>
        <div className="closer-btns"><a className="btn closer-main" href="#signup">Get started →</a></div>
      </section>
      <HowItWorks frozen={!!box} />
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
      <SiteFooter />
    </>
  );
}
