// Outreach: the job description check, links by source, free channels, portal searches and the approval queue.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { copy } from './common.jsx';

export default function Outreach({ role, reload }) {
  const [kit, setKit] = useState(null);
  const [searches, setSearches] = useState([]);
  const [queue, setQueue] = useState(undefined);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [key, setKey] = useState('');
  const loadQueue = useCallback(() => api('GET', '/outreach').then(setQueue).catch(() => setQueue(null)), []);
  useEffect(() => {
    api('POST', `/roles/${role.id}/sharekit`, {}).then(setKit).catch((e) => setError(e.message));
    api('GET', `/roles/${role.id}/portals`).then(setSearches).catch((e) => setError(e.message));
    loadQueue();
  }, [role, loadQueue]);
  if (!kit) return <p className="err">{error}</p>;

  const check = kit.check || { items: [] };
  const act = async (action) => {
    setError('');
    try { await action(); await loadQueue(); await reload(); } catch (e) { setError(e.message); }
  };
  const template = async () => {
    const name = window.prompt('Template name:', role.title);
    if (!name) return;
    try { await api('POST', '/role-templates', { fromRole: role.id, name }); setSaved(`Saved. New roles can start from "${name}".`); } catch (e) { setSaved(e.message); }
  };
  const items = (queue?.items || []).filter((x) => x.roleId === role.id);
  return (
    <>
      <div className="grid g2">
        <div className="card">
          <h3>Job description check {check.ok ? <span className="pill">ready to promote</span> : <span className="pill">{check.passed}/{check.total}</span>}</h3>
          <p className="hint">Fix these before paying to promote the job on any portal.</p>
          {check.items.map((i) => <div key={i.label} className="hint" style={{ color: i.ok || i.optional ? 'inherit' : '#b42318' }}>{i.ok ? '✓' : i.optional ? '○' : '✗'} {i.label}</div>)}
          <div className="row"><button className="n" onClick={template}>Save this role as a template</button></div>
          <p className="hint" role="status">{saved}</p>
        </div>
        <div className="card">
          <h3>Apply links by source</h3>
          <p className="hint">Use the matching link on each portal, so every application shows where it came from.</p>
          {Object.entries(kit.links || {}).map(([k, u]) => <div key={k} className="row"><b style={{ minWidth: 90 }}>{k}</b><input readOnly aria-label={k + ' link'} value={u} onFocus={(e) => e.target.select()} /></div>)}
        </div>
      </div>
      <div className="card">
        <h3>Free channels: post this role</h3>
        <p className="hint">Google Jobs picks up your apply page automatically (submit the sitemap once in Search Console). Paste the text below into the free portals. Free limits change, so check each portal.</p>
        <textarea readOnly aria-label="Post text" style={{ minHeight: 110 }} value={kit.text} />
        <div className="row"><button className="n" onClick={() => copy(kit.text)}>Copy text</button><a href={kit.whatsapp} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a></div>
        {(kit.channels || []).map((c) => (c.link ? <p key={c.name}><a href={c.link} target="_blank" rel="noopener noreferrer">{c.name}</a></p> : <p key={c.name} className="hint">{c.name}</p>))}
      </div>
      <div className="grid g2">
        <div className="card">
          <h3>1. Find people in the portals</h3>
          <p className="hint">Open these in your own signed-in browser (or let Claude in Chrome do it in your session). Capture each good profile into this role; nothing is sent from here.</p>
          {searches.map((p) => (p.url ? <p key={p.label}><a href={p.url} target="_blank" rel="noopener noreferrer">{p.label}</a></p> : <p key={p.label} className="hint">{p.label}</p>))}
          <h4>Automation access</h4>
          <p className="hint">A browser agent posts captured profiles with an API key: <code>POST /api/roles/{role.id}/capture</code> with <code>{'{portal, profiles:[{name,title,headline,skills,location,years,profileUrl}]}'}</code>.</p>
          <button onClick={() => api('POST', '/apikey', {}).then((r) => setKey(r.apiKey + '  (shown once)')).catch((e) => setKey(e.message))}>Generate new API key</button>
          <p className="ok" style={{ wordBreak: 'break-all' }}>{key}</p>
        </div>
        <div className="card">
          <h3>2. Approve and send outreach{queue ? ` (${queue.sentToday}/${queue.cap} today)` : ''}</h3>
          {queue === null && <p className="err">Portal outreach and the sourcing copilot need a paid plan. <a href="/pricing" target="_blank" rel="noreferrer">See pricing</a></p>}
          <p className="hint">Drafts use only facts in the profile and include an opt-out line. Approve, send it in the portal (or let the agent), then mark it sent. The daily cap protects your portal accounts from restrictions.</p>
          {items.map((x) => (
            <div key={x.id} className="cc" style={{ cursor: 'default' }}>
              <span className="sc">{x.score}</span><b>{x.name}</b> <small>{x.source}</small> {/^https?:\/\//.test(x.profileUrl || '') && <a href={x.profileUrl} target="_blank" rel="noopener noreferrer">profile</a>}
              <p className="hint">{x.draft}</p>
              {x.approved
                ? <button className="p" onClick={() => act(() => api('POST', `/candidates/${x.id}/outreach-sent`, { portal: 'linkedin' }))}>Mark sent</button>
                : <button onClick={() => act(() => api('POST', `/candidates/${x.id}/approve-outreach`, {}))}>Approve</button>}
            </div>
          ))}
          {!items.length && <p className="hint">Queue is empty.</p>}
          <p className="err" role="alert">{error}</p>
        </div>
      </div>
    </>
  );
}
