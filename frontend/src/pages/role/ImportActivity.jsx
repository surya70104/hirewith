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
const asObjects = (text, lower) => {
  const rows = parseCsv(text.trim());
  if (rows.length < 2) throw new Error('Need a header row and at least one person.');
  const heads = rows[0].map((h) => (lower ? h.trim().toLowerCase() : h.trim()));
  return rows.slice(1).filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(heads.map((h, i) => [h, r[i] || ''])));
};

export function Import({ roleId, reload }) {
  const [csv, setCsv] = useState('');
  const [linked, setLinked] = useState('');
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState({});
  const run = async (kind, action) => {
    try { setMessage({ [kind]: await action() }); await reload(); } catch (e) { setMessage({ [kind]: e.message }); }
  };
  return (
    <>
      <div className="card">
        <h2>Import candidates</h2>
        <p className="hint">Paste CSV with a header row: name,email,phone,title,skills,years,location,text</p>
        <textarea aria-label="Candidates CSV" rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} />
        <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> These people have agreed to be contacted by us about this role. Leave unticked to approve each one first.</label>
        <p role="status">{message.csv}</p>
        <button className="p" onClick={() => run('csv', async () => { const r = await api('POST', `/roles/${roleId}/import`, { candidates: asObjects(csv, true), consent }); return `Added ${r.added}, duplicates skipped ${r.duplicates}`; })}>Import</button>
      </div>
      <div className="card">
        <h2>LinkedIn applicants</h2>
        <p className="hint">Paste LinkedIn's applicant export (First Name, Last Name, Email Address, Phone Number, Headline, Location, Profile URL).</p>
        <textarea aria-label="LinkedIn export" rows={6} value={linked} onChange={(e) => setLinked(e.target.value)} />
        <p role="status">{message.linked}</p>
        <button className="p" onClick={() => run('linked', async () => { const r = await api('POST', `/roles/${roleId}/linkedin-applicants`, { applicants: asObjects(linked, false) }); return `Added ${r.added.length}, skipped ${r.duplicates.length}`; })}>Import applicants</button>
      </div>
    </>
  );
}

export function Activity({ activity, people }) {
  const bySource = {};
  people.forEach((c) => { bySource[c.source] = (bySource[c.source] || 0) + 1; });
  return (
    <>
      <div className="card">
        <h3>Where candidates came from</h3>
        {!people.length && <p className="hint">No candidates yet.</p>}
        {Object.entries(bySource).map(([source, n]) => <p key={source}><b>{source}</b>: {n}</p>)}
      </div>
      <div className="card">
        <h3>Log</h3>
        {!activity.length && <p className="hint">Nothing logged yet.</p>}
        {activity.map((a) => (
          <div key={a.id} className="pf">
            <span className="pill">{a.kind}</span>
            <div className="grow"><b>{a.title}</b> <span className="hint">{a.portal}</span><div className="hint">{new Date(a.ts).toLocaleString()}</div>{a.detail}</div>
            {a.url && <a href={a.url} target="_blank" rel="noopener noreferrer">open</a>}
          </div>
        ))}
      </div>
    </>
  );
}
