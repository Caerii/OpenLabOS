import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  api,
  type AdapterRecord,
  type ApiHealth,
  type ModuleRecord,
  type Session,
} from "../lib/api";
import { defaultProtocol } from "../lib/protocols";
import { DevicePreview } from "../components/DevicePreview";
import { DeviceControlPanel } from "../components/DeviceControlPanel";

export function Dashboard() {
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [adapters, setAdapters] = useState<AdapterRecord[]>([]);
  const [modules, setModules] = useState<ModuleRecord[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [received, setReceived] = useState({ devices: false, modules: false, sessions: false });
  const [refreshFailures, setRefreshFailures] = useState<string[]>([]);
  const [startError, setStartError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [starting, setStarting] = useState(false);
  const [selectedAdapter, setSelectedAdapter] = useState("");
  const [sessionQuery, setSessionQuery] = useState("");
  const [sessionFilter, setSessionFilter] = useState<Session["status"] | "all">("all");
  const [showDeviceTools, setShowDeviceTools] = useState(false);
  const [loading, setLoading] = useState(true);
  const adaptersFresh = !refreshFailures.includes("devices");
  const modulesFresh = !refreshFailures.includes("modules");
  const sessionsFresh = !refreshFailures.includes("sessions");
  const apiOnline = health?.ok === true;
  const canStart = apiOnline && adaptersFresh && !!selectedAdapter && !starting;
  const normalizedQuery = sessionQuery.trim().toLocaleLowerCase();

  const filteredSessions = useMemo(() => sessions
    .filter((s) => sessionFilter === "all" || s.status === sessionFilter)
    .filter((s) => !normalizedQuery ||
      [s.protocol_id, s.session_id, s.device_adapter_id].some((value) =>
        value.toLocaleLowerCase().includes(normalizedQuery)))
    .sort((a, b) => b.started_at.localeCompare(a.started_at)),
    [sessions, normalizedQuery, sessionFilter]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const [h, a, m, s] = await Promise.allSettled([
          api.health(),
          api.adapters(),
          api.modules(),
          api.listSessions(),
        ]);
        if (!cancelled) {
          const online = h.status === "fulfilled" && h.value.ok;
          setHealth(online ? h.value : null);
          if (a.status === "fulfilled") {
            setAdapters(a.value.adapters);
            setReceived((current) => ({ ...current, devices: true }));
            setSelectedAdapter((current) => a.value.adapters.some((adapter) => adapter.id === current)
              ? current : a.value.adapters[0]?.id ?? "");
          }
          if (m.status === "fulfilled") {
            setModules(m.value.modules);
            setReceived((current) => ({ ...current, modules: true }));
          }
          if (s.status === "fulfilled") {
            setSessions(s.value.sessions);
            setReceived((current) => ({ ...current, sessions: true }));
          }
          setRefreshFailures([
            ...(!online ? ["API"] : []),
            ...(a.status === "rejected" ? ["devices"] : []),
            ...(m.status === "rejected" ? ["modules"] : []),
            ...(s.status === "rejected" ? ["sessions"] : []),
          ]);
          if (online && a.status === "fulfilled" && m.status === "fulfilled" && s.status === "fulfilled") {
            setLastRefreshed(new Date());
          }
          setLoading(false);
        }
      } finally {
        if (!cancelled) timer = setTimeout(tick, 4000);
      }
    };
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  async function startDefaultProtocol() {
    if (!canStart) return;
    setStarting(true);
    setStartError(null);
    try {
      const session = await api.startSession({
        protocol_id: defaultProtocol.protocol_id,
        protocol_version: defaultProtocol.protocol_version,
        device_adapter_id: selectedAdapter,
        operator_id: "web-operator",
        tags: ["web-ui"],
      });
      navigate(`/run/${session.session_id}`);
    } catch (e) {
      setStartError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="dashboard-page mx-auto max-w-7xl px-4 sm:px-6 py-8 sm:py-12">
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <p className="dashboard-eyebrow">Workspace / Engineering</p>
            <h1 className="mt-2 text-3xl md:text-4xl font-semibold tracking-tight">System overview</h1>
            <p className="mt-2 text-ink-mid max-w-2xl">
              Start a recorded protocol, inspect the local stack, and return to recent runs.
            </p>
          </div>
          <Link to="/operate/kitchen" className="dashboard-secondary-action">Open guided demo ↗</Link>
        </div>
      </motion.div>

      <div className="mt-8 grid gap-3 sm:grid-cols-3" aria-label="System summary">
        <SummaryMetric label="API" value={loading ? "Checking" : apiOnline ? "Online" : "Offline"} detail={apiOnline ? `Up ${formatUptime(health!.uptime_seconds)}` : "Requires API connection"} tone={loading ? "neutral" : apiOnline ? "good" : "bad"} />
        <SummaryMetric label="Devices" value={apiOnline && adaptersFresh && received.devices ? String(adapters.length) : "—"} detail={!apiOnline || !adaptersFresh ? "Device data unavailable" : adapters.length ? "Registered adapters" : "No adapter registered"} />
        <SummaryMetric label="Active sessions" value={apiOnline && sessionsFresh && received.sessions ? String(sessions.filter((s) => s.status === "active").length) : "—"} detail={!apiOnline || !sessionsFresh ? "Session data unavailable" : `${sessions.length} total recorded`} />
      </div>

      {refreshFailures.length > 0 && !loading && (
        <motion.div
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={reduceMotion ? { duration: 0 } : undefined}
          role="alert"
          className="mt-5 rounded-md border border-bad-400/40 bg-bad-400/10 px-4 py-3 text-sm text-bad-400"
        >
          {refreshFailures.includes("API") ? "The API is unavailable." : "Some system data could not be refreshed."}
          {received.devices || received.modules || received.sessions ? " Previously loaded lists may be out of date." : " Start the API to inspect devices and sessions."}
          {lastRefreshed && <span className="block mt-1 text-xs">Last complete refresh: {lastRefreshed.toLocaleString()}</span>}
        </motion.div>
      )}
      {startError && <div role="alert" className="mt-5 rounded-md border border-bad-400/40 bg-bad-400/10 px-4 py-3 text-sm text-bad-400">Could not start the run: {startError}</div>}

      <section className="dashboard-run-panel mt-8 rounded-xl border border-accent-400/20 p-6 sm:p-8" aria-labelledby="start-run-heading">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-2xl">
            <p className="dashboard-eyebrow">Next action / Session API</p>
            <h2 id="start-run-heading" className="mt-2 text-2xl font-semibold tracking-tight">Start a recorded run</h2>
            <p className="mt-2 text-sm text-ink-mid leading-relaxed">
              Run <span className="text-ink-high">{defaultProtocol.name}</span> with a connected device. Step events and checks attach to its session record.
            </p>
            <p className="mt-3 text-xs font-mono text-ink-low break-all">{defaultProtocol.protocol_id} · v{defaultProtocol.protocol_version}</p>
          </div>
          <span className="dashboard-tag">Versioned protocol</span>
        </div>
        <div className="mt-6 flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1 max-w-sm">
            <label htmlFor="run-adapter" className="block text-xs font-medium text-ink-mid mb-2">Device adapter</label>
            <select id="run-adapter" value={selectedAdapter} onChange={(event) => setSelectedAdapter(event.target.value)} disabled={!apiOnline || !adaptersFresh || adapters.length === 0} aria-describedby="run-adapter-help" className="dashboard-select">
              {adapters.length === 0 && <option value="">No devices available</option>}
              {adapters.map((adapter) => <option key={adapter.id} value={adapter.id}>{adapter.id}</option>)}
            </select>
          </div>
          <button type="button" disabled={!canStart} aria-busy={starting} onClick={startDefaultProtocol} className="dashboard-primary-action">
            {starting ? "Starting run…" : "Start run →"}
          </button>
          <p id="run-adapter-help" className="w-full text-xs text-ink-low">{!apiOnline ? "Connect the API to start." : !adaptersFresh ? "Device data is unavailable; waiting for a fresh adapter list." : !selectedAdapter ? "Register a device adapter to start." : "A new session will be created."}</p>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="API health" delay={0.05}>
          <Stat label="status" value={loading ? "checking" : apiOnline ? "online" : "offline"} accent={apiOnline} />
          <Stat
            label="uptime"
            value={
              health
                ? formatUptime(health.uptime_seconds)
                : "—"
            }
          />
          <Stat label="adapters" value={apiOnline ? String(health!.adapters) : "—"} />
          <Stat label="modules" value={apiOnline ? String(health!.modules) : "—"} />
        </Card>

        <Card title="Connected devices" delay={0.1}>
          <AnimatePresence mode="popLayout">
            {adapters.length === 0 ? (
              <motion.div
                key="empty"
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={reduceMotion ? { duration: 0 } : undefined}
                className="text-sm text-ink-low"
              >
                {!received.devices ? "Device list unavailable." : adaptersFresh && apiOnline ? "No device adapters are registered. Configure a device adapter in the API to start a run." : "No devices in the last loaded list; refresh pending."}
              </motion.div>
            ) : (
              adapters.map((a, i) => (
                <motion.div
                  key={a.id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0 }}
                  transition={reduceMotion ? { duration: 0 } : { delay: i * 0.04 }}
                  className="rounded-md border border-white/5 bg-surface-2/60 p-3"
                >
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className={`block w-1.5 h-1.5 rounded-full bg-accent-400${reduceMotion ? "" : " animate-pulseGlow"}`} />
                    <span className="font-mono text-sm text-ink-high break-all">
                      {a.id}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {a.capabilities.map((c) => (
                      <span
                        key={c}
                        className="text-[11px] px-1.5 py-0.5 rounded font-mono border border-white/5 text-ink-mid bg-surface-3/40"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </motion.div>
              ))
            )}
          </AnimatePresence>
        </Card>

        <Card title="Modules loaded" delay={0.15}>
          {modules.length === 0 ? (
            <div className="text-sm text-ink-low">
              {!received.modules ? "Module list unavailable." : modulesFresh && apiOnline ? "No modules are registered." : "No modules in the last loaded list; refresh pending."}
            </div>
          ) : (
            modules.map((m) => (
              <div
                key={m.id}
                className="rounded-md border border-white/5 bg-surface-2/60 p-3"
              >
                <div className="font-mono text-sm text-ink-high">
                  {m.id}{" "}
                  <span className="text-ink-low">@ {m.version}</span>
                </div>
                <div className="mt-1 text-xs text-ink-mid">{m.description}</div>
              </div>
            ))
          )}
        </Card>
      </div>

      <Card title="Recent sessions" delay={0.25} className="mt-10">
        {sessions.length > 0 && (
          <div className="flex flex-wrap gap-3 mb-2">
            <label className="sr-only" htmlFor="session-search">Search sessions</label>
            <input id="session-search" type="search" value={sessionQuery} onChange={(event) => setSessionQuery(event.target.value)} placeholder="Search protocol, session, device" className="dashboard-input min-w-0 flex-1 basis-56" />
            <label className="sr-only" htmlFor="session-filter">Filter sessions by status</label>
            <select id="session-filter" value={sessionFilter} onChange={(event) => setSessionFilter(event.target.value as Session["status"] | "all")} className="dashboard-select w-auto min-w-36">
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="abandoned">Abandoned</option>
              <option value="errored">Errored</option>
            </select>
          </div>
        )}
        {sessions.length > 0 && (normalizedQuery || sessionFilter !== "all") && (
          <p role="status" className="sr-only">{filteredSessions.length} {filteredSessions.length === 1 ? "session" : "sessions"} match the current filters.</p>
        )}
        {!received.sessions ? (
          <div className="dashboard-empty text-sm text-ink-mid">Session list unavailable. It will retry automatically.</div>
        ) : sessions.length === 0 ? (
          <div className="dashboard-empty text-sm text-ink-mid">
            <strong className="block text-ink-high font-medium">No sessions recorded yet</strong>
            <span className="block mt-1">Start a run above or use the guided demo to create one.</span>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="dashboard-empty text-sm text-ink-mid">No sessions match your search. Try another term or status.</div>
        ) : (
          <div className="grid gap-2" aria-label={sessionsFresh && apiOnline ? "Recent sessions" : "Previously loaded sessions; data may be out of date"}>
            <AnimatePresence>
              {filteredSessions
                .map((s, i) => (
                  <motion.button
                    key={s.session_id}
                    layout={!reduceMotion}
                    initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0 }}
                    transition={reduceMotion ? { duration: 0 } : { delay: Math.min(i * 0.03, 0.3) }}
                    onClick={() => navigate(`/run/${s.session_id}`)}
                    className="text-left rounded-md border border-white/5 bg-surface-2/60 hover:border-accent-400/40 hover:bg-surface-2 transition p-3 group"
                  >
                    <div className="flex flex-wrap gap-3 items-baseline">
                      <span className="font-mono text-sm text-ink-high">
                        {s.protocol_id}
                      </span>
                      <span className="text-xs font-mono text-ink-low">
                        v{s.protocol_version}
                      </span>
                      <StatusPill status={s.status} />
                      <span className="ml-auto text-xs font-mono text-ink-low">
                        {new Date(s.started_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-ink-low font-mono break-all">
                      {s.session_id} <span className="mx-1" aria-hidden>·</span> device {s.device_adapter_id}
                    </div>
                  </motion.button>
                ))}
            </AnimatePresence>
          </div>
        )}
      </Card>

      {adapters.length > 0 && apiOnline && adaptersFresh && (
        <section className="mt-6 rounded-xl border border-white/5 bg-surface-1/60 p-5" aria-labelledby="device-tools-heading">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="dashboard-eyebrow">Hardware</p>
              <h2 id="device-tools-heading" className="mt-2 text-xl font-semibold">Device tools</h2>
              <p className="mt-1 text-xs text-ink-mid">Open the device API preview and controls when needed. These tools use the configured device endpoint.</p>
            </div>
            <button type="button" onClick={() => setShowDeviceTools((value) => !value)} aria-expanded={showDeviceTools} aria-controls={showDeviceTools ? "dashboard-device-tools" : undefined} className="dashboard-secondary-action">{showDeviceTools ? "Close tools" : "Open tools"}</button>
          </div>
          {showDeviceTools && <div id="dashboard-device-tools" className="mt-6 grid gap-6 lg:grid-cols-2"><DevicePreview /><DeviceControlPanel /></div>}
        </section>
      )}
    </div>
  );
}

function formatUptime(seconds: number) {
  if (seconds < 60) return `${Math.floor(seconds)} sec`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} hr ${Math.floor((seconds % 3600) / 60)} min`;
}

function SummaryMetric({ label, value, detail, tone = "neutral" }: {
  label: string;
  value: string;
  detail: string;
  tone?: "good" | "bad" | "neutral";
}) {
  return (
    <div className="dashboard-metric">
      <span className="dashboard-eyebrow">{label}</span>
      <div className="mt-4 flex items-center gap-2">
        <span aria-hidden="true" className={`dashboard-status-dot dashboard-status-dot--${tone}`} />
        <strong className="text-2xl font-semibold tracking-tight">{value}</strong>
      </div>
      <p className="mt-2 text-xs text-ink-low">{detail}</p>
    </div>
  );
}

function Card({
  title,
  delay = 0,
  className,
  children,
}: {
  title: string;
  delay?: number;
  className?: string;
  children: React.ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.section
      initial={reduceMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? { duration: 0 } : { delay, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className={[
        "rounded-xl border border-white/5 bg-surface-1/60 p-5",
        className ?? "",
      ].join(" ")}
    >
      <h3 className="text-sm uppercase tracking-[0.18em] text-ink-low font-mono mb-4">
        {title}
      </h3>
      <div className="grid gap-3">{children}</div>
    </motion.section>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between border-b border-white/5 pb-2 last:border-b-0 last:pb-0">
      <span className="text-xs uppercase tracking-[0.18em] text-ink-low font-mono">
        {label}
      </span>
      <span
        className={[
          "font-mono text-sm",
          accent ? "text-accent-300" : "text-ink-high",
        ].join(" ")}
      >
        {value}
      </span>
    </div>
  );
}

function StatusPill({ status }: { status: Session["status"] }) {
  const cls =
    status === "completed"
      ? "bg-accent-400/15 text-accent-300 ring-1 ring-accent-400/30"
      : status === "active"
      ? "bg-warn-400/15 text-warn-400 ring-1 ring-warn-400/30"
      : status === "pending"
      ? "bg-surface-3 text-ink-mid ring-1 ring-white/10"
      : "bg-bad-400/15 text-bad-400 ring-1 ring-bad-400/30";
  return (
    <span
      className={[
        "px-1.5 py-0.5 rounded text-[10px] font-mono uppercase tracking-widest",
        cls,
      ].join(" ")}
    >
      {status}
    </span>
  );
}
