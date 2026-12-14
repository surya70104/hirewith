import { useState } from 'react';
import { api } from '../../api.js';
import Schedule from './Schedule.jsx';

const waLink = (phone, text) => {
  let d = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : '';
};
const when = (ts) => new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// Everything about one applicant, and what the recruiter can do with them.
export default function CandidatePanel({ c, journey, reload }) {
  const [note, setNote] = useState('');
  const [contact, setContact] = useState({ phone: c.phone || '', email: c.email || '' });
  const [greet, setGreet] = useState(c.firstName || '');
  const [reason, setReason] = useState(c.verdictNote || '');
  const [error, setError] = useState('');
  const base = '/candidates/' + c.id;

  const run = async (action) => {
    setError('');
    try { await action(); await reload(); } catch (e) { setError(e.message); }
  };
  // the link opens the recruiter's own app straight away; this only records that it happened
  const introSent = (channel) => () => run(() => api('POST', base + '/intro', { channel }));
  const wa = waLink(c.phone, c.intro);
  const mail = c.email && `mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent('Your application')}&body=${encodeURIComponent(c.intro)}`;

  return (
    <div className="panel">
      <p><b>Why this score:</b> {c.reasons}</p>
      <p className="hint">{[c.email, c.phone, c.source].filter(Boolean).join(' · ')}</p>

      <div className="row">
        <label htmlFor={'mv' + c.id}>Stage</label>
        <select id={'mv' + c.id} value={c.stageId} onChange={(e) => run(() => api('POST', base + '/move', { stageId: e.target.value }))}>
          {journey.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      <h4>Your verdict</h4>
      <div className="row">
        {[['fit', 'Fit'], ['maybe', 'Maybe'], ['not-fit', 'Not a fit'], ['', 'Clear']].map(([value, label]) => (
          <button key={label} className={value && c.verdict === value ? 'p' : ''} onClick={() => run(() => api('POST', base + '/evidence', { verdict: value, verdictNote: value ? reason : '' }))}>{label}</button>
        ))}
        <input aria-label="Reason for the verdict" placeholder="Reason (one line)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>

      {c.intro && (
        <>
          <h4>Intro message</h4>
          <pre className="intro">{c.intro}</pre>
          <div className="row">
            {wa && <a className="btn p" href={wa} target="_blank" rel="noopener noreferrer" onClick={introSent('whatsapp')}>WhatsApp intro</a>}
            {mail && <a className="btn" href={mail} onClick={introSent('email')}>Email intro</a>}
            <input aria-label="Name to greet them by" placeholder="Greet them as…" value={greet} onChange={(e) => setGreet(e.target.value)} />
            <button onClick={() => run(() => api('POST', base + '/greeting', { firstName: greet }))}>Change greeting</button>
          </div>
          {c.introSentAt && <p className="hint">Intro sent {when(c.introSentAt)}.</p>}
        </>
      )}

      {(c.screening || []).length > 0 && <h4>Answers on the apply page</h4>}
      {(c.screening || []).map((x) => <p key={x.q}><b>{x.q}</b><br />{x.a}</p>)}
      {c.talk?.answers && (
        <details className="faq">
          <summary>Their own story ({when(c.talk.submittedAt)})</summary>
          {c.talk.answers.filter((x) => x.a).map((x) => <p key={x.q}><b>{x.q}</b><br />{x.a}</p>)}
        </details>
      )}
      {c.assignment && (
        <details className="faq">
          <summary>Assignment: {c.assignment.answers ? 'submitted' : 'waiting'}{c.assignment.autoScore != null && ` · keyword check ${c.assignment.autoScore}%`}</summary>
          {c.assignment.questions.map((q) => <p key={q.id}><b>{q.q}</b><br />{c.assignment.answers?.find((a) => a.id === q.id)?.a || '—'}</p>)}
        </details>
      )}

      <Schedule c={c} reload={reload} />

      <h4>Notes</h4>
      {(c.notes || []).map((n) => <p key={n.ts}>{n.text}<br /><span className="hint">{n.by} · {when(n.ts)}</span></p>)}
      <div className="row">
        <input aria-label="New note" placeholder="What you learned: pay, notice, city…" value={note} onChange={(e) => setNote(e.target.value)} />
        <button onClick={() => run(async () => { await api('POST', base + '/note', { text: note }); setNote(''); })}>Save note</button>
      </div>

      <h4>Contact details</h4>
      <div className="row">
        <input aria-label="Phone" placeholder="Phone" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
        <input aria-label="Email" placeholder="Email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
        <button onClick={() => run(() => api('PUT', base + '/contact', contact))}>Save contact</button>
      </div>

      <details className="faq">
        <summary>History</summary>
        {(c.history || []).slice().reverse().map((h, i) => <p key={i} className="hint">{when(h.ts)}: {h.event}</p>)}
      </details>

      <p className="err" role="alert">{error}</p>
      <div className="row">
        <a href={c.selfLink} target="_blank" rel="noopener noreferrer">Open the candidate's own page</a>
        <span className="grow" />
        <button className="d" onClick={() => window.confirm(`Delete ${c.name} and their resume? This cannot be undone.`) && run(() => api('DELETE', base))}>Delete candidate</button>
      </div>
    </div>
  );
}
