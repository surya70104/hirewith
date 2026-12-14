import { SrcPill, VPill, visible } from './common.jsx';

export default function Pipeline({ role, people, view, review }) {
  const shown = visible(people, view, role.journey);
  return (
    <>
      <p className="hint">Showing {shown.length} candidate{shown.length === 1 ? '' : 's'} (same filters as the Candidates list{view.hideNotFit ? ', not-a-fit hidden' : ''}). Click a card to open it.</p>
      <div className="board">
        {role.journey.map((s) => {
          const column = shown.filter((c) => c.stageId === s.id);
          return (
            <div key={s.id} className="col">
              <h4>{s.name} <span className="count">{column.length}</span></h4>
              {column.map((c) => (
                <div key={c.id} className="cc" onClick={() => review(c.id)}>
                  <div className="cc-top"><span className="avatar">{(c.name || '?').trim().charAt(0)}</span><span className="sc">{c.score}</span></div>
                  <b>{c.name}</b>
                  <div className="hd clamp2">{c.headline || c.title}</div>
                  <div className="cc-pills"><SrcPill c={c} /><VPill c={c} /></div>
                </div>
              ))}
              {!column.length && <div className="none">No candidates</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}
