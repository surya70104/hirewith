import { useState } from 'react';
import { api } from '../../api.js';

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}
const objects = (rows, lower) => {
  const heads = rows[0].map((h) => (lower ? h.trim().toLowerCase() : h.trim()));
  return rows.slice(1).filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(heads.map((h, i) => [h, r[i] || ''])));
};

export function Import({ role, reload }) {
  const [csv, setCsv] = useState('');
  const [linked, setLinked] = useState('');
  const [consent, setConsent] = useState(false);
  const [first, setFirst] = useState({ text: '', ok: true });
  const [second, setSecond] = useState({ text: '', ok: true });
  const run = async (set, text, lower, send) => {
    const rows = parseCsv(text);
    if (rows.length < 2) return set({ text: 'Need a header and at least one row', ok: false });
    try { set({ text: await send(objects(rows, lower)), ok: true }); await reload(); } catch (e) { set({ text: e.message, ok: false }); }
  };
  return (
    <div className="grid g2">
      <div className="card">
        <h2>Import candidates</h2>
        <p className="hint">Paste CSV with a header row. Columns: name,email,phone,title,skills,years,location,text. Skills separated by ; or ,</p>
        <textarea aria-label="Candidates CSV" style={{ minHeight: 160 }} placeholder={'name,email,phone,title,skills,years,location\nAsha Rao,asha@example.com,+919800000000,Product Manager,"roadmaps, SQL",6,Hyderabad'} value={csv} onChange={(e) => setCsv(e.target.value)} />
        <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> These people have agreed to be contacted by us about this role (or I have another lawful basis). Leave unticked to review and approve each one first.</label>
        <p className={first.ok ? 'ok' : 'err'} role="status">{first.text}</p>
        <button className="p" onClick={() => run(setFirst, csv, true, async (candidates) => { const r = await api('POST', `/roles/${role.id}/import`, { candidates, consent }); return `Added ${r.added}, duplicates skipped ${r.duplicates}`; })}>Import</button>
      </div>
      <div className="card">
        <h2>LinkedIn applicants</h2>
        <p className="hint">For people who applied to this role's LinkedIn job post with Easy Apply. Paste the applicant export from LinkedIn (CSV, LinkedIn's own column names such as First Name, Last Name, Email Address, Phone Number, Headline, Location, Profile URL are understood). They join the journey as applicants and get its Applied message. Better still: set the LinkedIn post to send applicants to <code>{window.location.origin}/apply/{role.slug}?src=linkedin</code> and they arrive here on their own.</p>
        <textarea aria-label="LinkedIn export" style={{ minHeight: 140 }} placeholder="First Name,Last Name,Email Address,Phone Number,Headline,Location,Profile URL" value={linked} onChange={(e) => setLinked(e.target.value)} />
        <p className={second.ok ? 'ok' : 'err'} role="status">{second.text}</p>
        <button className="p" onClick={() => run(setSecond, linked.trim(), false, async (applicants) => { const r = await api('POST', `/roles/${role.id}/linkedin-applicants`, { applicants }); return `Added ${r.added.length}, skipped ${r.duplicates.length}`; })}>Import LinkedIn applicants</button>
        <p className="hint">Browser agent: <code>POST /api/roles/{role.id}/linkedin-applicants</code> with <code>{'{applicants:[{name,email,phone,headline,location,profileUrl,screening}]}'}</code> and the API key from Outreach.</p>
      </div>
    </div>
  );
}

const KIND = { search: 'Search', research: 'Research', capture: 'Capture', note: 'Note', post: 'Posted' };

export function Activity({ activity, people }) {
  const bySource = {};
  people.forEach((c) => { bySource[c.source] = (bySource[c.source] || 0) + 1; });
  return (
    <div className="li-layout">
      <div className="card">
        <h2>Sourcing and research log</h2>
        <p className="hint">Everything the agent or your team did for this role: searches, what was found, and what was learned.</p>
        {activity.map((a) => (
          <div key={a.id} className="pf">
            <span className="pill">{KIND[a.kind] || a.kind}</span>
            <div className="grow">
              <b>{a.title}</b>{a.portal && <span className="hint"> on {a.portal}</span>}<br />
              <span className="hint">{new Date(a.ts).toLocaleString()}{a.viewed ? ` · ${a.viewed} profiles viewed` : ''}{a.captured ? ` · ${a.captured} captured` : ''}</span>
              <div>{a.detail}</div>
              {a.url && <a href={a.url} target="_blank" rel="noopener noreferrer" className="hint">open</a>}
            </div>
          </div>
        ))}
        {!activity.length && <div className="blank"><h3>Nothing logged yet.</h3></div>}
      </div>
      <div>
        <div className="card">
          <h3>Pipeline by source</h3>
          {Object.entries(bySource).map(([source, n]) => (
            <div key={source} className="pf"><b>{source}</b><div className="scbar li-q" style={{ width: '45%', margin: 0 }}><span style={{ width: Math.round((n / people.length) * 100) + '%', display: 'block', height: '100%', background: 'var(--blue)' }} /></div><span className="count">{n}</span></div>
          ))}
          {!people.length && <p className="hint">No candidates yet.</p>}
        </div>
        <div className="card"><h3>Pricing logic used</h3><p className="hint">Free plan to prove value, pay per hire (Rs 4,999) for contract hiring, flat plans for volume. A recruiter agency commonly charges about 8.33% of annual CTC per hire.</p></div>
      </div>
    </div>
  );
}
