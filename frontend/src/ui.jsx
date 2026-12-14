// The header band used by every workspace screen.
export function PageHeader({ crumbs, title, children }) {
  return (
    <div className="ph">
      <div className="ph-t">
        <div className="crumbs"><span>Workspace</span><span>/</span>{crumbs}</div>
        <h1>{title}</h1>
      </div>
      <div className="ph-a">{children}</div>
    </div>
  );
}

const PATHS = {
  roles: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" /></>,
  account: <><circle cx="12" cy="8" r="4" /><path d="M4 20a8 8 0 0 1 16 0" /></>,
  out: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
  pin: <><path d="M12 21s6-5.6 6-11a6 6 0 0 0-12 0c0 5.4 6 11 6 11z" /><circle cx="12" cy="10" r="2" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 19a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 19a6 6 0 0 0-3-5" /></>,
};
export const Icon = ({ name }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg>;
