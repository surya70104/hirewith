import { createContext, useContext } from 'react';

// Goes to the previous page or tab; null when there is nothing to go back to.
export const BackContext = createContext(null);

// The header band used by every workspace screen.
export function PageHeader({ crumbs, title, children }) {
  const back = useContext(BackContext);
  return (
    <div className="ph">
      <div className="ph-t">
        {back && <button type="button" className="back" onClick={back}>← Back</button>}
        <div className="crumbs"><span>Workspace</span><span>/</span>{crumbs}</div>
        <h1>{title}</h1>
      </div>
      <div className="ph-a">{children}</div>
    </div>
  );
}

const PATHS = {
  pricing: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 11h18" /></>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  chat: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></>,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></>,
  interviews: <><path d="M4 5h11v8H8l-4 3z" /><path d="M15 9h5v9l-3-2.5h-6V13" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>,
  roles: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" /></>,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 20a8 8 0 0 1 16 0" /></>,
  out: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
  pin: <><path d="M12 21s6-5.6 6-11a6 6 0 0 0-12 0c0 5.4 6 11 6 11z" /><circle cx="12" cy="10" r="2" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 19a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 19a6 6 0 0 0-3-5" /></>,
};
export const Icon = ({ name }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg>;
