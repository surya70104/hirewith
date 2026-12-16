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
import { BackContext } from './ui.jsx';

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
    window.history.replaceState(window.history.state, '', window.location.pathname);
    window.alert(result === 'connected' ? 'LinkedIn is connected. Open a role, go to Post & Share and click Post.' : 'LinkedIn was not connected. Please try again.');
  }, []);
  // and from Google's
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('google');
    if (!result) return;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    window.alert(result === 'connected' ? 'Google is connected. Schedule an interview and leave the Google Calendar box ticked.' : 'Google was not connected. Please try again, and allow calendar access.');
  }, []);
  const [me, setMe] = useState(undefined); // undefined while loading, null when signed out
  const [view, setView] = useState(() => {
    if (window.history.state?.view) return window.history.state.view; // the page was reloaded
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get('role')) return { name: 'role', id: hash.get('role'), tab: hash.get('tab') || '' };
    return { name: ['calendar', 'interviews', 'settings', 'account'].includes(hash.get('view')) ? hash.get('view') : 'roles' };
  });
  useEffect(() => { if (me && /^#(view|role)=/.test(window.location.hash)) window.history.replaceState(window.history.state, '', window.location.pathname); }, [me]);

  const refresh = useCallback(async () => {
    try { setMe(await api('GET', '/me')); } catch { setMe(null); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { document.body.classList.toggle('app', !!me); }, [me]);

  // Each page and tab is a step in the browser's history, so Back (ours and the browser's) returns to the previous one.
  // depth counts the steps taken inside the app, so Back never leaves it.
  const [depth, setDepth] = useState(() => window.history.state?.depth || 0);
  useEffect(() => {
    const back = (e) => {
      if (!e.state?.view) return; // a #link on the front page, not one of our steps
      setView(e.state.view);
      setDepth(e.state.depth);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  // replace: the page being left no longer makes sense to return to (a sent form, a deleted role)
  const go = (name, id, tab, replace = false) => {
    const next = { name, id, tab };
    if (name === view.name && id === view.id && (tab || '') === (view.tab || '')) return;
    const at = replace ? depth : depth + 1;
    // the step being left is recorded too: a hash link or a reload may have left it without one
    if (!replace) window.history.replaceState({ view, depth }, '');
    window.history[replace ? 'replaceState' : 'pushState']({ view: next, depth: at }, '');
    setDepth(at);
    setView(next);
    if (name !== view.name || id !== view.id) window.scrollTo(0, 0);
  };
  const signOut = async () => {
    await api('POST', '/logout', {});
    window.history.replaceState(null, '', window.location.pathname);
    setDepth(0);
    setView({ name: 'roles' });
    setMe(null);
  };
  let back = null;
  if (depth > 0) back = () => window.history.back();
  else if (view.name !== 'roles') back = () => go('roles', undefined, undefined, true);

  // after signing up on /signup, the address is the workspace again
  useEffect(() => { if (me && window.location.pathname === '/signup') { window.history.replaceState(window.history.state, '', '/'); document.title = 'Hirewith by Whhoohh'; } }, [me]);

  if (me === undefined) return null;
  if (!me) return <Auth onSignedIn={refresh} />;
  return (
    <BackContext.Provider value={back}>
      <Shell me={me} view={view.name} go={go} signOut={signOut} />
      <main className="wrap">
        {view.name === 'roles' && <Roles go={go} />}
        {view.name === 'role' && !view.id && <RoleForm go={go} changed={refresh} company={me.company} />}
        {view.name === 'role' && view.id && <RolePage key={view.id} id={view.id} me={me} start={view.tab} go={go} changed={refresh} />}
        {view.name === 'account' && <Account me={me} go={go} changed={refresh} />}
        {view.name === 'calendar' && <Calendar go={go} />}
        {view.name === 'interviews' && <Interviews go={go} />}
        {view.name === 'settings' && <Settings me={me} go={go} saved={refresh} />}
      </main>
    </BackContext.Provider>
  );
}
