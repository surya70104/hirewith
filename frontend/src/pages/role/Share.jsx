import { useEffect, useState } from 'react';
import { api } from '../../api.js';

// Each site's employer page: job seeker accounts cannot post jobs.
const PORTALS = [
  ['LinkedIn', 'People search and free job post', 'https://www.linkedin.com/feed/?shareActive=true', 'Best for experienced and mid-level profiles.'],
  ['Naukri / Resdex', 'Largest Indian portal', 'https://www.naukri.com/recruit/login', 'Free job posting is limited. Resume search needs a paid plan.'],
  ['Indeed', 'Free job listing for employers', 'https://in.indeed.com/employers', 'Agencies are not eligible for the free tier.'],
  ['foundit', 'Recruiter portal', 'https://recruiter.foundit.in/', 'Paid recruiter seat for resume search.'],
  ['Internshala', 'Freshers and recent graduates', 'https://internshala.com/employer/', 'Free postings, check the monthly limit.'],
  ['Apna', 'Entry-level and operations hiring', 'https://employer.apna.co/', 'Free for employers, mostly non-IT.'],
  ['Cutshort', 'Tech roles', 'https://cutshort.io/hiring', 'Free base tier.'],
  ['Freshersworld', 'Freshers', 'https://corp.freshersworld.com/post-job', 'Free posting.'],
];
const TINT = { LinkedIn: '#0A66C2', 'Naukri / Resdex': '#1E3A8A', Indeed: '#2557A7', foundit: '#7C3AED', Internshala: '#EA7A1E', Apna: '#1F9D66', Cutshort: '#0E8FA8', Freshersworld: '#D9466F' };
const keyOf = (name) => name.split(' ')[0].toLowerCase();
const when = (ts) => new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// Nothing is published for you unless LinkedIn is connected and you confirm the post.
export default function Share({ role, people, activity, applyUrl, reload }) {
  const [kit, setKit] = useState(null);
  const [linkedin, setLinkedin] = useState({ available: false, connected: false, name: '' });
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState('');
  const [copyByHand, setCopyByHand] = useState('');

  useEffect(() => {
    api('POST', `/roles/${role.id}/sharekit`, {}).then(setKit).catch((e) => setMessage(e.message));
    api('GET', '/linkedin/auth/status').then(setLinkedin).catch(() => {});
  }, [role]);

  if (!kit) return <p className="err">{message}</p>;
  const textFor = (name) => kit.text.replace(kit.url, `${kit.url}?src=${keyOf(name)}`);
  const hrefFor = (name, url) => (name === 'LinkedIn' ? `${url}&text=${encodeURIComponent(textFor(name))}` : url);
  const act = async (action) => {
    try { await action(); await reload(); } catch (e) { setMessage(e.message); }
  };

  const post = (name) => async (event) => {
    const text = textFor(name);
    if (name === 'LinkedIn' && linkedin.connected) {
      event.preventDefault();
      if (!window.confirm(`Publish this now on LinkedIn as ${linkedin.name}? Everyone can see it.\n\n${text.slice(0, 700)}…`)) return;
      setMessage('Publishing…');
      await act(async () => { await api('POST', `/roles/${role.id}/linkedin-post`, {}); setMessage('Published on LinkedIn.'); });
      return;
    }
    setCopyByHand('');
    try {
      await navigator.clipboard.writeText(text);
      setMessage(name === 'LinkedIn'
        ? 'LinkedIn opens with the post written (sign in first if it asks). Press Post there, then click "Mark as posted".'
        : `${name} is open in a new tab (sign in with an employer account). The post is copied: start a job post, press Ctrl+V and publish.`);
    } catch {
      setMessage('Could not copy by itself. Copy the text shown below.');
      setCopyByHand(text);
    }
  };
  const markPosted = (name) => () => {
    const link = window.prompt(`Posted on ${name}? Paste the link to your post (optional), then press OK.`, '');
    if (link === null) return;
    act(() => api('POST', `/roles/${role.id}/activity`, { kind: 'post', portal: name, title: 'Posted on ' + name, url: link.trim() }));
  };
  const disconnect = () => act(async () => { await api('POST', '/linkedin/auth/disconnect', {}); setLinkedin((l) => ({ ...l, connected: false })); });
  const local = /\/\/(localhost|127\.)/.test(applyUrl);

  return (
    <>
      <div className="card">
        <h2>Job description check <span className="hint">{kit.check.passed} of {kit.check.total}</span></h2>
        {kit.check.items.map((i) => <p key={i.label} className={i.ok ? 'ok' : 'err'}>{i.ok ? '✓' : '✗'} {i.label}</p>)}
      </div>
      <div className="card">
        <h2>Portal hub</h2>
        <div className="note amber">Hirewith never asks for or stores portal passwords. You sign in on each site yourself, with an employer (recruiter) account.</div>
        {local && <p className="hint">These links work only on this computer until the site is live, so do not publish them yet.</p>}
        <p className="hint" role="status">{message}</p>
        {copyByHand && <textarea aria-label="Post text" rows={6} readOnly value={copyByHand} onFocus={(e) => e.target.select()} />}
        {PORTALS.map(([name, about, url, note]) => {
          const posts = activity.filter((a) => a.kind === 'post' && a.portal === name);
          const applied = people.filter((c) => c.source === 'apply-page:' + keyOf(name)).length;
          return (
            <div key={name}>
              <div className="pf">
                <span className="logo-sq" style={{ background: TINT[name] }}>{name[0]}</span>
                <div className="grow">
                  <b>{name}</b><br /><span className="hint">{about}. {note}</span>
                  {(posts.length > 0 || applied > 0) && (
                    <><br /><span className="hint posted">{[posts[0] && 'Posted on ' + new Date(posts[0].ts).toLocaleDateString(), applied > 0 && `${applied} applied from this link`].filter(Boolean).join(' · ')}</span></>
                  )}
                </div>
                <div className="pf-actions">
                  {name === 'LinkedIn' && linkedin.available && !linkedin.connected && <a className="btn" href="/api/linkedin/auth/start">Connect LinkedIn</a>}
                  {name === 'LinkedIn' && linkedin.connected && <button onClick={disconnect}>Disconnect</button>}
                  <a className="btn p" href={hrefFor(name, url)} target="_blank" rel="noopener noreferrer" onClick={post(name)}>Post ↗</a>
                  <button onClick={markPosted(name)}>Mark as posted</button>
                  <button className="histbtn" title="Posting history" aria-label={'Posting history for ' + name} aria-expanded={history === name} onClick={() => setHistory(history === name ? '' : name)}>🕘</button>
                </div>
              </div>
              {history === name && (
                <div className="posthist">
                  {posts.length === 0 && <span className="hint">Not posted here yet.</span>}
                  <ul>{posts.map((a) => <li key={a.id}>{when(a.ts)}{a.url && <> · <a href={a.url} target="_blank" rel="noopener noreferrer">view post</a></>}</li>)}</ul>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="card">
        <h3>Share on WhatsApp</h3>
        <p className="hint">A short message with the apply link, ready to forward.</p>
        <a className="btn" href={kit.whatsapp} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
      </div>
    </>
  );
}
