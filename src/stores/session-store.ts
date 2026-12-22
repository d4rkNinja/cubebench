import { create } from "zustand";
import {
  generateFixture,
  randomSeed,
  type CubeFixture,
} from "@/engine/benchmark/fixtures";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import {
  canStart,
  canStep,
  createSolverSession,
} from "@/engine/runner/session-machine";
import {
  isSessionActive,
  pauseSessionRun,
  startSessionRun,
  stepSessionOnce,
  stopSessionRun,
  type RunnerCallbacks,
  type RunnerOptions,
} from "@/engine/runner/solver-runner";
import { acquireSessionLock } from "@/lib/session-lock";
import { describeSubQError } from "@/providers/subq/subq-errors";
import { getRepository } from "@/storage";
import type {
  DecisionRecord,
  DetectedCycle,
  StateVisit,
  TransitionMemory,
} from "@/types/decision";
import type {
  ExecutionBudgets,
  SessionSettings,
  SolverSession,
} from "@/types/session";
import {
  llmApiKeySlot,
  llmBaseUrlOrDefault,
  llmModelOrDefault,
  llmProviderLabel,
} from "@/types/subq";
import { useApiKeyStore } from "./api-key-store";
import { useSettingsStore } from "./settings-store";

interface SessionState {
  ready: boolean;
  initializing: boolean;
  session: SolverSession | null;
  records: DecisionRecord[];
  memory: DecisionMemory | null;
  selectedStep: number | null;
  busy: boolean;
  pauseRequested: boolean;
  replaying: boolean;
  externalRunning: boolean;
  error: string | null;
  /** When the in-flight model request started, for the pending indicator. */
  pendingSince: number | null;
  pendingAttempt: number;

  initialize: () => Promise<void>;
  createNewRun: (difficulty?: number) => Promise<void>;
  changeDifficulty: (difficulty: number) => Promise<void>;
  scramble: () => Promise<void>;
  start: () => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  step: () => Promise<void>;
  stop: () => Promise<void>;
  reset: () => Promise<void>;
  newRun: () => Promise<void>;
  selectStep: (step: number | null) => void;
  startReplay: () => void;
  stopReplay: () => void;
  applyBudgets: (patch: Partial<ExecutionBudgets>) => Promise<void>;
  applyRunnerSettings: (patch: {
    requestTimeoutMs?: number;
    maxRetries?: number;
  }) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  refresh: () => Promise<void>;
  clearError: () => void;
}

let replayTimer: ReturnType<typeof setInterval> | null = null;

function clearReplayTimer(): void {
  if (replayTimer !== null) {
    clearInterval(replayTimer);
    replayTimer = null;
  }
}

function settingsForSession(difficulty: number): SessionSettings {
  const settings = useSettingsStore.getState();
  return {
    difficulty,
    budgets: { ...settings.budgets },
    requestTimeoutMs: settings.requestTimeoutMs,
    maxRetries: settings.maxRetries,
  };
}

function fixtureFromSession(session: SolverSession): CubeFixture {
  return {
    id: `fixture-${session.fixture.seed}-${session.fixture.scrambleLength}`,
    scrambleLength: session.fixture.scrambleLength,
    seed: session.fixture.seed,
    scramble: [...session.fixture.scramble],
    initialFacelets: session.fixture.initialFacelets,
    createdAt: Date.now(),
  };
}

function resetSessionForFixture(
  session: SolverSession,
  fixture: CubeFixture,
): SolverSession {
  return {
    ...session,
    fixture: {
      scrambleLength: fixture.scrambleLength,
      seed: fixture.seed,
      initialFacelets: fixture.initialFacelets,
      scramble: [...fixture.scramble],
    },
    status: "READY",
    terminationReason: null,
    currentFacelets: fixture.initialFacelets,
    executedMoves: [],
    requestCount: 0,
    httpAttemptCount: 0,
    startedAt: null,
    finishedAt: null,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalLatencyMs: 0,
    estimatedCostUsd: 0,
    errorMessage: null,
  };
}

export const useSessionStore = create<SessionState>()((set, get) => {
  const callbacks = (): RunnerCallbacks => ({
    onSession: (session) => set({ session }),
    onDecision: ({ session, record }) =>
      set((state) => {
        const records = [
          ...state.records.filter((entry) => entry.step !== record.step),
          record,
        ].sort((a, b) => a.step - b.step);
        return {
          session,
          records,
          memory: new DecisionMemory(
            session.id,
            session.fixture.initialFacelets,
            records,
          ),
        };
      }),
    onError: (error) => set({ error: describeSubQError(error) }),
    onRequestAttempt: ({ attempt }) =>
      set((state) => ({
        pendingAttempt: attempt,
        // A new request restarts the timer; retries keep it running.
        pendingSince: attempt === 1 ? Date.now() : (state.pendingSince ?? Date.now()),
      })),
  });

  const runnerOptions = (): RunnerOptions => {
    const settings = useSettingsStore.getState();
    const cfg = settings.llmConfig;
    const slot =
      settings.solverProvider === "llm" ? llmApiKeySlot(cfg.baseUrl) : "subq";
    return {
      repository: getRepository(),
      apiKey: useApiKeyStore.getState().apiKeys[slot] ?? "",
      provider: settings.solverProvider,
      llmBaseUrl: llmBaseUrlOrDefault(cfg.baseUrl),
      llmModel: llmModelOrDefault(cfg.model),
      llmProviderLabel: llmProviderLabel(cfg.baseUrl),
      llmMaxOutputTokens: cfg.maxOutputTokens,
      llmMaxTokenWindow: cfg.maxTokenWindow,
      llmReasoningEffort: cfg.reasoningEffort,
      callbacks: callbacks(),
    };
  };

  const launch = async (kind: "start" | "step"): Promise<void> => {
    const { session, busy } = get();
    if (!session || busy) return;
    if (kind === "start" ? !canStart(session) : !canStep(session)) return;
    const settings = useSettingsStore.getState();
    const cfg = settings.llmConfig;
    const slot =
      settings.solverProvider === "llm" ? llmApiKeySlot(cfg.baseUrl) : "subq";
    if (!useApiKeyStore.getState().apiKeys[slot]) {
      const keyLabel =
        settings.solverProvider === "llm"
          ? llmProviderLabel(cfg.baseUrl)
          : "SubQ";
      set({
        error: `Enter a ${keyLabel} API key before starting the solver.`,
      });
      return;
    }
    clearReplayTimer();
    set({
      busy: true,
      pauseRequested: false,
      error: null,
      selectedStep: null,
      replaying: false,
      pendingSince: Date.now(),
      pendingAttempt: 0,
    });
    try {
      if (kind === "start") {
        await startSessionRun(session.id, runnerOptions());
      } else {
        await stepSessionOnce(session.id, runnerOptions());
      }
    } catch (error) {
      set({
        error:
          error instanceof Error ? error.message : "The solver runner failed.",
      });
    } finally {
      set({
        busy: false,
        pauseRequested: false,
        pendingSince: null,
        pendingAttempt: 0,
      });
      await get().refresh();
    }
  };

  return {
    ready: false,
    initializing: false,
    session: null,
    records: [],
    memory: null,
    selectedStep: null,
    busy: false,
    pauseRequested: false,
    replaying: false,
    externalRunning: false,
    error: null,
    pendingSince: null,
    pendingAttempt: 0,

    initialize: async () => {
      if (get().ready || get().initializing) return;
      set({ initializing: true });
      const repository = getRepository();
      let sessions = await repository.listSessions();

      for (const session of sessions) {
        if (session.status !== "RUNNING") continue;
        try {
          const release = await acquireSessionLock(session.id);
          try {
            await repository.updateSession(
              { ...session, status: "INTERRUPTED" },
              session.revision,
            );
          } finally {
            release();
          }
        } catch {
          // Another tab holds the lock; leave it running.
        }
      }
      sessions = await repository.listSessions();

      let session = sessions[0];
      let externalRunning = false;
      if (!session) {
        const difficulty = useSettingsStore.getState().defaultDifficulty;
        session = createSolverSession(
          generateFixture(difficulty, randomSeed()),
          settingsForSession(difficulty),
        );
        await repository.createSession(session);
      } else if (session.status === "RUNNING") {
        externalRunning = true;
      }

      if (!externalRunning) {
        const settingsBudgets = useSettingsStore.getState().budgets;
        if (
          JSON.stringify(session.settings.budgets) !==
          JSON.stringify(settingsBudgets)
        ) {
          try {
            session = await repository.updateSession(
              {
                ...session,
                settings: {
                  ...session.settings,
                  budgets: { ...settingsBudgets },
                },
              },
              session.revision,
            );
          } catch {
            // Another tab changed the session; keep what was loaded.
          }
        }
      }

      const records = await repository.getDecisions(session.id);
      set({
        session,
        records,
        memory: new DecisionMemory(
          session.id,
          session.fixture.initialFacelets,
          records,
        ),
        selectedStep: null,
        externalRunning,
        ready: true,
        initializing: false,
      });
    },

    refresh: async () => {
      const current = get().session;
      if (!current) return;
      const repository = getRepository();
      const [session, records] = await Promise.all([
        repository.getSession(current.id),
        repository.getDecisions(current.id),
      ]);
      if (!session) return;
      const selected = get().selectedStep;
      set({
        session,
        records,
        memory: new DecisionMemory(
          session.id,
          session.fixture.initialFacelets,
          records,
        ),
        selectedStep:
          selected !== null && selected > records.length ? records.length : selected,
      });
    },

    createNewRun: async (difficulty) => {
      if (get().busy) return;
      clearReplayTimer();
      const level =
        difficulty ?? useSettingsStore.getState().defaultDifficulty;
      const fixture = generateFixture(level, randomSeed());
      const session = createSolverSession(
        fixture,
        settingsForSession(level),
      );
      await getRepository().createSession(session);
      set({
        session,
        records: [],
        memory: new DecisionMemory(session.id, session.fixture.initialFacelets, []),
        selectedStep: null,
        replaying: false,
        error: null,
        externalRunning: false,
      });
    },

    changeDifficulty: async (difficulty) => {
      if (get().busy) return;
      useSettingsStore.getState().setDefaultDifficulty(difficulty);
      const { session, records } = get();
      if (!session || records.length > 0 || session.status !== "READY") {
        await get().createNewRun(difficulty);
        return;
      }
      const fixture = generateFixture(difficulty, randomSeed());
      const next = resetSessionForFixture(session, fixture);
      const updated = await getRepository().updateSession(
        next,
        session.revision,
      );
      set({
        session: updated,
        records: [],
        memory: new DecisionMemory(
          updated.id,
          updated.fixture.initialFacelets,
          [],
        ),
        selectedStep: null,
        error: null,
      });
    },

    scramble: async () => {
      if (get().busy) return;
      const { session, records } = get();
      if (!session || records.length > 0 || session.status !== "READY") {
        await get().createNewRun(
          session?.fixture.scrambleLength ??
            useSettingsStore.getState().defaultDifficulty,
        );
        return;
      }
      const fixture = generateFixture(
        session.fixture.scrambleLength,
        randomSeed(),
      );
      const updated = await getRepository().updateSession(
        resetSessionForFixture(session, fixture),
        session.revision,
      );
      set({
        session: updated,
        records: [],
        memory: new DecisionMemory(
          updated.id,
          updated.fixture.initialFacelets,
          [],
        ),
        selectedStep: null,
        error: null,
      });
    },

    start: () => launch("start"),
    resume: () => launch("start"),
    step: () => launch("step"),

    pause: () => {
      const { session, busy } = get();
      if (!session || !busy) return;
      pauseSessionRun(session.id);
      set({ pauseRequested: true });
    },

    stop: async () => {
      const { session } = get();
      if (!session) return;
      clearReplayTimer();
      try {
        const stopped = await stopSessionRun(session.id, runnerOptions());
        if (stopped) set({ session: stopped });
      } catch (error) {
        set({
          error:
            error instanceof Error ? error.message : "Unable to stop the run.",
        });
      } finally {
        set({
          busy: false,
          pauseRequested: false,
          replaying: false,
        });
        await get().refresh();
      }
    },

    reset: async () => {
      if (get().busy) return;
      clearReplayTimer();
      const { session, records } = get();
      if (!session) return;
      if (records.length === 0) {
        const updated = await getRepository().updateSession(
          resetSessionForFixture(session, fixtureFromSession(session)),
          session.revision,
        );
        set({
          session: updated,
          records: [],
          memory: new DecisionMemory(
            updated.id,
            updated.fixture.initialFacelets,
            [],
          ),
          selectedStep: null,
          replaying: false,
          error: null,
        });
        return;
      }
      const fresh = createSolverSession(
        fixtureFromSession(session),
        session.settings,
      );
      await getRepository().createSession(fresh);
      set({
        session: fresh,
        records: [],
        memory: new DecisionMemory(fresh.id, fresh.fixture.initialFacelets, []),
        selectedStep: null,
        replaying: false,
        error: null,
        externalRunning: false,
      });
    },

    newRun: async () => {
      const { session } = get();
      await get().createNewRun(
        session?.fixture.scrambleLength ??
          useSettingsStore.getState().defaultDifficulty,
      );
    },

    selectStep: (step) => {
      const { records, replaying } = get();
      if (step !== null && (step < 0 || step > records.length)) return;
      if (replaying) clearReplayTimer();
      set({ selectedStep: step, replaying: false });
    },

    startReplay: () => {
      const { records, busy } = get();
      if (records.length === 0 || busy) return;
      clearReplayTimer();
      set({ selectedStep: 0, replaying: true });
      replayTimer = setInterval(() => {
        const state = useSessionStore.getState();
        if (!state.replaying) {
          clearReplayTimer();
          return;
        }
        const next = (state.selectedStep ?? 0) + 1;
        if (next > state.records.length) {
          clearReplayTimer();
          useSessionStore.setState({ replaying: false });
          return;
        }
        useSessionStore.setState({ selectedStep: next });
      }, Math.max(150, 800 / useSettingsStore.getState().animationSpeed));
    },

    stopReplay: () => {
      clearReplayTimer();
      set({ replaying: false });
    },

    applyBudgets: async (patch) => {
      useSettingsStore.getState().setBudgets(patch);
      const { session, busy } = get();
      if (!session || busy || session.status === "RUNNING") return;
      const updated = await getRepository().updateSession(
        {
          ...session,
          settings: {
            ...session.settings,
            budgets: { ...session.settings.budgets, ...patch },
          },
        },
        session.revision,
      );
      set({ session: updated });
    },

    applyRunnerSettings: async (patch) => {
      if (patch.requestTimeoutMs !== undefined) {
        useSettingsStore
          .getState()
          .setRequestTimeoutMs(patch.requestTimeoutMs);
      }
      if (patch.maxRetries !== undefined) {
        useSettingsStore.getState().setMaxRetries(patch.maxRetries);
      }
      const { session, busy } = get();
      if (!session || busy || session.status === "RUNNING") return;
      const updated = await getRepository().updateSession(
        {
          ...session,
          settings: {
            ...session.settings,
            requestTimeoutMs:
              patch.requestTimeoutMs ?? session.settings.requestTimeoutMs,
            maxRetries: patch.maxRetries ?? session.settings.maxRetries,
          },
        },
        session.revision,
      );
      set({ session: updated });
    },

    deleteSession: async (sessionId) => {
      if (get().busy || isSessionActive(sessionId)) return;
      await getRepository().deleteSession(sessionId);
      if (get().session?.id === sessionId) {
        set({ session: null, records: [], memory: null, selectedStep: null });
        await get().createNewRun();
      }
    },

    clearError: () => set({ error: null }),
  };
});

/** Load persisted memory tables for a session (used by results and exports). */
export async function loadSessionHistory(sessionId: string): Promise<{
  visits: StateVisit[];
  transitions: TransitionMemory[];
  cycles: DetectedCycle[];
}> {
  const repository = getRepository();
  const [visits, transitions, cycles] = await Promise.all([
    repository.getVisits(sessionId),
    repository.getTransitions(sessionId),
    repository.getCycles(sessionId),
  ]);
  return { visits, transitions, cycles };
}
