import { Backtest } from "./components/Backtest";
import { Hero } from "./components/Hero";
import { Partners } from "./components/Partners";
import { RunList } from "./components/RunList";
import { RunPage } from "./components/RunPage";

function Footer() {
  return (
    <footer className="footer">
      <span>Kintsugi · MIT · built by 0xmaxzz for Build Break</span>
      <a href="https://github.com/rimurut12x-droid/kintsugi">Source on GitHub</a>
    </footer>
  );
}

export default function App() {
  const path = window.location.pathname;
  if (path === "/demo" || path === "/demo/") {
    window.location.replace("/demo/index.html");
    return null;
  }
  const run = /^\/run\/([^/]+)\/?$/.exec(path);
  return (
    <>
      {run ? (
        <RunPage id={decodeURIComponent(run[1])} />
      ) : (
        <>
          <Hero />
          <main>
            <RunList />
            <Backtest />
            <Partners />
          </main>
        </>
      )}
      <Footer />
    </>
  );
}
