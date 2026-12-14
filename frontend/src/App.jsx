import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import Shell from './Shell.jsx';
import Account from './pages/Account.jsx';
import Auth from './pages/Auth.jsx';
import RoleForm from './pages/RoleForm.jsx';
import Roles from './pages/Roles.jsx';

export default function App() {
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
        {view.name === 'role' && <RoleForm key={view.id || 'new'} id={view.id} go={go} changed={refresh} />}
        {view.name === 'account' && <Account me={me} />}
      </main>
    </>
  );
}
