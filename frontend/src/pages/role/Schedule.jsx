import { useState } from 'react';
import { api } from '../../api.js';

const when = (at) => (at ? new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'time to be confirmed');

// A candidate's interviews, inside their details.
export default function Schedule({ c, reload }) {
  const [form, setForm] = useState({ at: '', mode: 'online', link: '', interviewer: '' });
  const [error, setError] = useState('');
  const base = `/candidates/${c.id}/interviews`;
  const run = async (action) => {
    setError('');
    try { await action(); await reload(); } catch (e) { setError(e.message); }
  };
  const save = () => run(async () => {
    await api('POST', base, { ...form, at: form.at ? new Date(form.at).toISOString() : '' });
    setForm({ at: '', mode: 'online', link: '', interviewer: '' });
  });
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  return (
    <>
      <h4>Interviews</h4>
      {(c.interviews || []).map((iv) => (
        <div key={iv.id} className="row">
          <span>{when(iv.at)} · {iv.mode} · {iv.status}{iv.rating ? ` · ${iv.rating}/5` : ''}</span>
          <span className="grow" />
          <button onClick={() => window.confirm('Delete this interview?') && run(() => api('DELETE', `${base}/${iv.id}`))}>Delete</button>
        </div>
      ))}
      <div className="row">
        <input type="datetime-local" aria-label="Date and time" {...bind('at')} />
        <select aria-label="Mode" {...bind('mode')}><option value="online">online</option><option value="in-person">in-person</option></select>
        <input aria-label="Meeting link" placeholder="Meeting link (https://…)" {...bind('link')} />
        <input aria-label="Interviewer" placeholder="Interviewer" {...bind('interviewer')} />
        <button onClick={save}>Save interview</button>
      </div>
      <p className="err" role="alert">{error}</p>
    </>
  );
}
