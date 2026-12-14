import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Icon, PageHeader } from '../ui.jsx';

export default function Roles({ go }) {
  const [roles, setRoles] = useState(null);
  const [error, setError] = useState('');
  const [show, setShow] = useState('all');
  const [query, setQuery] = useState('');
  useEffect(() => { api('GET', '/roles').then(setRoles).catch((e) => setError(e.message)); }, []);

  if (error) return <p className="err">{error}</p>;
  if (!roles) return null;
  const open = roles.filter((r) => r.status === 'open').length;
  const list = roles.filter((r) => (show === 'all' || (show === 'open') === (r.status === 'open'))
    && `${r.title} ${r.form.locations || ''}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <>
      <PageHeader crumbs={<b>Roles</b>} title="Roles">
        <input type="search" placeholder="Search roles..." aria-label="Search roles" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="p" onClick={() => go('role')}>+ New role</button>
      </PageHeader>
      <div className="list-tools">
        <div className="segc">
          {[['all', 'All roles', roles.length], ['open', 'Open', open], ['closed', 'Closed', roles.length - open]].map(([key, label, n]) => (
            <button key={key} className={show === key ? 'on' : ''} onClick={() => setShow(key)}>{label} ({n})</button>
          ))}
        </div>
      </div>
      {list.map((r) => {
        const s = r.stats || {};
        return (
          <div key={r.id} className="card role-row" onClick={() => go('role', r.id)}>
            <div className="role-main">
              <h3>{r.title}
                {s.newToday > 0 && <span className="badge">{s.newToday} new</span>}
                {s.waiting > 0 && <span className="badge warn" title="Applied more than 3 days ago and still in the first stage. Move them on or send a polite no.">{s.waiting} waiting 3+ days</span>}
              </h3>
              <div className="role-meta">
                {r.form.locations && <span><Icon name="pin" />{r.form.locations}</span>}
                {r.form.headcount && <span><Icon name="people" />{r.form.headcount} opening{r.form.headcount === '1' ? '' : 's'}</span>}
                <span className={'pill ' + (r.status === 'open' ? 'active' : '')}>{r.status === 'open' ? 'Active' : 'Closed'}</span>
              </div>
            </div>
            <div className={'role-num ' + (s.applications ? 'hot' : '')}><b>{s.applications || 0}</b><span>Applied</span></div>
            <div className="role-num"><b>{s.fits || 0}</b><span>Verified fit</span></div>
            <div className="role-num"><b>{s.sourced || 0}</b><span>Sourced</span></div>
            <button type="button">View candidates →</button>
          </div>
        );
      })}
      {!list.length && roles.length > 0 && <div className="empty">No roles match.</div>}
      <button className="add-tile" onClick={() => go('role')}>+ {roles.length ? 'Add another role to start hiring candidates' : 'Create your first role from the hiring-manager form'}</button>
    </>
  );
}
