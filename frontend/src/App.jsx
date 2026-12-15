import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import Shell from './Shell.jsx';
import Account from './pages/Account.jsx';
import Admin from './pages/Admin.jsx';
import Pricing from './pages/Pricing.jsx';
import Apply from './pages/Apply.jsx';
import CandidatePage from './pages/CandidatePage.jsx';
import RolePage from './pages/RolePage.jsx';
import Auth from './pages/Auth.jsx';
import RoleForm from './pages/RoleForm.jsx';
import Calendar from './pages/Calendar.jsx';
import Interviews from './pages/Interviews.jsx';
import Settings from './pages/Settings.jsx';
import Roles from './pages/Roles.jsx';

// Addresses that need no sign-in: /apply/<role> and /c/<their token> for applicants, /pricing, and /admin (which has its own key).
export default function App() {
  const [, kind, key] = window.location.pathname.split('/');
  if (kind === 'apply' && key) return <Apply slug={key} />;
  if (kind === 'c' && key) return <CandidatePage token={key} />;
  if (kind === 'pricing') return <Pricing />;
  if (kind === 'admin') return <Admin />;
  return <Workspace />;
}

function Workspace() {
  // links such as /#view=calendar (from the pricing page) and /#role=<id>&tab=qa (from WhatsApp alerts)
  // coming back from LinkedIn's permission page
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('linkedin');
    if (!result) return;
    window.history.replaceState(null, '', window.location.pathname);
    window.alert(result === 'connected' ? 'LinkedIn is connected. Open a role, go to Post & Share and click Post.' : 'LinkedIn was not connected. Please try again.');
  }, []);
  const [me, setMe] = useState(undefined); // undefined while loading, null when signed out
  const [view, setView] = useState(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get('role')) return { name: 'role', id: hash.get('role'), tab: hash.get('tab') || '' };
    return { name: ['calendar', 'interviews', 'settings', 'account'].includes(hash.get('view')) ? hash.get('view') : 'roles' };
  });
  useEffect(() => { if (me && /^#(view|role)=/.test(window.location.hash)) window.history.replaceState(null, '', window.location.pathname); }, [me]);

  const refresh = useCallback(async () => {
    try { setMe(await api('GET', '/me')); } catch { setMe(null); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { document.body.classList.toggle('app', !!me); }, [me]);

  const go = (name, id, tab) => { setView({ name, id, tab }); window.scrollTo(0, 0); };
  const signOut = async () => { await api('POST', '/logout', {}); go('roles'); setMe(null); };

  // after signing up on /signup, the address is the workspace again
  useEffect(() => { if (me && window.location.pathname === '/signup') { window.history.replaceState(null, '', '/'); document.title = 'Hirewith by Whhoohh'; } }, [me]);

  if (me === undefined) return null;
  if (!me) return <Auth onSignedIn={refresh} />;
  return (
    <>
      <Shell me={me} view={view.name} go={go} signOut={signOut} />
      <main className="wrap">
        {view.name === 'roles' && <Roles go={go} />}
        {view.name === 'role' && !view.id && <RoleForm go={go} changed={refresh} company={me.company} />}
        {view.name === 'role' && view.id && <RolePage key={view.id} id={view.id} me={me} start={view.tab} go={go} changed={refresh} />}
        {view.name === 'account' && <Account me={me} go={go} />}
        {view.name === 'calendar' && <Calendar go={go} />}
        {view.name === 'interviews' && <Interviews go={go} />}
        {view.name === 'settings' && <Settings me={me} go={go} saved={refresh} />}
      </main>
    </>
  );
}
