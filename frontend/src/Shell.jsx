import { Icon } from './ui.jsx';

const NAV = [['roles', 'Roles'], ['calendar', 'Calendar'], ['interviews', 'Interviews'], ['settings', 'Messaging settings'], ['account', 'Account'], ['pricing', 'Pricing']];

export default function Shell({ me, view, go, signOut }) {
  const { company, usage } = me;
  const current = view === 'role' ? 'roles' : view;
  const filled = Math.min(100, Math.max(2, Math.round((usage.used.candidates / (usage.limits.candidates || 1)) * 100)));
  return (
    <aside id="side">
      <a className="brand" href="/"><img src="/logo.svg" alt="" /><span>Hirewith<small>by Whhoohh</small></span></a>
      <nav aria-label="Workspace">
        {NAV.map(([key, label]) => (
          <a key={key} href={key === 'pricing' ? '/pricing' : '/'} className={current === key ? 'on' : ''} onClick={(e) => { if (key === 'pricing') return; e.preventDefault(); go(key); }}>
            <Icon name={key} />{label}
            {key === 'roles' && <span className="count">{usage.used.roles}</span>}
          </a>
        ))}
      </nav>
      <a className="plan-box" href="/pricing">
        <b>{usage.planName} plan</b>
        <div className="meter"><span style={{ width: filled + '%' }} /></div>
        <small>{usage.used.roles}/{usage.limits.roles} roles · {usage.used.candidates}/{usage.limits.candidates} candidates{usage.hiresThisMonth > 0 && ` · hires this month ${usage.hiresThisMonth}`}</small>
      </a>
      <div className="side-user">
        {company.logo ? <img className="avatar logo-img" alt="" src={`/api/public/logo/${company.id}?v=${company.logo}`} /> : <span className="avatar">{company.name.slice(0, 3)}</span>}
        <span id="who">{company.name}</span>
        <button id="out" title="Sign out" aria-label="Sign out" onClick={signOut}><Icon name="out" /></button>
      </div>
    </aside>
  );
}
