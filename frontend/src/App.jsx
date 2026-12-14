import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import Shell from './Shell.jsx';
import Account from './pages/Account.jsx';
import Apply from './pages/Apply.jsx';
import CandidatePage from './pages/CandidatePage.jsx';
import RolePage from './pages/RolePage.jsx';
import Auth from './pages/Auth.jsx';
import RoleForm from './pages/RoleForm.jsx';
import Calendar from './pages/Calendar.jsx';
import Interviews from './pages/Interviews.jsx';
import Settings from './pages/Settings.jsx';
import Roles from './pages/Roles.jsx';

// Two addresses are for applicants and need no sign-in: /apply/<role> and /c/<their token>.
export default function App() {
  const [, kind, key] = window.location.pathname.split('/');
  if (kind === 'apply' && key) return <Apply slug={key} />;
  if (kind === 'c' && key) return <CandidatePage token={key} />;
  return <Workspace />;
}

function Workspace() {
  // coming back from LinkedIn's permission page
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('linkedin');
    if (!result) return;
    window.history.replaceState(null, '', window.location.pathname);
    window.alert(result === 'connected' ? 'LinkedIn is connected. Open a role, go to Post & Share and click Post.' : 'LinkedIn was not connected. Please try again.');
  }, []);
  const [me, setMe] = useState(undefined); // undefined while loading, null when signed out
  const [view, setView] = useState({ name: 'roles' });

  const refresh = useCallback(async () => {
    try { setMe(await api('GET', '/me')); } catch { setMe(null); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { document.body.classList.toggle('app', !!me); }, [me]);

  const go = (name, id) => { setView({ name, id }); window.scrollTo(0, 0); };
  const signOut = async () => { await api('POST', '/logout', {}); go('roles'); setMe(null); };

  if (me === undefined) return null;
  if (!me) return <main><Auth onSignedIn={refresh} /></main>;
  return (
    <>
      <Shell me={me} view={view.name} go={go} signOut={signOut} />
      <main className="wrap">
        {view.name === 'roles' && <Roles go={go} />}
        {view.name === 'role' && !view.id && <RoleForm go={go} changed={refresh} />}
        {view.name === 'role' && view.id && <RolePage key={view.id} id={view.id} go={go} changed={refresh} />}
        {view.name === 'account' && <Account me={me} />}
        {view.name === 'calendar' && <Calendar />}
        {view.name === 'interviews' && <Interviews />}
        {view.name === 'settings' && <Settings />}
      </main>
    </>
  );
}
