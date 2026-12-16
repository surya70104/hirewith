// The details panel of the review screen.
import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { DupePill, IntroButton, LiPill, ProfileLink, SrcPill, VPill, ago, copy, fmtPhone, openTab } from './common.jsx';

function LinkedInSection({ c, run }) {
  const l = c.li || { state: 'none' };
  const state = l.state || 'none';
  const [draft, setDraft] = useState(l.greeting || '');
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  if (!c.liProfile) return null;
  const when = (k) => (l[k] ? new Date(l[k]).toLocaleDateString() : '');
  const post = (body) => api('POST', `/candidates/${c.id}/linkedin`, body);
  const button = (event, label, primary) => (
    <button className={'n ' + (primary ? 'p' : '')} onClick={() => {
      const body = { event, by: 'manual' };
      if (event === 'greeted') body.text = draft;
      if (event === 'replied' && reply.trim()) body.text = reply.trim();
      run(() => post(body));
    }}>{label}</button>
  );
  const open = <a className="btn n" href={c.liProfile} target="_blank" rel="noopener noreferrer">Open profile ↗</a>;
  const body = {
    none: <><p className="hint">Not invited yet.</p><div className="row">{open}{button('invited', 'Mark invited', true)}{button('accepted', 'Already connected')}</div></>,
    invited: <><p className="hint">Invited {when('invitedAt')} ({l.invitedAt && ago(l.invitedAt)}). Waiting for them to accept.</p><div className="row">{open}{button('accepted', 'Mark accepted', true)}{button('withdrawn', 'Withdrawn')}</div></>,
    accepted: (
      <>
        <p className="hint">Accepted {when('acceptedAt')}. Send this greeting on LinkedIn, then mark it sent.</p>
        <textarea rows={5} aria-label="Greeting" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="row">
          <button className="n" onClick={() => { copy(draft); openTab(c.liProfile); setNote('Copied ✓'); }}>Copy & open profile</button>
          <button className="n" onClick={() => { run(() => post({ greeting: draft })); setNote('Saved ✓'); }}>Save draft</button>
          {button('greeted', 'Mark greeted', true)}
        </div>
        <p className="hint">{note}</p>
      </>
    ),
    greeted: (
      <>
        <p className="hint">Greeted {when('greetedAt')}. Paste their reply if they answer.</p>
        <textarea rows={2} placeholder="Their reply (optional)" value={reply} onChange={(e) => setReply(e.target.value)} />
        <div className="row">{open}{button('replied', 'Mark replied', true)}{button('declined', 'Not interested')}</div>
      </>
    ),
    replied: <><p className="hint">Replied {when('repliedAt')}. Continue in the journey above.</p><div className="row">{open}{button('declined', 'Not interested')}</div></>,
    declined: <p className="hint">Not interested. No further LinkedIn messages.</p>,
    withdrawn: <><p className="hint">Invite withdrawn {when('withdrawnAt')}.</p><div className="row">{open}{button('invited', 'Invite again')}</div></>,
  }[state];
  return (
    <section className="li-sec">
      <h4>LinkedIn <LiPill c={c} /></h4>
      {body}
      {state !== 'none' && <button className="linklike" onClick={() => { if (window.confirm('Reset LinkedIn tracking for ' + c.name + '?')) run(() => post({ event: 'reset', by: 'manual' })); }}>Reset LinkedIn tracking</button>}
    </section>
  );
}

export default function CandidatePanel({ c, role, me, desk, reload, keyword, closeTab, ask }) {
  const [stage, setStage] = useState(c.stageId);
  const [note, setNote] = useState('');
  const greeted = (c.intro?.match(/^Hi ([^,]+),/) || [])[1] || '';
  const [greet, setGreet] = useState(greeted);
  const [word, setWord] = useState('');
  const [meeting, setMeeting] = useState({ at: '', mode: 'online', link: '', interviewer: '' });
  const [message, setMessage] = useState(ask ? `Hi ${(c.name || '').split(' ')[0]}, thanks for applying for ${role.title}. Please upload your resume here so we can review your application: ${c.selfLink}` : '');
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');
  const [deskError, setDeskError] = useState('');
  const [google, setGoogle] = useState(false); // is a Google calendar connected
  const [invite, setInvite] = useState(true);
  const [googleNote, setGoogleNote] = useState('');
  const [sentFor, setSentFor] = useState(null); // what the last Send did, for one interview
  const [choosing, setChoosing] = useState(null); // the interview whose Send box is open, and the channels ticked
  const [busy, setBusy] = useState(''); // 'save' or 'send' while the server works, so the button cannot be pressed twice
  const [justSaved, setJustSaved] = useState(''); // the interview just saved, so its link can be sent on WhatsApp
  useEffect(() => { api('GET', '/google/status').then((r) => setGoogle(r.connected && r.available)).catch(() => {}); }, []);

  const run = async (action) => {
    setError('');
    try { await action(); await reload(); } catch (e) { setError(e.message); }
  };
  const post = (path, body) => api('POST', `/candidates/${c.id}${path}`, body);
  const first = (c.name || '').trim().split(/\s+/)[0];
  const who = role.form.publicName || 'our team';
  const settings = me.company.settings || {};
  const provider = !!(settings.waToken || settings.resendKey || settings.zohoFrom);
  const verified = c.text && /Verified:/.test(c.text) ? c.text.split('\n').filter((l) => l.startsWith('Verified:')).map((l) => l.replace(/^Verified:\s*/, '')).join('\n') : '';
  const reasons = String(c.reasons || '').split(';').map((s) => s.trim()).filter(Boolean);
  const bind = (key) => ({ value: meeting[key], onChange: (e) => setMeeting({ ...meeting, [key]: e.target.value }) });

  const template = async (name, params) => {
    setDeskError('');
    setSent('Sending…');
    try { await post('/wa-template', { template: name, params }); setSent('✓ Sent'); await reload(); } catch (e) { setSent(''); setDeskError(e.message); }
  };
  const editContact = () => {
    const phone = window.prompt('Phone with country code, e.g. +91 98765 43210:', c.phone || '');
    if (phone === null) return;
    const email = window.prompt('Email:', c.email || '');
    if (email === null) return;
    run(() => api('PUT', `/candidates/${c.id}/contact`, { phone: phone.trim(), email: email.trim() }));
  };
  const own = (channel) => () => {
    const text = message.trim();
    if (!text) return setError('Write the message first.');
    if (!c.outreachOk) return setError('Approve outreach first.');
    if (channel === 'whatsapp') openTab(`https://wa.me/${c.waNumber}?text=${encodeURIComponent(text)}`);
    else window.open(`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(role.title)}&body=${encodeURIComponent(text)}`, '_blank');
    run(() => post('/message', { manual: channel, text }));
  };

  return (
    <>
      <div className="wi-h">
        <div><h3>{c.name}</h3><div className="hint">{c.headline || c.title}{(c.headline || c.title) && ' · '}{c.location}{c.notice && ` · notice: ${c.notice}`}{c.years ? ` · ${c.years} yrs` : ''}</div></div>
        <span className="bigscore">{c.score}</span>
      </div>
      <div className="cc-pills"><SrcPill c={c} /><VPill c={c} /><DupePill c={c} />{c.outreachSent && <span className="pill">contacted</span>}{c.sourced && !c.outreachOk && <span className="pill">needs approval</span>}</div>
      {c.dupes?.length > 0 && (
        <div className="card dupebox">
          <b>The same person may have applied before</b>
          {c.dupes.map((d) => (
            <div key={d.id} className="hint">{d.name} · {d.role} · {d.stage}{d.verdict ? ` · ${d.verdict}` : ''} · same {d.by.join(' and ')}</div>
          ))}
        </div>
      )}
      <div className="contact">
        {c.email && <a href={'mailto:' + c.email}>{c.email}</a>}
        {c.phone && <a href={'tel:' + (c.waNumber ? '+' + c.waNumber : c.phone)}>{fmtPhone(c.phone)}</a>}
        <ProfileLink c={c} />
        {c.resumeUrl && <a href={c.resumeUrl} target="_blank" rel="noopener noreferrer">Resume link ↗</a>}
      </div>
      <div className="actions">
        <div className="row">
          <label htmlFor="mv" className="n">Stage</label>
          <select id="mv" value={stage} onChange={(e) => setStage(e.target.value)}>{role.journey.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <button className="p n" onClick={() => run(() => post('/move', { stageId: stage }))}>Move</button>
        </div>
        <div className="hint">Moving sends that stage's message{c.outreachOk ? '' : ' (only after outreach is approved)'}.</div>
        {c.sourced && !c.outreachOk && <button onClick={() => run(() => post('/approve-outreach', {}))}>Approve outreach</button>}
      </div>
      <section className="wa-biz">
        <h4>WhatsApp from the business number <button className="n" title="Add or correct phone and email" style={{ float: 'right', padding: '2px 8px' }} onClick={editContact}>Edit contact</button></h4>
        {desk ? (c.waNumber ? (
          <>
            <div className="row">
              <button className="n p" onClick={() => template('hirewith_application_update', [first, role.title, who, c.selfLink])}>Ask for resume</button>
              <button className="n" onClick={() => {
                const detail = window.prompt('Interview details (no address; it goes in the middle of the message):', 'an interview tomorrow, in person in Hyderabad or online');
                if (detail?.trim()) template('hirewith_interview_invite', [first, role.title, detail.trim(), c.selfLink]);
              }}>Interview invite</button>
            </div>
            <p className="hint">{sent || 'Sends a Meta-approved template from the hiring number. Replies arrive in the WhatsApp Business app.'}</p>
          </>
        ) : <p className="hint">Add a phone number (Edit contact) to message them here.</p>) : <p className="hint">Sending from the hiring desk's WhatsApp number is switched off here. Use the intro and Send buttons below to open your own WhatsApp.</p>}
        <p className="err">{deskError}</p>
      </section>
      {c.brief && (
        <section className="brief">
          <h4>Candidate brief <span className="hint">{new Date(c.brief.at).toLocaleString()}</span></h4>
          <div style={{ whiteSpace: 'pre-wrap' }}>{c.brief.text}</div>
          <button className="n" onClick={() => copy(c.brief.text)}>Copy</button>
        </section>
      )}
      {c.talk?.submittedAt && (
        <details open={!c.brief}>
          <summary>Their story ({new Date(c.talk.submittedAt).toLocaleDateString()})</summary>
          {c.talk.answers.filter((x) => x.a).map((x) => <p key={x.q}><b>{x.q}</b><br />{x.a}</p>)}
        </details>
      )}
      <LinkedInSection key={c.li?.state || 'none'} c={c} run={run} />
      <section>
        <h4>Interviews</h4>
        {(c.interviews || []).map((iv) => (
          <div key={iv.id}>
            <div className="row">
              <span className="hint grow">
                {iv.at ? new Date(iv.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Time to be confirmed'} · {iv.mode}
                {iv.link && <> · <a href={iv.link} target="_blank" rel="noopener noreferrer">link</a></>} · {iv.status}{iv.rating ? ` · ${iv.rating}/5` : ''}
                {['scheduled', 'rescheduled'].includes(iv.status) && iv.at && (
                  <span className="hint" style={{ display: 'block' }}>{iv.sentAt ? 'Candidate told · reminders a day and an hour before' : 'Not sent yet · no reminders until you press Send'}</span>
                )}
              </span>
              <button className="n d" title={iv.googleEventId ? 'Delete this interview and remove it from your Google Calendar' : 'Delete this interview'} onClick={() => {
                if (!window.confirm('Delete this interview?' + (iv.googleEventId ? ' It is also removed from your Google Calendar, and Google tells the candidate.' : ''))) return;
                run(() => api('DELETE', `/candidates/${c.id}/interviews/${iv.id}`));
              }}>Delete</button>
              {['scheduled', 'tbd', 'rescheduled'].includes(iv.status) && (
                <button className="n p" title="Choose how to send the time and link to the candidate" onClick={() => { setSentFor(null); setChoosing(choosing?.id === iv.id ? null : { id: iv.id, email: !!c.email, whatsapp: !!c.waNumber }); }}>Send</button>
              )}
            </div>
            {choosing?.id === iv.id && (
              <div className="card sendbox">
                <b>Send the time and link by</b>
                {[['whatsapp', 'WhatsApp', c.waNumber, 'no valid number'], ['email', 'Email', c.email, 'no email on file']].map(([key, label, ok, why]) => (
                  <label key={key} className="check"><input type="checkbox" disabled={!ok} checked={!!choosing[key]} onChange={(e) => setChoosing({ ...choosing, [key]: e.target.checked })} /> {label}{ok ? '' : ` (${why})`}</label>
                ))}
                <button className="p" disabled={busy === 'send' || (!choosing.email && !choosing.whatsapp)} onClick={async () => {
                  setError(''); setBusy('send');
                  const channels = ['email', 'whatsapp'].filter((k) => choosing[k]);
                  try {
                    const reply = await post(`/interviews/${iv.id}/send`, { channels });
                    // WhatsApp opens by itself with the message written; the recruiter only presses send there
                    const opened = reply.whatsapp?.status === 'manual' && !!window.open(reply.whatsapp.url, '_blank', 'noopener');
                    if (opened && c.outreachOk) post('/message', { manual: 'whatsapp', text: reply.text }).catch(() => {});
                    setSentFor({ id: iv.id, opened, ...reply });
                    setChoosing(null);
                    await reload();
                  } catch (e) { setError(e.message); } finally { setBusy(''); }
                }}>{busy === 'send' ? 'Sending…' : 'Send now'}</button>
                {busy === 'send' && <span className="hint">This can take a few seconds.</span>}
              </div>
            )}
            {sentFor?.id === iv.id && (
              <div className="hint">
                {[['email', 'Email', 'Open your email'], ['whatsapp', 'WhatsApp', 'Open WhatsApp']].filter(([key]) => sentFor[key]).map(([key, label, open]) => {
                  const r = sentFor[key];
                  const note = (key === 'whatsapp' && sentFor.opened && r.status === 'manual' ? 'opened, press send in WhatsApp' : null) || { sent: 'sent ✓', failed: 'failed (see Messages)', 'no-email': 'no email on file', 'no-number': 'no valid number' }[r.status];
                  return (
                    <div key={key}>{label}: {note || (
                      <>{r.reconnect && 'To send email by itself, connect Google again in Messaging settings and allow sending email. For now: '}                      <a href={r.url} target="_blank" rel="noopener noreferrer" onClick={() => { if (c.outreachOk) post('/message', { manual: key, text: sentFor.text }).then(reload).catch(() => {}); }}>{open}, message ready: press send there</a></>
                    )}</div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        <details>
          <summary>Schedule interview</summary>
          <label htmlFor="iva">Date and time</label><input id="iva" type="datetime-local" {...bind('at')} />
          <label htmlFor="ivm">Mode</label><select id="ivm" {...bind('mode')}><option value="online">Online</option><option value="in-person">In person</option></select>
          <label htmlFor="ivl">Meeting link (Google Meet, etc.)</label><input id="ivl" placeholder="https://meet.google.com/..." {...bind('link')} />
          <label htmlFor="ivw">Interviewer</label><input id="ivw" {...bind('interviewer')} />
          {google && <label className="check"><input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} /> Add to Google Calendar with a Meet link</label>}
          <button className="p" disabled={busy === 'save'} onClick={() => { if (busy) return; setGoogleNote(''); setBusy('save'); run(async () => {
            const reply = await post('/interviews', { ...meeting, link: meeting.link.trim(), interviewer: meeting.interviewer.trim(), at: meeting.at ? new Date(meeting.at).toISOString() : '', calendar: google && invite });
            setGoogleNote(reply.interview.googleError || (reply.interview.googleEventId ? 'Added to Google Calendar.' : ''));
            setJustSaved(reply.interview.id);
          }).finally(() => setBusy('')); }}>{busy === 'save' ? (google && invite ? 'Saving and creating the Meet link…' : 'Saving…') : 'Save interview'}</button>
          {justSaved && c.waNumber && (
            <button className="n" onClick={async () => {
              // the text carries the time and the link; you press send in your own WhatsApp
              const m = await api('GET', `/candidates/${c.id}/interviews/${justSaved}/message`);
              openTab(`https://wa.me/${c.waNumber}?text=${encodeURIComponent(m.text)}`);
              if (c.outreachOk) run(() => post('/message', { manual: 'whatsapp', text: m.text }));
              setJustSaved('');
            }}>Send the link on WhatsApp</button>
          )}
          <p className="hint" role="status">{googleNote || (google ? 'Nobody is told until you click Send.' : 'Then use Interviews → WhatsApp to send the time and link, or Calendar to create the Google Meet invite.')}</p>
        </details>
      </section>
      <section>
        <h4>Saved keywords</h4>
        <div className="kw">
          {(c.keywords || []).map((w) => <span key={w} className="chip">{w}<button title="Remove" onClick={() => keyword(c.id, undefined, w)}>×</button></span>)}
          <input placeholder="+ keyword" value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && word.trim()) { keyword(c.id, word.trim()); setWord(''); } }} />
        </div>
        <p className="hint">{c.resume ? 'Select text in the resume to add one, or type it here.' : 'Type a keyword and press Enter.'}</p>
      </section>
      {(c.verdict || verified || c.evidence?.length > 0) && (
        <section>
          <h4>Verification</h4>
          {c.verdictNote && <p>{c.verdictNote}</p>}
          {verified && <p className="hint" style={{ whiteSpace: 'pre-wrap' }}>{verified}</p>}
          {c.evidence?.length > 0 && <div className="contact">{c.evidence.map((e, i) => (e.url ? <a key={i} href={e.url} target="_blank" rel="noopener noreferrer">{e.label} ↗</a> : <span key={i}>{e.label}</span>))}</div>}
        </section>
      )}
      <section><h4>Why this score</h4><div className="chips">{reasons.map((r) => <span key={r} className="chip ro">{r}</span>)}</div></section>
      {c.assignment && (
        <section>
          <h4>Assignment {c.assignment.autoScore != null && <span className="pill">keyword check {c.assignment.autoScore}%</span>}</h4>
          {c.assignment.answers
            ? c.assignment.questions.map((q, i) => <p key={q.id}><b>{q.q}</b><br />{c.assignment.answers[i]?.a}</p>)
            : <p className="hint">Sent, waiting for answers.</p>}
        </section>
      )}
      <details open={c.notes.length > 0}>
        <summary>Notes ({c.notes.length})</summary>
        {c.notes.map((n, i) => <p key={i} className="hint">{new Date(n.ts).toLocaleDateString()} · {n.by}: {n.text}</p>)}
        <textarea placeholder="Add a note" value={note} onChange={(e) => setNote(e.target.value)} />
        <button onClick={() => note.trim() && run(async () => { await post('/note', { text: note }); setNote(''); })}>Save note</button>
      </details>
      {c.intro && (
        <section className="intro-box">
          <h4>Intro message</h4>
          <div className="row">
            <label className="hint n" htmlFor="gn">Greet as</label>
            <input id="gn" value={greet} title="For names written surname first, type the first name here" onChange={(e) => setGreet(e.target.value)} onBlur={() => greet !== greeted && run(() => post('/greeting', { firstName: greet }))} />
          </div>
          <div className="row">
            <IntroButton c={c} roleTitle={role.title} reload={reload} />
            {c.introSentAt && <span className="hint">sent {new Date(c.introSentAt).toLocaleDateString()} on {c.introChannel === 'email' ? 'email' : 'WhatsApp'}</span>}
          </div>
          <details><summary className="hint">Preview</summary><pre className="intro-pre">{c.intro}</pre></details>
        </section>
      )}
      <details open={ask ? true : undefined}>
        <summary>Send a message</summary>
        <textarea autoFocus={ask} placeholder="Message to the candidate" value={message} onChange={(e) => setMessage(e.target.value)} />
        <div className="row msgbtns">
          <button className="n p" disabled={!c.waNumber} title={c.waNumber ? '' : 'No valid phone number'} onClick={own('whatsapp')}>WhatsApp</button>
          <button className="n" disabled={!c.email} title={c.email ? '' : 'No email'} onClick={own('email')}>Email</button>
          {provider && <button className="n" onClick={() => run(() => post('/message', { text: message.trim(), channels: ['email', 'whatsapp'] }))}>Send automatically</button>}
        </div>
        <p className="hint">{provider ? 'WhatsApp and Email open your own apps; Send automatically uses the connected provider.' : 'These buttons open your own WhatsApp or email with the message filled in. Press send there. Each one is logged here.'}{c.outreachOk ? '' : ' Approve outreach first.'}</p>
      </details>
      <details>
        <summary>History ({c.history.length})</summary>
        {c.history.slice().reverse().map((h, i) => <div key={i} className="hint">{new Date(h.ts).toLocaleString()} · {h.event}</div>)}
      </details>
      <p className="err" role="alert">{error}</p>
      <p><button className="d n" onClick={() => window.confirm(`Delete ${c.name} and their messages?`) && run(async () => { await api('DELETE', '/candidates/' + c.id); closeTab(c.id); })}>Delete candidate</button></p>
    </>
  );
}
