import { useEffect, useState } from 'react';
import { api } from '../api.js';

export const rupees = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-IN');
export const planPrice = (p) => (p.perHire ? [rupees(p.perHire), 'per hire'] : p.price ? [rupees(p.price), '/ month'] : ['Free', '']);
const features = (p) => [
  `${p.roles} open role${p.roles > 1 ? 's' : ''}`,
  `${p.candidates.toLocaleString('en-IN')} candidates`,
  'Hiring-manager form and custom journey',
  'Apply page on Google Jobs',
  'Assignments and auto-checks',
  'One-click intro to every applicant from your own WhatsApp or email, with the details to ask set up for each role',
  p.copilot ? 'Sourcing copilot and portal outreach queue' : 'Inbound applicants only',
  p.whatsapp ? 'WhatsApp and email messages' : 'Email messages',
];

// The plans and prices on a page of their own (/pricing). onPick, when given, takes the chosen plan to the request-access form.
export function PricingBody({ onPick }) {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('GET', '/public/plans').then(setPlans).catch(() => setError('Prices could not load. Please refresh the page.')); }, []);
  const pick = (id) => (onPick ? (e) => { e.preventDefault(); onPick(id); } : undefined);
  return (
    <>
        <h1>Hire faster. Pay when it works.</h1>
        <p className="hint">Start free. A recruiter agency in Hyderabad typically charges around 8.33% of annual CTC per hire (about Rs 45,000 on a Rs 5.4 LPA role). Hirewith costs a fraction of that.</p>
        <p className="err" role="alert">{error}</p>
        <div className="plans">
          {(plans || []).map((p) => {
            const [amount, per] = planPrice(p);
            return (
              <div key={p.id} className={'card plan' + (p.id === 'perhire' ? ' on' : '')}>
                <b>{p.name}</b>
                <div className="price">{amount} <small>{per}</small></div>
                <p className="hint">{p.blurb}</p>
                <ul>{features(p).map((f) => <li key={f}>{f}</li>)}</ul>
                <a className="btn p" href={`/?plan=${p.id}#request`} onClick={pick(p.id)}>{p.price || p.perHire ? 'Request access' : 'Start free'}</a>
              </div>
            );
          })}
        </div>
        <div className="card"><b>What counts as a hire?</b> A candidate you move to the Joined stage. Billed monthly by invoice (UPI or bank transfer). No setup fee, cancel any time.</div>
        <div className="card"><b>Partners of Whhoohh Path:</b> ask us for partner terms. <a href="/?plan=agency#request" onClick={pick('agency')}>Request partner terms</a>.</div>
    </>
  );
}

// The prices box on the front page: four tabs, each on one screen
const Svg = ({ children }) => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const INCLUDED = [
  ['Hiring-manager form & custom journey', <><path d="M7 3h8l4 4v14H7z" /><path d="M15 3v4h4M10 12h6M10 16h6" /></>],
  ['Apply page on Google Jobs', <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.2-4.2" /></>],
  ['Assignments & auto-checks', <><rect x="6" y="4" width="12" height="17" rx="2" /><path d="M9 4h6v3H9zM9.5 13l2 2 3.5-4" /></>],
  ['One-click WhatsApp or email intro', <><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z" /><path d="M9 9.5c.5 2.5 2.5 4.5 5 5" /></>],
];
const TAGLINE = { free: 'For testing your first role', perhire: 'No monthly fee. Pay only when a hire joins.', growth: 'For steady monthly hiring pipelines', agency: 'For staffing firms & client hiring' };
const Tick = () => <Svg><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;
const AGENCY_PER_HIRE = 45000; // about 8.33% of a Rs 5.4 LPA salary, the figure used in the sentence at the top

function PlansTab({ plans, rec, go }) {
  return (
    <>
      <div className="pbx-incl"><b>Included in all plans:</b>{INCLUDED.map(([label, icon]) => <span key={label} className="pbx-pill"><Svg>{icon}</Svg>{label}</span>)}</div>
      <div className="pbx-groups"><span className="a">Pay-as-you-go (no monthly fee)</span><span className="b">Subscription plans (recurring)</span></div>
      <div className="pbx-grid">
        {plans.map((p) => {
          const [amount, per] = planPrice(p);
          const pop = p.id === 'perhire';
          return (
            <div key={p.id} className={'pbx-card' + (pop ? ' pop' : '') + (rec === p.id ? ' rec' : '')}>
              {pop && <span className="pbx-ribbon">★ MOST POPULAR • SUCCESS-BASED</span>}
              {rec === p.id && <span className="pbx-rec"><Tick /> For you</span>}
              {pop ? <div className="pbx-name">{p.name}</div> : <span className="pbx-badge">{p.name.toUpperCase()}</span>}
              <div className="pbx-price">{amount} {per && <small>/ {per.replace('/ ', '')}</small>}</div>
              <p className={'pbx-line' + (pop ? ' pop' : '')}>{TAGLINE[p.id] || p.blurb}</p>
              <div className="pbx-chips"><span>{p.roles} open role{p.roles > 1 ? 's' : ''}</span><span>{p.candidates.toLocaleString('en-IN')} candidates</span></div>
              <ul className="pbx-list">
                <li><Tick />{p.copilot ? 'Sourcing copilot and portal outreach queue' : 'Inbound applicants only'}</li>
                <li><Tick />{p.whatsapp ? 'WhatsApp and email messages' : 'Email messages'}</li>
              </ul>
              <a className={'pbx-btn' + (pop ? ' solid' : p.price || p.perHire ? ' tint' : '')} href={`/?plan=${p.id}#request`} onClick={go(p.id)}>
                {p.price || p.perHire ? 'Request access' : 'Start free'}{pop && ' →'}
              </a>
            </div>
          );
        })}
      </div>
      <div className="pbx-foot">
        <span><b>What counts as a hire?</b> A candidate moved to the Joined stage. Billed monthly by invoice (UPI or bank transfer). No setup fee, cancel anytime.</span>
        <a href="/?plan=agency#request" onClick={go('agency')}>Partners of Whhoohh Path — Request partner terms →</a>
      </div>
    </>
  );
}

// "Which plan is for me?": four answers, and the best plan from the real plan data
const QUESTIONS = [
  ['roles', 'How many roles do you hire for at the same time?', [[1, '1 role'], [5, '2 to 5'], [10, '6 to 10'], [25, '11 to 25']]],
  ['hires', 'How many people do you hire in a month?', [[1, '0 to 1'], [3, '2 to 3'], [7, '4 to 10'], [15, 'More than 10']]],
  ['pay', 'How would you like to pay?', [['hire', 'Only when I hire'], ['flat', 'A flat monthly fee'], ['cheap', 'Whatever is cheapest']]],
];

export function recommend(plans, a) {
  const kind = (p) => (p.perHire ? 'hire' : p.price ? 'flat' : 'free');
  const cost = (p) => (p.perHire ? p.perHire * a.hires : p.price || 0);
  const fits = plans.filter((p) => p.roles >= a.roles && (!a.whatsapp || p.whatsapp) && (!a.sourcing || p.copilot));
  const pool = fits.length ? fits : plans.slice(-1);
  const cheapest = (list) => list.reduce((best, p) => (cost(p) < cost(best) || (cost(p) === cost(best) && p.roles < best.roles) ? p : best));
  const wanted = a.pay === 'hire' ? pool.filter((p) => kind(p) !== 'flat') : a.pay === 'flat' ? pool.filter((p) => kind(p) === 'flat') : pool;
  const plan = cheapest(wanted.length ? wanted : pool);
  const cheap = cheapest(pool);
  return { plan, cost: cost(plan), agency: AGENCY_PER_HIRE * a.hires, cheaper: cheap.id !== plan.id && cost(cheap) < cost(plan) ? { plan: cheap, cost: cost(cheap) } : null };
}

function QuizTab({ plans, answers, setAnswers, go }) {
  const set = (key, value) => setAnswers({ ...answers, [key]: value });
  const flip = (key) => setAnswers({ ...answers, [key]: !answers[key] });
  const r = recommend(plans, answers);
  const [amount, per] = planPrice(r.plan);
  return (
    <div className="pbx-quiz">
      <div className="pbx-qs">
        {QUESTIONS.map(([key, text, options]) => (
          <div key={key} className="pbx-q">
            <b>{text}</b>
            <div className="pbx-opts">{options.map(([value, label]) => <button type="button" key={value} className={'pbx-opt' + (answers[key] === value ? ' on' : '')} aria-pressed={answers[key] === value} onClick={() => set(key, value)}>{label}</button>)}</div>
          </div>
        ))}
        <div className="pbx-q">
          <b>What do you need?</b>
          <div className="pbx-opts">
            <button type="button" className={'pbx-opt' + (answers.whatsapp ? ' on' : '')} aria-pressed={!!answers.whatsapp} onClick={() => flip('whatsapp')}>Automatic WhatsApp messages</button>
            <button type="button" className={'pbx-opt' + (answers.sourcing ? ' on' : '')} aria-pressed={!!answers.sourcing} onClick={() => flip('sourcing')}>Help finding candidates</button>
          </div>
        </div>
      </div>
      <div className="pbx-answer">
        <span className="pbx-kicker">We suggest</span>
        <div className="pbx-aname">{r.plan.name}</div>
        <div className="pbx-aprice">{amount} {per && <small>{per}</small>}</div>
        <ul className="pbx-why">
          <li><Tick /><span>Up to {r.plan.roles} open role{r.plan.roles > 1 ? 's' : ''} and {r.plan.candidates.toLocaleString('en-IN')} candidates</span></li>
          {answers.whatsapp && <li><Tick /><span>Automatic WhatsApp messages included</span></li>}
          {answers.sourcing && <li><Tick /><span>Sourcing copilot included</span></li>}
          <li><Tick /><span>About <b>{rupees(r.cost)}</b> a month at {answers.hires} hire{answers.hires > 1 ? 's' : ''} a month. An agency would be about {rupees(r.agency)}.</span></li>
        </ul>
        {r.cheaper && <p className="pbx-tip">Tip: {r.cheaper.plan.name} would cost about {rupees(r.cheaper.cost)} a month for this.</p>}
        <a className="pbx-btn solid" href={`/?plan=${r.plan.id}#request`} onClick={go(r.plan.id)}>{r.plan.price || r.plan.perHire ? 'Request access' : 'Start free'} →</a>
      </div>
    </div>
  );
}

// every difference between the plans, and everything that is the same
function CompareTab({ plans }) {
  const yes = <span className="pbx-yes"><Tick /></span>;
  const no = <span className="pbx-no">–</span>;
  const rows = [
    ['Price', (p) => { const [a, per] = planPrice(p); return <b>{a} {per && <small>{per}</small>}</b>; }],
    ['Open roles at once', (p) => p.roles],
    ['Candidates', (p) => p.candidates.toLocaleString('en-IN')],
    ['Automatic WhatsApp messages', (p) => (p.whatsapp ? yes : no)],
    ['Sourcing copilot and portal outreach queue', (p) => (p.copilot ? yes : no)],
    ['Hiring-manager form and custom journey', () => yes],
    ['Apply page on Google Jobs', () => yes],
    ['Assignments and auto-checks', () => yes],
    ['One-click WhatsApp or email intro', () => yes],
    ['Email messages', () => yes],
    ['Interviews with Google Meet, and reminders', () => yes],
    ['A page for every candidate', () => yes],
    ['Repeat-applicant finder', () => yes],
    ['Download or export your data', () => yes],
  ];
  return (
    <table className="pbx-table">
      <thead><tr><th /> {plans.map((p) => <th key={p.id} className={p.id === 'perhire' ? 'pop' : ''}>{p.name}{p.id === 'perhire' && <em>Most popular</em>}</th>)}</tr></thead>
      <tbody>{rows.map(([label, cell]) => <tr key={label}><td>{label}</td>{plans.map((p) => <td key={p.id} className={p.id === 'perhire' ? 'pop' : ''}>{cell(p)}</td>)}</tr>)}</tbody>
    </table>
  );
}

const FAQ = [
  ['What counts as a hire?', 'A candidate you move to the Joined stage. Pay per hire is billed only for those.'],
  ['How do I pay?', 'Billed monthly by invoice, by UPI or bank transfer. There is no setup fee, and you can cancel any time.'],
  ['Can I try it for free?', 'Yes. The Free plan has 1 open role and 50 candidates, with the apply page on Google Jobs, assignments and email messages. It asks for no payment details.'],
  ['Can I change my plan later?', 'Yes. Write to us and we move you to another plan.'],
  ['Do candidates need an account?', 'No. They apply on a page and get their own link, where they see their status, upload a resume and ask questions.'],
  ['Can I use my own WhatsApp number?', 'Yes. The Send button opens your own WhatsApp with the message ready. Automatic sending through the WhatsApp Business connection is on the paid plans.'],
  ['Is candidate data safe?', 'Candidates agree to be contacted when they apply, and can delete their data from their page. You can download everything any time, and saved keys are stored encrypted.'],
  ['How do I get started?', 'Sign-up is by invitation. Request access and we send your invite, usually the same day.'],
];

function FaqTab() {
  return (
    <div className="pbx-faq">
      {FAQ.map(([q, a], i) => (
        <details key={q} name="faq" open={i === 0}><summary>{q}</summary><p>{a}</p></details>
      ))}
    </div>
  );
}

const TABS = [['plans', 'Plans'], ['quiz', 'Which plan is for me?'], ['compare', 'Compare features'], ['faq', 'Questions']];

export function PricingBox({ onPick, onClose }) {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('plans');
  const [answers, setAnswers] = useState({ roles: 1, hires: 1, pay: 'cheap', whatsapp: false, sourcing: false });
  const [asked, setAsked] = useState(false);
  useEffect(() => { api('GET', '/public/plans').then(setPlans).catch(() => setError('Prices could not load. Please refresh the page.')); }, []);
  const go = (id) => (e) => { e.preventDefault(); onPick(id); };
  const rec = asked && plans ? recommend(plans, answers).plan.id : null; // once the quiz was used, the plans tab marks the suggestion
  return (
    <div className="pbx">
      <div className="pbx-top">
        <span className="pbx-tag"><Tick /> Pay-on-success model</span>
        <div className="pbx-tabs" role="tablist">{TABS.map(([id, label]) => <button type="button" role="tab" aria-selected={tab === id} key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>)}</div>
        <button type="button" className="pbx-close" onClick={onClose}><Svg><path d="m6 6 12 12M18 6 6 18" /></Svg> Close <kbd>esc</kbd></button>
      </div>
      <h1>Hire faster. Pay when it works.</h1>
      <p className="pbx-sub">Start free. A recruiter agency typically charges about 8.33% of annual CTC per hire (around Rs 45,000 on a Rs 5.4 LPA role). Hirewith costs a fraction of that.</p>
      <p className="err" role="alert">{error}</p>
      {plans && (
        <div className="pbx-panel" role="tabpanel">
          {tab === 'plans' && <PlansTab plans={plans} rec={rec} go={go} />}
          {tab === 'quiz' && <QuizTab plans={plans} answers={answers} setAnswers={(next) => { setAsked(true); setAnswers(next); }} go={go} />}
          {tab === 'compare' && <CompareTab plans={plans} />}
          {tab === 'faq' && <FaqTab />}
        </div>
      )}
    </div>
  );
}

export default function Pricing() {
  return (
    <>
      <header className="top"><a className="brand" href="/"><img src="/logo.svg" alt="" />Hirewith<small>by Whhoohh</small></a><span className="sp" /><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a className="btn" href="/#auth">Sign in</a></header>
      <main className="wrap pricing">
        <PricingBody />
        <Legal />
      </main>
    </>
  );
}

export function Legal({ pricing = '/pricing' }) {
  return (
    <p className="legal hint">
      Hirewith is a product of <a href="https://www.whhoohh.com">Whhoohh Path LLP</a>. Candidate data is processed only for the hiring you start, with consent.<br />
      <a href={pricing}>Pricing</a> · <a href="/#request">Request access</a> · <a href="https://www.whhoohh.com/contact">Contact</a> · <a href="https://www.whhoohh.com/legal/privacy">Privacy</a> · <a href="https://www.whhoohh.com/legal/terms">Terms</a> · <a href="https://www.whhoohh.com/legal/refunds">Refunds</a> · <a href="https://social.whhoohh.com">Whhoohh Social</a>
    </p>
  );
}
