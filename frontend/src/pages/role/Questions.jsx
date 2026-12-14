import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';

function Question({ q, reload }) {
  const [answer, setAnswer] = useState(q.a || '');
  const [shared, setShared] = useState(q.public !== false);
  const [error, setError] = useState('');
  const send = async (body) => {
    setError('');
    try { await api('POST', '/questions/' + q.id, body); await reload(); } catch (e) { setError(e.message); }
  };
  return (
    <div className="card">
      <div className="row"><b>{q.q}</b><span className="grow" /><span className="hint">{q.name}{q.score != null && ` · score ${q.score}`}</span></div>
      <textarea aria-label="Your answer" rows={3} placeholder="Your answer" value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <div className="row">
        <label className="check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Show to all applicants (FAQ)</label>
        <span className="grow" />
        {q.status === 'answered' && <span className="pill v-fit">answered</span>}
        <button onClick={() => window.confirm('Hide this question? It will not be answered or shown.') && send({ hide: true })}>Hide</button>
        <button className="p" onClick={() => send({ answer, public: shared })}>{q.status === 'answered' ? 'Update answer' : 'Answer'}</button>
      </div>
      <p className="err" role="alert">{error}</p>
    </div>
  );
}

export default function Questions({ roleId }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('GET', `/roles/${roleId}/questions`).then(setList).catch((e) => setError(e.message)), [roleId]);
  useEffect(() => { load(); }, [load]);
  if (!list) return <p className="err">{error}</p>;
  if (!list.length) return <div className="card blank"><h3>No questions yet.</h3><p>Applicants ask them on their own page.</p></div>;
  return list.map((q) => <Question key={q.id} q={q} reload={load} />);
}
