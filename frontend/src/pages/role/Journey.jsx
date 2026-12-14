import { useState } from 'react';
import { api } from '../../api.js';

const TYPES = ['start', 'stage', 'assignment', 'end'];
// a stable key per row, so typing in a new stage does not lose focus when rows move
const withKeys = (stages) => stages.map((s) => ({ ...s, key: s.id || Math.random().toString(36).slice(2) }));

export default function Journey({ role, reload }) {
  const [stages, setStages] = useState(() => withKeys(role.journey));
  const [message, setMessage] = useState({ text: '', ok: false });

  const set = (i, fields) => setStages((old) => old.map((s, n) => (n === i ? { ...s, ...fields } : s)));
  const setText = (i, fields) => set(i, { message: { channels: [], template: '', ...stages[i].message, ...fields } });
  const up = (i) => setStages((old) => { const next = [...old]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; return next; });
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
      <div className="row" style={{ marginBottom: 16, alignItems: 'flex-start' }}>
        <p className="page-intro" style={{ margin: 0 }}>Define your hiring journey. "assignment" stages send the form-based assignment link. "auto-advance score": applicants scoring at or above it skip ahead to that stage. Messages only go to candidates who consented or whom you approved.</p>
        <button className="n" onClick={() => setStages((old) => [...old, ...withKeys([{ name: 'New stage', type: 'stage' }])])}>+ Add stage</button>
      </div>
      <div className="timeline">
        {stages.map((s, i) => (
          <div key={s.key} className="card stage-card">
            <div className="row">
              <input data-k="name" aria-label="Stage name" value={s.name} onChange={(e) => set(i, { name: e.target.value })} />
              <select aria-label="Stage type" value={s.type} onChange={(e) => set(i, { type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
              <input className="n" style={{ width: 180 }} placeholder="auto-advance score" aria-label="Auto-advance score" value={s.autoAdvanceMin || ''} onChange={(e) => set(i, { autoAdvanceMin: e.target.value })} />
              <button className="n" title="Move up" onClick={() => i > 0 && up(i)}>↑</button>
              <button className="n d" title="Remove stage" onClick={() => stages.length > 2 && setStages((old) => old.filter((_, n) => n !== i))}>✕</button>
            </div>
            <label htmlFor={'msg' + s.key}>Message sent when a candidate enters this stage (vars: {'{{name}} {{role}} {{company}} {{link}} {{stage}}'})</label>
            <textarea id={'msg' + s.key} value={s.message?.template || ''} onChange={(e) => setText(i, { template: e.target.value })} />
            <div className="row" style={{ justifyContent: 'flex-start', marginTop: 8 }}>
              {[['email', 'Email'], ['whatsapp', 'WhatsApp']].map(([channel, label]) => (
                <label key={channel} className="check n" style={{ margin: 0 }}>
                  <input type="checkbox" checked={!!s.message?.channels?.includes(channel)} onChange={(e) => {
                    const others = (s.message?.channels || []).filter((x) => x !== channel);
                    setText(i, { channels: e.target.checked ? [...others, channel] : others });
                  }} /> {label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="sticky-bar">
        <p className={message.ok ? 'ok' : 'err'} role="alert">{message.text}</p>
        <button className="p" onClick={save}>Save journey</button>
      </div>
    </>
  );
}
