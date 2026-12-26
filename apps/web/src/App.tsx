import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { api, type ApiHealth } from "./lib/api";

export function App() {
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [healthChecked, setHealthChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const h = await api.health();
        if (!cancelled) {
          setHealth(h);
          setHealthErr(null);
          setHealthChecked(true);
        }
      } catch (e) {
        if (!cancelled) {
          setHealthErr(e instanceof Error ? e.message : String(e));
          setHealthChecked(true);
        }
      }
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const online = !!health && !healthErr;
  const operateRoute = location.pathname.startsWith("/operate");

  if (operateRoute) {
    return <Outlet />;
  }

  return (
    <div className="shell-chrome min-h-screen flex flex-col">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-accent-400 focus:px-4 focus:py-2 focus:text-surface-0">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-surface-0/70 border-b border-white/5">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 min-h-14 py-3 sm:py-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-y-3">
          <Link to="/" className="flex items-center gap-2 group whitespace-nowrap rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-400" aria-label="OpenLabOS home">
            <motion.span
              aria-hidden
              className="block w-2.5 h-2.5 rounded-full bg-accent-400"
              animate={reduceMotion ? undefined : { scale: [1, 1.4, 1], opacity: [1, 0.6, 1] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
            />
            <span className="font-semibold tracking-tight text-ink-high">
              OpenLab<span className="text-accent-400">OS</span>
            </span>
          </Link>
          <nav aria-label="Primary" className="order-3 sm:order-none w-full sm:w-auto flex items-center justify-center gap-1 text-sm">
            <NavTab to="/" label="Home" exact />
            <NavTab to="/dashboard" label="Dashboard" />
            <NavTab to="/operate" label="Operate" />
          </nav>
          <div
            role="status"
            aria-label="API status"
            className="ml-auto sm:ml-0 flex items-center gap-2 text-xs font-mono text-ink-mid whitespace-nowrap"
            title={healthErr ?? (healthChecked ? "API health" : "Checking API health")}
          >
            <span
              className={[
                "block w-1.5 h-1.5 rounded-full",
                online ? "bg-accent-400" : healthChecked ? "bg-bad-400" : "bg-ink-low",
              ].join(" ")}
            />
            {online
              ? `api · ${health.adapters} adapter${health.adapters === 1 ? "" : "s"}`
              : healthChecked ? "api offline" : "checking api"}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        <AnimatePresence mode={reduceMotion ? "sync" : "wait"}>
          <motion.div
            key={location.pathname}
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: reduceMotion ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-white/5 py-6 text-xs text-ink-low">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="font-mono">openlabos · open-source lab OS</span>
          <a
            href="https://github.com/Caerii/OpenLabOS"
            className="hover:text-accent-400 transition"
            target="_blank"
            rel="noreferrer noopener"
          >
            github
          </a>
        </div>
      </footer>
    </div>
  );
}

function NavTab({
  to,
  label,
  exact,
}: {
  to: string;
  label: string;
  exact?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={exact}
      className={({ isActive }) =>
        [
          "relative px-3 py-1.5 rounded-md transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-400",
          isActive ? "text-ink-high" : "text-ink-mid hover:text-ink-high",
        ].join(" ")
      }
    >
      {({ isActive }) => (
        <>
          {label}
          {isActive && (
            <motion.span
              layoutId="nav-indicator"
              className="absolute inset-0 rounded-md bg-accent-400/10 ring-1 ring-accent-400/40 -z-10"
              transition={{ type: "spring", stiffness: 350, damping: 28 }}
            />
          )}
        </>
      )}
    </NavLink>
  );
}
