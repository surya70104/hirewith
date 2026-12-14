import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';

export default function Sourcing({ roleId, reload }) {
  const [links, setLinks] = useState([]);
  const [setup, setSetup] = useState(null);
  const [queue, setQueue] = useState(null);
  const [error, setError] = useState('');
  const [upgrade, setUpgrade] = useState('');
  const [key, setKey] = useState('');

  const loadQueue = useCallback(() => api('GET', '/outreach').then(setQueue).catch((e) => setUpgrade(e.message)), []);
  const loadSetup = useCallback(() => api('GET', `/roles/${roleId}/sourcing`).then(setSetup).catch((e) => setError(e.message)), [roleId]);
  useEffect(() => {
    api('GET', `/roles/${roleId}/portals`).then(setLinks).catch((e) => setError(e.message));
    loadSetup();
    loadQueue();
  }, [roleId, loadSetup, loadQueue]);

  const running = setup?.runs.some((r) => r.status === 'running');
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(async () => { await loadSetup(); await reload(); await loadQueue(); }, 3000);
    return () => clearInterval(timer);
  }, [running, loadSetup, reload, loadQueue]);

  if (!setup) return <p className="err">{error}</p>;
  const run = async (action) => {
    setError('');
    try { await action(); } catch (e) { setError(e.message); }
  };
  const github = setup.sources.find((s) => s.type === 'github') || { type: 'github', enabled: false, token: '' };
  const feeds = setup.sources.filter((s) => s.type === 'feed');
  const sources = (gh, list) => setSetup({ ...setup, sources: [gh, ...list] });
  const setFeed = (i, fields) => sources(github, feeds.map((f, n) => (n === i ? { ...f, ...fields } : f)));
  const save = () => run(async () => {
    const reply = await api('PUT', `/roles/${roleId}/sourcing`, { sources: setup.sources, agent: setup.agent });
    setSetup({ ...setup, ...reply });
  });
  const start = () => run(async () => { await api('POST', `/roles/${roleId}/agent`, {}); await loadSetup(); });
  const act = (action) => run(async () => { await action(); await loadQueue(); await reload(); });
  const waiting = (queue?.items || []).filter((i) => i.roleId === roleId);

  return (
    <>
      <p className="err" role="alert">{error}</p>
      <div className="card">
        <h2>Searches to run yourself</h2>
        <p className="hint">Best first. Each opens in your own signed-in session.</p>
        {links.map((l) => <p key={l.label}><a href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a></p>)}
      </div>
      {upgrade && <div className="note amber">{upgrade}</div>}
      {queue && (
        <div className="card">
          <h2>Approval queue <span className="count">{waiting.length}</span></h2>
          <p className="hint">Nobody you found is contacted until you approve. Sent today: {queue.sentToday}/{queue.cap}.</p>
          {waiting.map((i) => (
            <div key={i.id} className="pf">
              <div className="grow"><b>{i.name}</b> <span className="hint">score {i.score} · {i.source}</span><pre className="intro">{i.draft}</pre></div>
              {i.profileUrl && <a className="btn" href={i.profileUrl} target="_blank" rel="noopener noreferrer">Profile</a>}
              <button onClick={() => navigator.clipboard.writeText(i.draft).catch(() => setError('Could not copy.'))}>Copy</button>
              {!i.approved && <button className="p" onClick={() => act(() => api('POST', `/candidates/${i.id}/approve-outreach`, {}))}>Approve</button>}
              {i.approved && <button className="p" onClick={() => act(() => api('POST', `/candidates/${i.id}/outreach-sent`, {}))}>I sent it</button>}
            </div>
          ))}
        </div>
      )}
      <div className="card">
        <h2>Sourcing agent</h2>
        <p className="hint">Searches only sources you are entitled to use: GitHub's public profiles, or your own partner or portal feed. No scraping.</p>
        <label className="check"><input type="checkbox" checked={github.enabled} onChange={(e) => sources({ ...github, enabled: e.target.checked }, feeds)} /> GitHub public profiles (technical roles)</label>
        <label htmlFor="ght">GitHub token (optional)</label>
        <input id="ght" value={github.token || ''} onChange={(e) => sources({ ...github, token: e.target.value }, feeds)} />
        {feeds.map((f, i) => (
          <div key={i} className="row">
            <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => setFeed(i, { enabled: e.target.checked })} /> On</label>
            <input aria-label="Feed name" placeholder="Name" value={f.name} onChange={(e) => setFeed(i, { name: e.target.value })} />
            <input aria-label="Feed address" placeholder="https://…" value={f.url} onChange={(e) => setFeed(i, { url: e.target.value })} />
            <input aria-label="Feed key" placeholder="Key (optional)" value={f.bearer || ''} onChange={(e) => setFeed(i, { bearer: e.target.value })} />
            <button onClick={() => sources(github, feeds.filter((_, n) => n !== i))}>Remove</button>
          </div>
        ))}
        <button onClick={() => sources(github, [...feeds, { type: 'feed', name: '', url: '', bearer: '', enabled: true }])}>+ Add feed</button>
        <div className="row">
          {[['target', 'Target qualified'], ['minScore', 'Min score'], ['maxRounds', 'Max rounds']].map(([k, label]) => (
            <label key={k}>{label}<input type="number" min="1" value={setup.agent[k]} onChange={(e) => setSetup({ ...setup, agent: { ...setup.agent, [k]: e.target.value } })} /></label>
          ))}
        </div>
        <div className="row">
          <button onClick={save}>Save sources</button>
          <button className="p" onClick={start} disabled={running}>{running ? 'Running…' : 'Run agent until target is found'}</button>
        </div>
        {setup.runs.map((r) => (
          <details key={r.id} className="faq" open={r.status === 'running'}>
            <summary>{new Date(r.startedAt).toLocaleString()} · {r.status} · {r.found} found</summary>
            <pre className="intro">{r.log.join('\n')}</pre>
            {r.status === 'running' && <button onClick={() => run(() => api('POST', `/runs/${r.id}/cancel`, {}))}>Stop</button>}
          </details>
        ))}
      </div>
      <div className="card">
        <h3>Browser agent key</h3>
        <p className="hint">For a tool that adds profiles for you. Making a new key stops the old one.</p>
        <button onClick={() => window.confirm('Make a new key? Any old key stops working.') && run(async () => setKey((await api('POST', '/apikey', {})).apiKey))}>Generate new API key</button>
        {key && <p><code>{key}</code> (shown once)</p>}
      </div>
    </>
  );
}
