// The sourcing agent: sources, the goal and its runs.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';

export default function Sourcing({ role, reload }) {
  const [github, setGithub] = useState(() => role.sources.find((s) => s.type === 'github') || { type: 'github', enabled: false, token: '' });
  const [feeds, setFeeds] = useState(() => role.sources.filter((s) => s.type === 'feed'));
  const [agent, setAgent] = useState(role.agent);
  const [runs, setRuns] = useState(null);
  const loadRuns = useCallback(() => api('GET', `/roles/${role.id}/runs`).then(setRuns).catch(() => {}), [role.id]);
  useEffect(() => { loadRuns(); }, [loadRuns]);
  const running = runs?.some((r) => r.status === 'running');
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(loadRuns, 2000);
    return () => { clearInterval(timer); reload(); };
  }, [running, loadRuns, reload]);

  const feed = (i, fields) => setFeeds(feeds.map((f, n) => (n === i ? { ...f, ...fields } : f)));
  const save = () => api('PUT', '/roles/' + role.id, {
    sources: [{ type: 'github', enabled: github.enabled, token: github.token || '' }, ...feeds.filter((f) => f.url).map((f) => ({ type: 'feed', name: f.name || 'feed', url: f.url, bearer: f.bearer || '', enabled: true }))],
    agent,
  });
  const goal = (key, label) => <div><label htmlFor={key}>{label}</label><input id={key} value={agent[key]} onChange={(e) => setAgent({ ...agent, [key]: e.target.value })} /></div>;
  return (
    <div className="grid g2">
      <div className="card">
        <h2>Sources</h2>
        <div className="note"><span>Agents search only sources you are entitled to use. Naukri, LinkedIn Recruiter, Indeed and similar portals do not offer open candidate search: use your licensed export or partner API through a JSON feed below. Scraping them breaks their terms, so it is not built in.</span></div>
        <label className="check"><input type="checkbox" checked={github.enabled} onChange={(e) => setGithub({ ...github, enabled: e.target.checked })} /> GitHub public profiles (tech roles, uses must-have skills and first location)</label>
        <label htmlFor="ght">GitHub token (optional, raises rate limit)</label>
        <input id="ght" value={github.token || ''} onChange={(e) => setGithub({ ...github, token: e.target.value })} />
        <h4>JSON feeds (partner / ATS / portal API)</h4>
        {feeds.map((f, i) => (
          <div key={i} className="card grid" style={{ gap: 8 }}>
            <input aria-label="Feed name" placeholder="name" value={f.name || ''} onChange={(e) => feed(i, { name: e.target.value })} />
            <input aria-label="Feed address" placeholder="https://partner.example/api/candidates" value={f.url || ''} onChange={(e) => feed(i, { url: e.target.value })} />
            <input aria-label="Feed token" placeholder="bearer token (optional)" value={f.bearer || ''} onChange={(e) => feed(i, { bearer: e.target.value })} />
          </div>
        ))}
        <button onClick={() => setFeeds([...feeds, { type: 'feed', name: '', url: '', bearer: '' }])}>+ Add feed</button>
        <h4>Agent goal</h4>
        <div className="row">{goal('target', 'Target qualified')}{goal('minScore', 'Min score')}{goal('maxRounds', 'Max rounds')}</div>
        <div className="row">
          <button onClick={() => save().then(reload).catch((e) => window.alert(e.message))}>Save sources</button>
          <button className="p" onClick={async () => { try { await save(); await api('POST', `/roles/${role.id}/agent`, {}); await loadRuns(); } catch (e) { window.alert(e.message); } }}>Run agent until target is found</button>
        </div>
        <p className="hint">Sourced profiles land in the first stage marked "needs approval". Nobody is messaged until you approve outreach.</p>
      </div>
      <div className="card">
        <h2>Agent runs</h2>
        {runs === null && <p className="hint">…</p>}
        {runs?.map((r) => (
          <div key={r.id} className="hint">
            <p><b>{r.status}</b> · {r.found} new profiles {r.status === 'running' && <button onClick={() => api('POST', `/runs/${r.id}/cancel`, {})}>Stop</button>}</p>
            <div className="log">{r.log.join('\n')}</div>
          </div>
        ))}
        {runs?.length === 0 && <div className="blank"><h3>No runs yet</h3><p>When you run the sourcing agent, its progress and the profiles it finds appear here.</p></div>}
      </div>
    </div>
  );
}
