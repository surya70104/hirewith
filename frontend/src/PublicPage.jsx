import './public.css';

export default function PublicPage({ children, privacy = true }) {
  return (
    <>
      <header className="top"><a className="brand" href="/"><img src="/logo.svg" alt="" />Hirewith<small>by Whhoohh</small></a></header>
      <main className="public-main">{children}</main>
      <footer className="f">
        Hirewith is a product of <a href="https://www.whhoohh.com">Whhoohh Path LLP</a>. You can ask for your data to be deleted at any time.
        {privacy && <> <a href="https://www.whhoohh.com/legal/privacy">Privacy</a></>}
      </footer>
    </>
  );
}
