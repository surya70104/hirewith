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

// The plans and prices. On the front page they open in a box (onPick then takes the plan to the request-access form); /pricing is the same on a page of its own.
const SHARED = ['Hiring-manager form and custom journey', 'Apply page on Google Jobs', 'Assignments and auto-checks', 'One-click intro from your own WhatsApp or email'];
const own = (p) => [
  `${p.roles} open role${p.roles > 1 ? 's' : ''}`,
  `${p.candidates.toLocaleString('en-IN')} candidates`,
  p.copilot ? 'Sourcing copilot and portal outreach queue' : 'Inbound applicants only',
  p.whatsapp ? 'WhatsApp and email messages' : 'Email messages',
];

export function PricingBody({ onPick, compact }) {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('GET', '/public/plans').then(setPlans).catch(() => setError('Prices could not load. Please refresh the page.')); }, []);
  const pick = (id) => (onPick ? (e) => { e.preventDefault(); onPick(id); } : undefined);
  return (
    <>
        <h1>Hire faster. Pay when it works.</h1>
        <p className="hint">{compact
          ? 'Start free. A recruiter agency typically charges about 8.33% of annual CTC per hire (around Rs 45,000 on a Rs 5.4 LPA role). Hirewith costs a fraction of that.'
          : 'Start free. A recruiter agency in Hyderabad typically charges around 8.33% of annual CTC per hire (about Rs 45,000 on a Rs 5.4 LPA role). Hirewith costs a fraction of that.'}</p>
        {compact && <div className="incl"><b>Every plan includes</b>{SHARED.map((f) => <span key={f} className="chip">{'\u2713'} {f}</span>)}</div>}
        <p className="err" role="alert">{error}</p>
        <div className="plans">
          {(plans || []).map((p) => {
            const [amount, per] = planPrice(p);
            return (
              <div key={p.id} className={'card plan' + (p.id === 'perhire' ? ' on' : '')}>
                <b>{p.name}</b>
                <div className="price">{amount} <small>{per}</small></div>
                <p className="hint">{p.blurb}</p>
                <ul>{(compact ? own(p) : features(p)).map((f) => <li key={f}>{f}</li>)}</ul>
                <a className="btn p" href={`/?plan=${p.id}#request`} onClick={pick(p.id)}>{p.price || p.perHire ? 'Request access' : 'Start free'}</a>
              </div>
            );
          })}
        </div>
        {compact ? (
          <div className="card note"><b>What counts as a hire?</b> A candidate you move to the Joined stage. Billed monthly by invoice (UPI or bank transfer). No setup fee, cancel any time. <b>Partners of Whhoohh Path:</b> <a href="/?plan=agency#request" onClick={pick('agency')}>request partner terms</a>.</div>
        ) : (
          <>
            <div className="card"><b>What counts as a hire?</b> A candidate you move to the Joined stage. Billed monthly by invoice (UPI or bank transfer). No setup fee, cancel any time.</div>
            <div className="card"><b>Partners of Whhoohh Path:</b> ask us for partner terms. <a href="/?plan=agency#request" onClick={pick('agency')}>Request partner terms</a>.</div>
          </>
        )}
    </>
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
