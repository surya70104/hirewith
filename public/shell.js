/* Workspace shell: the fixed left sidebar shown on every signed-in page (workspace and pricing). */
(() => {
  const P = {
    roles: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>',
    interviews: '<path d="M4 5h11v8H8l-4 3z"/><path d="M15 9h5v9l-3-2.500h-6V13"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.100 2.100M16.300 16.300l2.100 2.100M5.6 18.4l2.100-2.100M16.300 7.700l2.100-2.100"/>',
    account: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
    pricing: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 11h18"/>',
    out: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
    pin: '<path d="M12 21s6-5.600 6-11a6 6 0 0 0-12 0c0 5.400 6 11 6 11z"/><circle cx="12" cy="10" r="2"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 19a6 6 0 0 0-3-5"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  };
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
  const NAV = [['roles', 'Roles', '/'], ['calendar', 'Calendar', '/#view=calendar'], ['interviews', 'Interviews', '/#view=interviews'], ['settings', 'Messaging settings', '/#view=settings'], ['account', 'Account', '/#view=account'], ['pricing', 'Pricing', '/pricing']];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let current = 'roles';
  function active(key) {
    current = key;
    document.querySelectorAll('#side [data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === key));
  }
  // handlers: { roles: fn, ... }. A page without a handler for an item simply follows the link.
  function render(me, usage, handlers = {}, onSignOut) {
    document.getElementById('side')?.remove();
    document.body.classList.toggle('app', !!me);
    if (!me) return;
    const u = usage, side = document.createElement('aside');
    side.id = 'side';
    const plan = u ? `<a class="plan-box" href="/pricing"><b>${esc(u.planName)} plan</b><div class="meter"><span style="width:${Math.min(100, Math.max(2, Math.round(u.used.candidates / (u.limits.candidates || 1) * 100)))}%"></span></div><small>${u.used.roles}/${u.limits.roles} roles · ${u.used.candidates}/${u.limits.candidates} candidates${u.hiresThisMonth ? ' · hires this month ' + u.hiresThisMonth : ''}</small></a>` : '';
    side.innerHTML = `<a class="brand" href="/"><img src="/logo.svg" alt=""><span>Hirewith<small>by Whhoohh</small></span></a>
      <nav aria-label="Workspace">${NAV.map(([k, label, href]) => `<a href="${href}" data-nav="${k}">${icon(k)}${label}${k === 'roles' && u ? `<span class="count">${u.used.roles}</span>` : ''}</a>`).join('')}</nav>
      ${plan}<div class="side-user"><span class="avatar">${esc(String(me.name || '?').slice(0, 3))}</span><span id="who">${esc(me.name)}</span><button id="out" title="Sign out" aria-label="Sign out">${icon('out')}</button></div>`;
    document.body.prepend(side);
    side.querySelectorAll('[data-nav]').forEach((a) => { a.onclick = (e) => { const fn = handlers[a.dataset.nav]; if (!fn) return; e.preventDefault(); active(a.dataset.nav); fn(); }; });
    side.querySelector('#out').onclick = onSignOut;
    active(current);
  }
  window.Shell = { render, active, icon };
})();
