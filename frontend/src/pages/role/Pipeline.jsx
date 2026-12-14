import { useState } from 'react';
import { api } from '../../api.js';

export default function Pipeline({ people, journey, reload, show }) {
  const [error, setError] = useState('');
  const move = async (id, stageId) => {
    setError('');
    try { await api('POST', `/candidates/${id}/move`, { stageId }); await reload(); } catch (e) { setError(e.message); }
  };
  return (
    <>
      <p className="hint">Change a person's stage with the list on their card. The stage's message is written to Messages.</p>
      <p className="err" role="alert">{error}</p>
      <div className="board">
        {journey.map((s) => {
          const column = people.filter((c) => c.stageId === s.id);
          return (
            <div key={s.id} className="col">
              <h4>{s.name} <span className="count">{column.length}</span></h4>
              {column.map((c) => (
                <div key={c.id} className="cc">
                  <div className="cc-top"><span className="avatar">{c.name.trim().charAt(0)}</span><span className="sc">{c.score}</span></div>
                  <button className="link" onClick={() => show(c.id)}>{c.name}</button>
                  <select aria-label={'Stage of ' + c.name} value={c.stageId} onChange={(e) => move(c.id, e.target.value)}>
                    {journey.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
