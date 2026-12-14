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
      {list.map((r) => (
        <div key={r.id} className="card role-row" onClick={() => go('role', r.id)}>
          <div className="role-main">
            <h3>{r.title}</h3>
            <div className="role-meta">
              {r.form.locations && <span><Icon name="pin" />{r.form.locations}</span>}
              {r.form.headcount && <span><Icon name="people" />{r.form.headcount} opening{r.form.headcount === '1' ? '' : 's'}</span>}
              <span className={'pill ' + (r.status === 'open' ? 'active' : '')}>{r.status === 'open' ? 'Active' : 'Closed'}</span>
            </div>
          </div>
          <div className={'role-num ' + (r.stats.applications ? 'hot' : '')}><b>{r.stats.applications}</b><span>Applied</span></div>
          <div className="role-num"><b>{r.stats.fits}</b><span>Verified fit</span></div>
          <div className="role-num"><b>{r.stats.sourced}</b><span>Sourced</span></div>
          <button type="button">Open →</button>
        </div>
      ))}
      {!list.length && roles.length > 0 && <div className="empty">No roles match.</div>}
      <button className="add-tile" onClick={() => go('role')}>+ {roles.length ? 'Add another role to start hiring candidates' : 'Create your first role from the hiring-manager form'}</button>
    </>
  );
}
