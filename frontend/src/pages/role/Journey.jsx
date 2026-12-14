import { useState } from 'react';
import { api } from '../../api.js';

const TYPES = ['start', 'stage', 'assignment', 'end'];
// a stable key per row, so typing in a new stage does not lose focus when rows move
const withKeys = (stages) => stages.map((s) => ({ ...s, key: s.id || Math.random().toString(36).slice(2) }));

export default function Journey({ role, reload }) {
  const [stages, setStages] = useState(() => withKeys(role.journey));
  const [message, setMessage] = useState({ text: '', ok: false });

  const set = (i, fields) => setStages((old) => old.map((s, n) => (n === i ? { ...s, ...fields } : s)));
  const setText = (i, fields) => set(i, { message: { channels: ['email'], template: '', ...stages[i].message, ...fields } });
  const swap = (i, j) => setStages((old) => { const next = [...old]; [next[i], next[j]] = [next[j], next[i]]; return next; });
  const save = async () => {
    try {
      const updated = await api('PUT', '/roles/' + role.id, { journey: stages.map(({ key, ...s }) => s) });
      setStages(withKeys(updated.journey)); // new stages now have ids; saving again must keep them
      await reload();
      setMessage({ text: 'Journey saved', ok: true });
    } catch (e) { setMessage({ text: e.message, ok: false }); }
  };

  return (
    <>
      <p className="hint">The stages a candidate moves through. A message is recorded when someone enters a stage. "Auto-advance score" moves strong applicants there as soon as they apply. Words in {'{{ }}'} are filled in: name, role, company, link, stage.</p>
      {stages.map((s, i) => (
        <div key={s.key} className="card stage-card">
          <div className="row">
            <input aria-label="Stage name" value={s.name} onChange={(e) => set(i, { name: e.target.value })} />
            <select aria-label="Stage type" value={i === 0 ? 'start' : s.type} disabled={i === 0} onChange={(e) => set(i, { type: e.target.value })}>
              {TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <input aria-label="Auto-advance score" placeholder="auto-advance score" type="number" min="1" max="100" value={s.autoAdvanceMin || ''} onChange={(e) => set(i, { autoAdvanceMin: e.target.value })} />
            <button aria-label="Move up" disabled={i === 0} onClick={() => swap(i, i - 1)}>↑</button>
            <button aria-label="Move down" disabled={i === stages.length - 1} onClick={() => swap(i, i + 1)}>↓</button>
            <button className="d" disabled={stages.length <= 2} onClick={() => setStages((old) => old.filter((_, n) => n !== i))}>Remove</button>
          </div>
          <label htmlFor={'msg' + s.key}>Message sent when a candidate enters this stage</label>
          <textarea id={'msg' + s.key} rows={3} value={s.message?.template || ''} onChange={(e) => setText(i, { template: e.target.value })} />
          <div className="row">
            {[['email', 'Email'], ['whatsapp', 'WhatsApp']].map(([channel, label]) => (
              <label key={channel} className="check">
                <input type="checkbox" checked={!!s.message?.channels?.includes(channel)} onChange={(e) => {
                  const others = (s.message?.channels || []).filter((x) => x !== channel);
                  setText(i, { channels: e.target.checked ? [...others, channel] : others });
                }} /> {label}
              </label>
            ))}
          </div>
        </div>
      ))}
      <div className="sticky-bar">
        <p className={message.ok ? 'ok' : 'err'} role="alert">{message.text}</p>
        <button onClick={() => setStages((old) => [...old, ...withKeys([{ name: 'New stage', type: 'stage' }])])}>+ Add stage</button>
        <button className="p" onClick={save}>Save journey</button>
      </div>
    </>
  );
}
