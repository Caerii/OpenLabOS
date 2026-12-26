import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, type Judgment, type SessionView } from "../lib/api";
import { protocolCatalogue } from "../lib/protocols";
import { DevicePreview } from "../components/DevicePreview";

export function RunPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [view, setView] = useState<SessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [checkAnnouncement, setCheckAnnouncement] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [lastJudgment, setLastJudgment] = useState<{
    judgment: Judgment;
    sessionId: string;
    stepId: string;
  } | null>(null);
  const refreshNumber = useRef(0);
  const focusRequest = useRef<{ stepId: string; started: boolean } | "complete" | null>(null);
  const stepHeading = useRef<HTMLHeadingElement | null>(null);

  const focusStepHeading = useCallback((node: HTMLHeadingElement | null, stepId: string) => {
    stepHeading.current = node;
    if (node && focusRequest.current && focusRequest.current !== "complete" &&
      focusRequest.current.stepId === stepId && !focusRequest.current.started) {
      node.focus();
      focusRequest.current = null;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    const requestNumber = ++refreshNumber.current;
    try {
      const nextView = await api.view(sessionId);
      if (requestNumber === refreshNumber.current) {
        setView(nextView);
        setError(null);
      }
    } catch (e) {
      if (requestNumber === refreshNumber.current) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
  }, [sessionId]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 2000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    setShowPreview(false);
    setLastJudgment(null);
    setCheckAnnouncement("");
    setActionError(null);
    focusRequest.current = null;
  }, [sessionId]);

  const protocol = useMemo(() => {
    if (!view || view.session.session_id !== sessionId) return null;
    return (
      protocolCatalogue.find(
        (p) =>
          p.protocol_id === view.session.protocol_id &&
          p.protocol_version === view.session.protocol_version,
      ) ?? null
    );
  }, [view, sessionId]);
  const stepIndex = useMemo(() => {
    if (!view || !protocol) return -1;
    if (view.activeStepId) {
      return protocol.steps.findIndex((s) => s.step_id === view.activeStepId);
    }
    if (view.lastCompletedStepId) {
      const lastIdx = protocol.steps.findIndex(
        (s) => s.step_id === view.lastCompletedStepId,
      );
      return lastIdx === -1 ? -1 : lastIdx + 1;
    }
    return 0;
  }, [view, protocol]);

  const activeStep = stepIndex >= 0 ? protocol?.steps[stepIndex] : undefined;
  const isActiveSession = view?.session.status === "active";
  const isStepStarted = activeStep?.step_id === view?.activeStepId;
  const allStepsComplete = Boolean(
    protocol && stepIndex === protocol.steps.length &&
    !view?.activeStepId && (view?.counts.stepsCompleted ?? 0) >= protocol.steps.length,
  );
  const stateMismatch = Boolean(
    view && protocol && (stepIndex < 0 ||
      (stepIndex === protocol.steps.length && !allStepsComplete)),
  );

  useEffect(() => {
    const request = focusRequest.current;
    if (request && request !== "complete" && request.started &&
      request.stepId === activeStep?.step_id && isStepStarted) {
      stepHeading.current?.focus();
      focusRequest.current = null;
    }
  }, [activeStep?.step_id, isStepStarted]);

  async function emit(kind: "start" | "complete") {
    if (!sessionId || !activeStep || !isActiveSession || busy) return;
    if (kind === "start" && isStepStarted) return;
    if (kind === "complete" && !isStepStarted) return;
    setBusy(kind);
    setActionError(null);
    setLastJudgment(null);
    try {
      const at = new Date().toISOString();
      if (kind === "start") {
        await api.appendEvent(sessionId, {
          kind: "step_started",
          at,
          step_id: activeStep.step_id,
        });
      } else {
        await api.appendEvent(sessionId, {
          kind: "step_completed",
          at,
          step_id: activeStep.step_id,
          succeeded: true,
        });
      }
      focusRequest.current = kind === "start"
        ? { stepId: activeStep.step_id, started: true }
        : activeStep === protocol?.steps.at(-1)
          ? "complete"
          : { stepId: protocol?.steps[stepIndex + 1]?.step_id ?? "", started: false };
      await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function judge() {
    if (!sessionId || !activeStep || !isActiveSession || !isStepStarted || busy) return;
    setBusy("judge");
    setActionError(null);
    setLastJudgment(null);
    setCheckAnnouncement("");
    try {
      const judgment = await api.judge({
        session_id: sessionId,
        step: {
          step_id: activeStep.step_id,
          title: activeStep.title,
          instruction: activeStep.instruction,
          expected_objects: activeStep.expected_objects.map((o) => ({
            object_id: o.object_id,
            label: o.label,
          })),
          success_criteria: activeStep.success_criteria.map((c) => ({
            kind: c.kind,
            description: c.description,
          })),
        },
      });
      if (judgment.session_id !== sessionId || judgment.step_id !== activeStep.step_id) {
        throw new Error("The check returned a result for another session or step. The result was not shown.");
      }
      setLastJudgment({ judgment, sessionId, stepId: activeStep.step_id });
      setCheckAnnouncement(`Step check: ${judgment.verdict.replaceAll("_", " ")}. Result shown below.`);
      await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function finalize() {
    if (!sessionId || !isActiveSession || !allStepsComplete || busy) return;
    setBusy("finalize");
    setActionError(null);
    try {
      await api.finalize(sessionId, "completed");
      await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  if (!sessionId) {
    return <div className="p-8 text-ink-low">The URL does not include a session ID.</div>;
  }

  if (!view || !protocol) {
    const currentView = view?.session.session_id === sessionId ? view : null;
    return (
      <div className="mx-auto max-w-3xl px-6 py-16">
        <button onClick={() => navigate("/dashboard")} className="text-sm text-accent-300 hover:underline">
          ← Back to dashboard
        </button>
        <section className="mt-8 rounded-xl border border-white/10 bg-surface-1/60 p-8">
          <p className="font-mono text-xs uppercase tracking-widest text-ink-low">Run workspace</p>
          <h1 className="mt-3 text-2xl font-semibold">
            {currentView ? "Protocol unavailable" : error ? "Could not load session" : "Loading session…"}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-mid">
            {currentView
              ? `This session uses ${currentView.session.protocol_id} version ${currentView.session.protocol_version}, which is not in the bundled protocol catalogue. Its steps cannot be shown or changed safely here.`
              : error ?? "Retrieving the session and its current step."}
          </p>
          <button onClick={refresh} className="mt-6 rounded-md border border-white/10 px-4 py-2 text-sm hover:border-accent-400/50">
            Retry
          </button>
        </section>
      </div>
    );
  }

  const visibleJudgment = lastJudgment?.sessionId === sessionId &&
    lastJudgment.stepId === activeStep?.step_id ? lastJudgment.judgment : null;

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <button
        onClick={() => navigate("/dashboard")}
        className="text-xs font-mono text-ink-low hover:text-accent-300 transition"
      >
        ← Back to dashboard
      </button>

      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="mt-4"
      >
        <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">
          {protocol.name}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-mid">
          Follow the instructions, start each step, then record completion.
          Step checks currently send the step text without a camera frame and cannot verify visual conditions.
        </p>
        <div className="mt-1 text-xs font-mono text-ink-low break-all">
          session {sessionId}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-mono">
          <span className="rounded-full border border-accent-400/30 bg-accent-400/10 px-3 py-1 text-accent-300">
            {view.session.status === "active" ? "Active session" : `Session ${view.session.status}`}
          </span>
          <span className="text-ink-low">
            {allStepsComplete ? "All steps recorded" : activeStep ? `Step ${stepIndex + 1} of ${protocol.steps.length}` : "Step state unavailable"}
          </span>
        </div>
      </motion.div>

      {(error || actionError) && (
        <div role="alert" className="mt-6 rounded-md border border-bad-400/40 bg-bad-400/10 px-4 py-3 text-sm text-bad-400 font-mono">
          {actionError ?? error}
        </div>
      )}
      <div role="status" aria-live="polite" className="sr-only">{checkAnnouncement}</div>

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ProgressRail
            reduceMotion={Boolean(reduceMotion)}
            steps={protocol.steps.map((s) => ({
              id: s.step_id,
              title: s.title,
            }))}
            activeStepId={view?.activeStepId ?? null}
            lastCompletedStepId={view?.lastCompletedStepId ?? null}
          />

          {stateMismatch && (
            <div className="mt-6 rounded-lg border border-warn-400/40 bg-warn-400/10 p-5 text-sm text-warn-400">
              The recorded step state does not match this protocol’s sequence or completion count. Step actions are unavailable until the session record is reconciled.
            </div>
          )}

          {allStepsComplete && (
            <section className="mt-6 rounded-xl border border-accent-400/30 bg-accent-400/5 p-6">
              <p className="font-mono text-xs uppercase tracking-widest text-accent-300">Protocol steps complete</p>
              <h2
                ref={(node) => {
                  if (node && focusRequest.current === "complete") {
                    node.focus();
                    focusRequest.current = null;
                  }
                }}
                tabIndex={-1}
                className="mt-2 text-xl font-semibold"
              >The last step is recorded</h2>
              <p className="mt-2 text-sm text-ink-mid">
                {isActiveSession ? "The recorded completion count reaches the number of protocol steps. Finish the session to close its run record." : `This session is ${view.session.status}.`}
              </p>
              {isActiveSession && (
                <PrimaryButton onClick={finalize} busy={busy === "finalize"} disabled={Boolean(busy)}>
                  Finish session
                </PrimaryButton>
              )}
            </section>
          )}

          <AnimatePresence mode="wait">
            {activeStep && (
              <motion.section
                key={activeStep.step_id}
                initial={reduceMotion ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -10 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                className="mt-8 rounded-xl border border-white/5 bg-surface-1/60 p-6"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 ref={(node) => focusStepHeading(node, activeStep.step_id)} tabIndex={-1} className="text-2xl font-semibold">
                    {stepIndex + 1}. {activeStep.title}
                  </h2>
                  <span className="font-mono text-xs text-ink-low">
                    {activeStep.step_id}
                  </span>
                </div>
                <p className="mt-3 text-ink-mid leading-relaxed">
                  {activeStep.instruction}
                </p>
                <div className="mt-4 text-sm text-ink-low">
                  {isStepStarted ? "In progress · record completion when this step is done." :
                    isActiveSession ? "Ready to start · begin this step before checking or completing it." :
                    `Session ${view.session.status} · step actions are closed.`}
                </div>

                <div className="mt-6 grid gap-4 md:grid-cols-2">
                  <Box title="Expected objects">
                    <ul className="text-sm text-ink-mid space-y-1">
                      {activeStep.expected_objects.map((o) => (
                        <li key={o.object_id} className="flex justify-between">
                          <span className="font-mono text-xs text-accent-300">
                            {o.object_id}
                          </span>
                          <span>{o.label}</span>
                        </li>
                      ))}
                    </ul>
                  </Box>
                  <Box title="Success criteria">
                    <ul className="text-sm text-ink-mid space-y-1">
                      {activeStep.success_criteria.map((c, i) => (
                        <li key={i}>
                          <span className="font-mono text-xs text-accent-300 mr-2">
                            {c.kind}
                          </span>
                          {c.description}
                        </li>
                      ))}
                    </ul>
                  </Box>
                </div>

                {activeStep.safety_notes.length > 0 && (
                  <div className="mt-4 rounded-md border border-warn-400/30 bg-warn-400/10 p-3">
                    <div className="text-xs uppercase tracking-widest font-mono text-warn-400 mb-1">
                      Safety
                    </div>
                    <ul className="text-sm text-warn-400/90 list-disc pl-5">
                      {activeStep.safety_notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-6 flex flex-wrap gap-3">
                  {!isStepStarted && (
                    <PrimaryButton
                      onClick={() => emit("start")}
                      busy={busy === "start"}
                      disabled={!isActiveSession || Boolean(busy)}
                    >
                      Start step
                    </PrimaryButton>
                  )}
                  <PrimaryButton
                    onClick={judge}
                    busy={busy === "judge"}
                    variant="ghost"
                    disabled={!isActiveSession || !isStepStarted || Boolean(busy)}
                  >
                    Text-only check
                  </PrimaryButton>
                  <PrimaryButton
                    onClick={() => emit("complete")}
                    busy={busy === "complete"}
                    variant={isStepStarted ? "solid" : "ghost"}
                    disabled={!isActiveSession || !isStepStarted || Boolean(busy)}
                  >
                    Mark complete
                  </PrimaryButton>
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {visibleJudgment && (
              <motion.section
                key={visibleJudgment.judgment_id}
                initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                className="mt-6 rounded-xl border border-accent-400/30 bg-accent-400/5 p-6"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h3 className="text-lg font-semibold text-accent-300">
                    Step check · {visibleJudgment.verdict.replaceAll("_", " ")}
                  </h3>
                  <span className="font-mono text-xs text-ink-low">
                    {visibleJudgment.source}
                  </span>
                </div>
                <p className="mt-3 text-ink-mid leading-relaxed">
                  {visibleJudgment.rationale}
                </p>
                <p className="mt-2 text-xs text-ink-low">This check received no camera frame. It does not record completion.</p>
                {visibleJudgment.criteria.length > 0 && (
                  <ul className="mt-4 grid gap-2">
                    {visibleJudgment.criteria.map((c) => (
                      <li
                        key={c.criterion_index}
                        className={[
                          "rounded-md p-2 text-sm border",
                          c.satisfied
                            ? "border-accent-400/40 bg-accent-400/10 text-accent-300"
                            : "border-bad-400/40 bg-bad-400/10 text-bad-400",
                        ].join(" ")}
                      >
                        <span className="font-mono text-xs mr-2">
                          [{c.criterion_index}]
                        </span>
                        {c.evidence}
                      </li>
                    ))}
                  </ul>
                )}
              </motion.section>
            )}
          </AnimatePresence>
        </div>

        <div className="space-y-4">
          <SidePanel title="Camera evidence">
            <p className="text-sm leading-relaxed text-ink-mid">
              Open the live device view to inspect the camera. The current step check does not attach a frame from this preview.
            </p>
            <button
              type="button"
              onClick={() => setShowPreview((current) => !current)}
              className="mt-3 w-full rounded-md border border-white/10 px-4 py-2 text-sm text-ink-high transition hover:border-accent-400/50 hover:text-accent-300"
              aria-expanded={showPreview}
              aria-controls="camera-preview-panel"
            >
              {showPreview ? "Close camera preview" : "Open camera preview"}
            </button>
            <div id="camera-preview-panel">
              {showPreview && <DevicePreview className="mt-3 w-full" />}
            </div>
          </SidePanel>
          <SidePanel title="State">
            <Row label="status" value={view?.session.status ?? "—"} />
            <Row
              label="active step"
              value={view?.activeStepId ?? "—"}
              mono
            />
            <Row
              label="last complete"
              value={view?.lastCompletedStepId ?? "—"}
              mono
            />
            <Row
              label="frames"
              value={String(view?.counts.framesCaptured ?? 0)}
            />
            <Row
              label="judgments"
              value={String(view?.counts.judgmentsEmitted ?? 0)}
            />
            <Row
              label="completed steps"
              value={String(view?.counts.stepsCompleted ?? 0)}
            />
          </SidePanel>

          <SidePanel title="Adapter">
            <Row label="id" value={view?.session.device_adapter_id ?? "—"} mono />
            <Row
              label="started"
              value={
                view ? new Date(view.session.started_at).toLocaleTimeString() : "—"
              }
            />
            <Row
              label="ended"
              value={
                view?.session.ended_at
                  ? new Date(view.session.ended_at).toLocaleTimeString()
                  : "—"
              }
            />
          </SidePanel>
        </div>
      </div>
    </div>
  );
}

function ProgressRail({
  reduceMotion,
  steps,
  activeStepId,
  lastCompletedStepId,
}: {
  reduceMotion: boolean;
  steps: { id: string; title: string }[];
  activeStepId: string | null;
  lastCompletedStepId: string | null;
}) {
  const lastIdx = lastCompletedStepId
    ? steps.findIndex((s) => s.id === lastCompletedStepId)
    : -1;
  const activeIdx = activeStepId
    ? steps.findIndex((s) => s.id === activeStepId)
    : lastIdx + 1;
  const completedFraction = steps.length ? (lastIdx + 1) / steps.length : 0;

  return (
    <div className="rounded-xl border border-white/5 bg-surface-1/60 p-5">
      <div className="flex items-baseline justify-between mb-4">
        <h3 className="text-sm uppercase tracking-[0.18em] text-ink-low font-mono">
          Progress
        </h3>
        <span className="text-xs font-mono text-ink-low">
          {Math.round(completedFraction * 100)}%
        </span>
      </div>
      <div className="relative h-1 rounded-full bg-surface-3 overflow-hidden">
        <motion.div
          initial={false}
          animate={{ width: `${completedFraction * 100}%` }}
          transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 220, damping: 28 }}
          className="absolute inset-y-0 left-0 bg-accent-400 shadow-glow"
        />
      </div>
      <ol className="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-2">
        {steps.map((s, i) => {
          const state = i <= lastIdx ? "done" : i === activeIdx ? "active" : "todo";
          return (
            <li key={s.id}>
              <motion.div
                initial={reduceMotion ? false : { opacity: 0.5, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={reduceMotion ? { duration: 0 } : { delay: i * 0.04, duration: 0.4 }}
                className={[
                  "rounded-md p-2 border text-xs",
                  state === "done"
                    ? "border-accent-400/40 bg-accent-400/10 text-accent-300"
                    : state === "active"
                    ? "border-warn-400/40 bg-warn-400/10 text-warn-400"
                    : "border-white/5 bg-surface-2/60 text-ink-low",
                ].join(" ")}
              >
                <div className="font-mono text-[10px] uppercase tracking-widest opacity-70">
                  {state === "done" ? "Complete" : state === "active" ? "Current" : `Step ${i + 1}`}
                </div>
                <div className="mt-1 font-medium leading-tight">{s.title}</div>
              </motion.div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-white/5 bg-surface-2/60 p-4">
      <div className="text-xs uppercase tracking-[0.18em] font-mono text-ink-low mb-2">
        {title}
      </div>
      {children}
    </div>
  );
}

function SidePanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-white/5 bg-surface-1/60 p-5">
      <h3 className="text-sm uppercase tracking-[0.18em] text-ink-low font-mono mb-4">
        {title}
      </h3>
      <div className="grid gap-2">{children}</div>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-white/5 pb-2 last:border-0 last:pb-0">
      <span className="text-xs uppercase tracking-[0.16em] text-ink-low font-mono">
        {label}
      </span>
      <span
        className={[
          "text-sm break-all text-right",
          mono ? "font-mono" : "",
          value === "—" ? "text-ink-low" : "text-ink-high",
        ].join(" ")}
      >
        {value}
      </span>
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  busy,
  disabled,
  variant = "solid",
}: {
  children: React.ReactNode;
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
  variant?: "solid" | "ghost";
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.button
      whileHover={!reduceMotion && !disabled && !busy ? { scale: 1.02 } : {}}
      whileTap={!reduceMotion && !disabled && !busy ? { scale: 0.98 } : {}}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={[
        "px-4 py-2 rounded-md text-sm font-medium transition",
        variant === "solid"
          ? "bg-accent-400 text-surface-0 hover:bg-accent-300 shadow-glow"
          : "border border-white/10 text-ink-high hover:border-accent-400/40 hover:text-accent-300",
        disabled || busy ? "opacity-50 cursor-not-allowed" : "",
      ].join(" ")}
    >
      <span className={busy ? "sr-only" : undefined}>{children}</span>
      {busy && <span aria-hidden="true">…</span>}
    </motion.button>
  );
}
