// Post & Share: the portal hub (FEAT-024, FEAT-029). Nothing is published for you unless you confirm it.
import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Icon } from '../../ui.jsx';

const PORTALS = [
  ['LinkedIn', 'People search and free job post', 'https://www.linkedin.com/login', 'Sign in with your own account. Best for experienced and mid-level profiles.'],
  ['Naukri / Resdex', 'Largest Indian portal. Resume database needs your paid recruiter seat', 'https://www.naukri.com/recruit/login', 'Free job posting is limited. Resume search needs a paid plan.'],
  ['Indeed', 'Free job listing for employers', 'https://in.indeed.com/employers', 'Agencies are not eligible for the free tier.'],
  ['foundit', 'Recruiter portal', 'https://recruiter.foundit.in/', 'Paid recruiter seat for resume search.'],
  ['Internshala', 'Freshers and 2023-26 graduates', 'https://internshala.com/employer/', 'Free postings, check the monthly limit.'],
  ['Apna', 'Entry-level and operations hiring', 'https://employer.apna.co/', 'Free for employers, mostly non-IT.'],
  ['Cutshort', 'Tech roles', 'https://cutshort.io/hiring', 'Free base tier.'],
  ['Freshersworld', 'Freshers', 'https://corp.freshersworld.com/post-job', 'Free posting.'],
  ['Telegram', 'Your own channel', '', 'Posts the job to your channel in one click. Set it up once in Messaging settings.'],
];
const TINT = { LinkedIn: '#0A66C2', 'Naukri / Resdex': '#1E3A8A', Indeed: '#2557A7', foundit: '#7C3AED', Internshala: '#EA7A1E', Apna: '#1F9D66', Cutshort: '#0E8FA8', Freshersworld: '#D9466F', Telegram: '#229ED9' };
const SHARE = 'https://www.linkedin.com/feed/?shareActive=true';
const keyOf = (name) => name.split(' ')[0].toLowerCase();

export default function Share({ role, people, activity, applyUrl, reload }) {
  const [kit, setKit] = useState(null);
  const [linkedin, setLinkedin] = useState({ available: false, connected: false, name: '' });
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState('');
  const [byHand, setByHand] = useState({ name: '', text: '' });
  const [telegram, setTelegram] = useState(false);

  useEffect(() => {
    api('POST', `/roles/${role.id}/sharekit`, {}).then(setKit).catch((e) => setMessage(e.message));
    api('GET', '/linkedin/auth/status').then(setLinkedin).catch(() => {});
    api('GET', '/telegram/status').then((r) => setTelegram(r.configured)).catch(() => {});
  }, [role]);

  const textFor = (name) => kit.text.replace(kit.url, `${kit.url}?src=${keyOf(name)}`);
  const hrefFor = (name, url) => (name === 'LinkedIn' && kit ? `${SHARE}&text=${encodeURIComponent(textFor(name))}` : url);
  const act = async (action) => {
    try { await action(); await reload(); } catch (e) { setMessage(e.message); }
  };

  const post = (name) => async (event) => {
    if (!kit) return;
    const text = textFor(name);
    if (name === 'LinkedIn' && linkedin.available && linkedin.connected) {
      event.preventDefault();
      if (!window.confirm(`Publish this now on LinkedIn as ${linkedin.name}? Everyone can see it.\n\n${text.slice(0, 700)}${text.length > 700 ? '…' : ''}`)) return;
      setMessage('Publishing…');
      await act(async () => { await api('POST', `/roles/${role.id}/linkedin-post`, {}); setMessage('Published on LinkedIn.'); });
      return;
    }
    setByHand({ name: '', text: '' });
    try {
      await navigator.clipboard.writeText(text);
      setMessage((name === 'LinkedIn'
        ? 'LinkedIn opens with the post written (sign in first if it asks). Press Post there. If the box is empty, press Ctrl+V.'
        : `${name} is open in a new tab (sign in with an employer account). The post is copied: start a job post there, press Ctrl+V and publish.`) + ' Then come back and click "Mark as posted".');
    } catch {
      setByHand({ name, text });
      setMessage('Could not copy by itself. Copy the text shown under ' + name + '.');
    }
  };
  const postTelegram = () => {
    if (!window.confirm('Publish this now on your Telegram channel? Everyone in the channel can see it.\n\n' + kit.text.slice(0, 700) + (kit.text.length > 700 ? '…' : ''))) return;
    setMessage('Publishing…');
    act(async () => { await api('POST', `/roles/${role.id}/telegram-post`, {}); setMessage('Published on Telegram.'); });
  };
  const markPosted = (name) => () => {
    const link = window.prompt(`Posted on ${name}? Paste the link to your post (optional), then press OK.`, '');
    if (link === null) return;
    act(() => api('POST', `/roles/${role.id}/activity`, { kind: 'post', portal: name, title: 'Posted on ' + name, url: link.trim() }));
  };
  const disconnect = () => act(async () => { await api('POST', '/linkedin/auth/disconnect', {}); setLinkedin((l) => ({ ...l, connected: false })); });

  return (
    <>
      <div className="card">
        <h2>Portal hub</h2>
        <div className="note amber"><Icon name="lock" /><span>For your safety, Hirewith never asks for or stores portal passwords. You (or the Claude browser pane in your own session) sign in on each portal's own site. Profiles found there are captured into this role, and everything done is logged under Activity.</span></div>
        {/\/\/(localhost|127\.)/.test(applyUrl) && <p className="hint">These links work only on this computer until the site is live, so do not publish them yet.</p>}
        <p className="hint">To post a job, sign in with an <b>employer (recruiter) account</b>. A job seeker account cannot post jobs.</p>
        <p className="hint" role="status">{message}</p>
        {PORTALS.map(([name, about, url, note]) => {
          const posts = activity.filter((a) => a.kind === 'post' && a.portal === name).sort((x, y) => y.ts.localeCompare(x.ts));
          const applied = people.filter((c) => c.source === 'apply-page:' + keyOf(name)).length;
          const last = posts[0];
          return (
            <div key={name}>
              <div className="pf">
                <span className="logo-sq" style={{ background: TINT[name] }}>{name[0]}</span>
                <div className="grow">
                  <b>{name}</b><br /><span className="hint">{about}. {note}</span>
                  {(last || applied > 0) && (
                    <><br /><span className="hint posted">{[last && 'Posted on ' + new Date(last.ts).toLocaleDateString(), applied > 0 && `${applied} applied from this link`].filter(Boolean).join(' · ')}{last?.url && <> · <a href={last.url} target="_blank" rel="noopener noreferrer">view post</a></>}</span></>
                  )}
                </div>
                <div className="pf-actions">
                  {name === 'LinkedIn' && linkedin.available && !linkedin.connected && <a className="btn" href="/api/linkedin/auth/start">Connect LinkedIn</a>}
                  {name === 'LinkedIn' && linkedin.available && linkedin.connected && <button title="Disconnect LinkedIn" onClick={disconnect}>Disconnect</button>}
                  {name === 'Telegram'
                    ? (telegram ? <button className="p" onClick={postTelegram}>Post</button> : <a className="btn" href="/?telegram=1#view=settings">Set up</a>)
                    : <a className="btn p" href={hrefFor(name, url)} target="_blank" rel="noopener noreferrer" onClick={post(name)}>Post ↗</a>}
                  <button onClick={markPosted(name)}>Mark as posted</button>
                  <button className="histbtn" title="Posting history" aria-label={'Posting history for ' + name} aria-expanded={history === name} onClick={() => setHistory(history === name ? '' : name)}>
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                  </button>
                </div>
              </div>
              {byHand.name === name && <textarea rows={5} readOnly aria-label={'Post text for ' + name} value={byHand.text} onFocus={(e) => e.target.select()} />}
              {history === name && (
                <div className="posthist">
                  {posts.length ? (
                    <><b>Posting history</b><ul>{posts.map((a) => <li key={a.id}>{new Date(a.ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}{a.url && <> · <a href={a.url} target="_blank" rel="noopener noreferrer">view post</a></>}</li>)}</ul></>
                  ) : <span className="hint">Not posted here yet. Click "Mark as posted" after you publish.</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="card">
        <h3>This role's apply page</h3>
        <p className="hint">Share this link on every portal and in WhatsApp groups. It is also listed on Google Jobs.</p>
        <input readOnly aria-label="Apply page" value={applyUrl} onFocus={(e) => e.target.select()} />
      </div>
    </>
  );
}
