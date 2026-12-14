import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Icon } from '../../ui.jsx';

function Question({ q, reload, fail }) {
  const [answer, setAnswer] = useState(q.a || '');
  const [shared, setShared] = useState(q.public !== false);
  const send = async (body) => {
    try { await api('POST', '/questions/' + q.id, body); await reload(); } catch (e) { fail(e.message); }
  };
  return (
    <div className={'card qa-item ' + q.status}>
      <div className="row" style={{ justifyContent: 'space-between' }}><b>{q.q}</b><span className="hint">{q.name}{q.score != null && ` · score ${q.score}`} · {new Date(q.ts).toLocaleString()}</span></div>
      <textarea aria-label="Your answer" rows={3} placeholder="Your answer" value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <div className="row" style={{ marginTop: 10 }}>
        <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Show to all applicants (FAQ)</label>
        <span style={{ flex: 1 }} />
        {q.status === 'answered' && <span className="pill v-fit n">answered</span>}
        <button className="n" onClick={() => window.confirm('Hide this question? It will not be answered or shown.') && send({ hide: true })}>Hide</button>
        <button className="p n" onClick={() => send({ answer, public: shared })}>{q.status === 'answered' ? 'Update answer' : 'Answer'}</button>
      </div>
    </div>
  );
}

export default function Questions({ roleId }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('GET', `/roles/${roleId}/questions`).then(setList).catch((e) => setError(e.message)), [roleId]);
  useEffect(() => { load(); }, [load]);
  if (!list) return <p className="hint">{error || 'Loading…'}</p>;
  return (
    <>
      <div className="card">
        <h2>Questions from applicants <span className="count">{list.filter((q) => q.status === 'open').length}</span></h2>
        <div className="note"><Icon name="info" /><span>Applicants ask these on their application page. Answer once: the person who asked gets an email, and public answers show to everyone who applied for this role and on the apply page. Each new question also comes to the hiring desk on WhatsApp.</span></div>
        {!list.length && <div className="blank"><h3>No applicant questions yet</h3><p>Applicants see an "Ask" box on their application page.</p></div>}
      </div>
      {list.map((q) => <Question key={q.id} q={q} reload={load} fail={setError} />)}
      <p className="err" role="alert">{error}</p>
    </>
  );
}
