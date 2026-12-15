// The job as a job seeker sees it: the same details the job post carries (app/post.py), without the application form.
// Salary, office address, hiring manager and scoring rules are never shown (ADR-0008, ADR-0015).
import { useEffect, useRef } from 'react';

const list = (value) => String(value || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
const lines = (value) => String(value || '').split('\n').map((s) => s.trim()).filter(Boolean);
const NEW_ROLE_STAGES = ['Applied', 'Shortlisted', 'Assignment', 'Interview', 'Offer'].map((name) => ({ name }));

function experience(min, max) {
  const low = Number(min) || 0;
  const high = Number(max) || 0;
  if (high) return `${low} to ${high} years`;
  return low ? `${low}+ years` : '';
}

function Items({ title, items }) {
  if (!items.length) return null;
  return <><h3>{title}</h3><ul>{items.map((x) => <li key={x}>{x}</li>)}</ul></>;
}

export default function RolePreview({ values, companyName, journey = NEW_ROLE_STAGES, close }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  const hidden = !!values.publicName; // a confidential employer also leaves the skills out
  const company = values.publicName || values.onBehalfOf || companyName;
  const openings = Number(values.headcount) || 0;
  const glance = [
    ['Company', company], ['Openings', openings || ''], ['Experience', experience(values.minYears, values.maxYears)],
    ['Location', list(values.locations).join(', ')], ['Work mode', values.workMode],
  ].filter(([, v]) => v);
  const stages = journey.map((s) => (s.name === 'Applied' ? 'Application' : s.name)).filter((n) => !/hired|not moving|reject/i.test(n));
  return (
    <dialog ref={dialog} className="preview" onClose={close}>
      <div className="preview-top">
        <div><b>Preview</b><div className="hint">What a job seeker sees. Salary and scoring rules stay private.</div></div>
        <button type="button" onClick={() => dialog.current.close()}>Close preview</button>
      </div>
      <article className="preview-job">
        <h2>{values.title?.trim() || '(no job title yet)'}</h2>
        <p className="hint">{[company, list(values.locations).join(', '), values.workMode].filter(Boolean).join(' · ')}</p>
        <h3>Role at a glance</h3>
        <ul>{glance.map(([label, value]) => <li key={label}><b>{label}:</b> {value}</li>)}</ul>
        <h3>About the role</h3>
        {values.description?.trim() ? <pre>{values.description}</pre> : <p className="hint">No description yet.</p>}
        <Items title="Must-have skills" items={hidden ? [] : list(values.mustHave)} />
        <Items title="Good to have" items={hidden ? [] : list(values.niceToHave)} />
        <Items title="Mandatory requirements" items={lines(values.hardRequirements).map((l) => l.split('|').map((s) => s.trim()).filter(Boolean).join(' or '))} />
        <Items title="Our hiring process" items={stages.length > 1 ? stages : []} />
      </article>
    </dialog>
  );
}
