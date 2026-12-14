import { Icon } from './ui.jsx';

// Only screens that exist in the new app are listed.
const NAV = [['roles', 'Roles'], ['calendar', 'Calendar'], ['interviews', 'Interviews'], ['settings', 'Messaging settings'], ['account', 'Account']];

export default function Shell({ me, view, go, signOut }) {
  const { company, usage } = me;
  const current = view === 'role' ? 'roles' : view;
  const filled = Math.min(100, Math.max(2, Math.round((usage.used.candidates / (usage.limits.candidates || 1)) * 100)));
  return (
    <aside id="side">
      <a className="brand" href="/"><img src="/logo.svg" alt="" /><span>Hirewith<small>by Whhoohh</small></span></a>
      <nav aria-label="Workspace">
        {NAV.map(([key, label]) => (
          <a key={key} href="/" className={current === key ? 'on' : ''} onClick={(e) => { e.preventDefault(); go(key); }}>
            <Icon name={key} />{label}
            {key === 'roles' && <span className="count">{usage.used.roles}</span>}
          </a>
        ))}
      </nav>
      <div className="plan-box">
        <b>{usage.planName} plan</b>
        <div className="meter"><span style={{ width: filled + '%' }} /></div>
        <small>{usage.used.roles}/{usage.limits.roles} roles · {usage.used.candidates}/{usage.limits.candidates} candidates{usage.hiresThisMonth > 0 && ` · hires this month ${usage.hiresThisMonth}`}</small>
      </div>
      <div className="side-user">
        <span className="avatar">{company.name.slice(0, 3)}</span>
        <span id="who">{company.name}</span>
        <button id="out" title="Sign out" aria-label="Sign out" onClick={signOut}><Icon name="out" /></button>
      </div>
    </aside>
  );
}
