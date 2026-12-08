import { useEffect, useState } from "react";
import {
  Clapperboard,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  Square,
  StepForward,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { canStart, canStep, canStop } from "@/engine/runner/session-machine";
import { isTerminalStatus } from "@/types/session";
import { useApiKeyStore } from "@/stores/api-key-store";
import { LLM_PROVIDER_PRESETS } from "@/types/subq";
import { useSessionStore } from "@/stores/session-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import { cn } from "@/lib/utils";
import { MoveCheckDialog } from "./MoveCheckDialog";

export function ControlsBar() {
  const session = useSessionStore((state) => state.session);
  const records = useSessionStore((state) => state.records);
  const busy = useSessionStore((state) => state.busy);
  const pauseRequested = useSessionStore((state) => state.pauseRequested);
  const replaying = useSessionStore((state) => state.replaying);
  const pendingSince = useSessionStore((state) => state.pendingSince);
  const pendingAttempt = useSessionStore((state) => state.pendingAttempt);
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    if (pendingSince === null) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pendingSince]);
  const pendingSeconds =
    pendingSince === null
      ? 0
      : Math.max(0, Math.floor((clock - pendingSince) / 1000));

  const start = useSessionStore((state) => state.start);
  const resume = useSessionStore((state) => state.resume);
  const pause = useSessionStore((state) => state.pause);
  const step = useSessionStore((state) => state.step);
  const stop = useSessionStore((state) => state.stop);
  const reset = useSessionStore((state) => state.reset);
  const scramble = useSessionStore((state) => state.scramble);
  const newRun = useSessionStore((state) => state.newRun);
  const startReplay = useSessionStore((state) => state.startReplay);
  const stopReplay = useSessionStore((state) => state.stopReplay);

  const apiKeys = useApiKeyStore((state) => state.apiKeys);
  const openApiKeyDialog = useUiStore((state) => state.openApiKeyDialog);
  const animationSpeed = useSettingsStore((state) => state.animationSpeed);
  const setAnimationSpeed = useSettingsStore(
    (state) => state.setAnimationSpeed,
  );
  const solverProvider = useSettingsStore((state) => state.solverProvider);
  const setSolverProvider = useSettingsStore(
    (state) => state.setSolverProvider,
  );
  const llmProvider = useSettingsStore((state) => state.llmProvider);
  const llmConfigs = useSettingsStore((state) => state.llmProviderConfigs);
  const keySlot = solverProvider === "llm" ? llmProvider : "subq";
  const hasApiKey = apiKeys[keySlot] !== null;
  const activePreset = LLM_PROVIDER_PRESETS[keySlot];
  const keyLabel =
    solverProvider === "llm" ? activePreset.label : "SubQ";
  const activeModel =
    solverProvider === "llm"
      ? llmConfigs[llmProvider].model.trim() ||
        LLM_PROVIDER_PRESETS[llmProvider].defaultModel
      : null;

  if (!session) return null;

  const terminal = isTerminalStatus(session.status);
  const running = session.status === "RUNNING";

  let primary: {
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
    disabled: boolean;
  };

  if (pauseRequested) {
    primary = {
      label: "Pausing…",
      icon: <Pause />,
      onClick: () => undefined,
      disabled: true,
    };
  } else if (running) {
    primary = {
      label: "Pause",
      icon: <Pause />,
      onClick: pause,
      disabled: false,
    };
  } else if (busy) {
    primary = {
      label: "Working…",
      icon: <Play />,
      onClick: () => undefined,
      disabled: true,
    };
  } else if (canStart(session)) {
    const isReady = session.status === "READY";
    primary = {
      label: isReady ? "Start AI Solver" : "Resume",
      icon: <Play />,
      onClick: () => {
        if (!hasApiKey) {
          openApiKeyDialog();
          return;
        }
        void (isReady ? start() : resume());
      },
      disabled: false,
    };
  } else {
    primary = {
      label: terminal ? "New Run" : "Start",
      icon: <Plus />,
      onClick: () => void newRun(),
      disabled: busy,
    };
  }

  const hint = !hasApiKey
    ? `${keyLabel} API key required. It stays in memory only.`
    : pauseRequested
      ? "Pause requested. The in-flight request will finish and commit."
      : session.terminationReason
        ? `Terminated: ${session.terminationReason}`
        : session.status === "INTERRUPTED"
          ? "Run was interrupted. Resume or step to continue."
          : null;

  return (
    <section
      aria-label="Solver controls"
      className="border border-border bg-card px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" onClick={primary.onClick} disabled={primary.disabled}>
          {primary.icon}
          {primary.label}
        </Button>
        {running && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void stop()}
            disabled={!canStop(session)}
          >
            <Square />
            Stop
          </Button>
        )}

        <div className="mx-1 hidden h-5 w-px bg-border sm:block" />

        <Button
          size="icon-sm"
          variant="outline"
          onClick={() => void scramble()}
          disabled={busy || running}
          aria-label="Scramble a new cube"
          title="Scramble"
        >
          <Shuffle />
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          onClick={() => void step()}
          disabled={busy || !canStep(session)}
          aria-label="Run a single decision"
          title="Single decision step"
        >
          <StepForward />
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          onClick={() => (replaying ? stopReplay() : startReplay())}
          disabled={busy || records.length === 0}
          aria-label={replaying ? "Stop replay" : "Replay decisions"}
          title={replaying ? "Stop replay" : "Replay"}
        >
          {replaying ? <Square /> : <Clapperboard />}
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          onClick={() => void reset()}
          disabled={busy || running}
          aria-label="Reset this run"
          title="Reset run"
        >
          <RotateCcw />
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          onClick={() => void newRun()}
          disabled={busy || running}
          aria-label="Start a new run"
          title="New run"
        >
          <Plus />
        </Button>
        <MoveCheckDialog />

        <div
          role="group"
          aria-label="Solver model"
          className="flex items-center border border-border"
        >
          {(["decision", "llm"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={solverProvider === value}
              disabled={running || busy}
              title={
                value === "decision"
                  ? "SubQ Snap decision model"
                  : `${LLM_PROVIDER_PRESETS[llmProvider].label} LLM (${llmConfigs[llmProvider].model.trim() || LLM_PROVIDER_PRESETS[llmProvider].defaultModel})`
              }
              onClick={() => setSolverProvider(value)}
              className={cn(
                "h-7 px-2 font-mono text-[9px] uppercase tracking-wider transition-colors disabled:opacity-50",
                solverProvider === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {value === "decision" ? "Snap" : "LLM"}
            </button>
          ))}
        </div>

        {solverProvider === "llm" && activeModel && (
          <span
            className="font-mono text-[10px] text-muted-foreground"
            title={`${activePreset.label} · ${activePreset.defaultBaseUrl}`}
          >
            {activeModel}
          </span>
        )}

        <label className="ml-auto flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
          Speed
          <Slider
            className="w-24"
            min={0.25}
            max={4}
            step={0.25}
            value={[animationSpeed]}
            onValueChange={([value]) => {
              if (value !== undefined) setAnimationSpeed(value);
            }}
            aria-label="Animation speed"
          />
          <span className="tabular w-8 text-right text-foreground">
            {animationSpeed}×
          </span>
        </label>
      </div>

      {hint && (
        <p className="mt-1.5 flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
          {!hasApiKey && <KeyRound className="size-3 text-primary-ink" />}
          {hint}
        </p>
      )}

      {busy && pendingSince !== null && (
        <p
          aria-live="polite"
          className="mt-1.5 flex items-center gap-1 font-mono text-[10px] text-primary-ink"
        >
          <Loader2 className="size-3 animate-spin" />
          Model request in flight ·{" "}
          {pendingAttempt > 0 ? `attempt ${pendingAttempt}` : "connecting"} ·{" "}
          {pendingSeconds}s
        </p>
      )}
    </section>
  );
}
