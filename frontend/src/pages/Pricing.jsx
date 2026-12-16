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

// The prices box on the front page: everything on one screen
const Svg = ({ children }) => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const INCLUDED = [
  ['Hiring-manager form & custom journey', <><path d="M7 3h8l4 4v14H7z" /><path d="M15 3v4h4M10 12h6M10 16h6" /></>],
  ['Apply page on Google Jobs', <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.2-4.2" /></>],
  ['Assignments & auto-checks', <><rect x="6" y="4" width="12" height="17" rx="2" /><path d="M9 4h6v3H9zM9.5 13l2 2 3.5-4" /></>],
  ['One-click WhatsApp or email intro', <><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z" /><path d="M9 9.5c.5 2.5 2.5 4.5 5 5" /></>],
];
const TAGLINE = { free: 'For testing your first role', perhire: 'No monthly fee. Pay only when a hire joins.', growth: 'For steady monthly hiring pipelines', agency: 'For staffing firms & client hiring' };
const Tick = () => <Svg><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;

export function PricingBox({ onPick, onClose }) {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('GET', '/public/plans').then(setPlans).catch(() => setError('Prices could not load. Please refresh the page.')); }, []);
  const go = (id) => (e) => { e.preventDefault(); onPick(id); };
  return (
    <div className="pbx">
      <div className="pbx-top">
        <span className="pbx-tag"><Tick /> Pay-on-success model</span>
        <button type="button" className="pbx-close" onClick={onClose}><Svg><path d="m6 6 12 12M18 6 6 18" /></Svg> Close <kbd>esc</kbd></button>
      </div>
      <h1>Hire faster. Pay when it works.</h1>
      <p className="pbx-sub">Start free. A recruiter agency typically charges about 8.33% of annual CTC per hire (around Rs 45,000 on a Rs 5.4 LPA role). Hirewith costs a fraction of that.</p>
      <div className="pbx-incl"><b>Included in all plans:</b>{INCLUDED.map(([label, icon]) => <span key={label} className="pbx-pill"><Svg>{icon}</Svg>{label}</span>)}</div>
      <div className="pbx-groups"><span className="a">Pay-as-you-go (no monthly fee)</span><span className="b">Subscription plans (recurring)</span></div>
      <p className="err" role="alert">{error}</p>
      <div className="pbx-grid">
        {(plans || []).map((p) => {
          const [amount, per] = planPrice(p);
          const pop = p.id === 'perhire';
          return (
            <div key={p.id} className={'pbx-card' + (pop ? ' pop' : '')}>
              {pop && <span className="pbx-ribbon">★ MOST POPULAR • SUCCESS-BASED</span>}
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
