import { newId } from "@/lib/ids";
import { DEFAULT_PRICING } from "@/lib/pricing";
import { APP_VERSION, PROMPT_VERSION } from "@/lib/version";
import { SUBQ_MODEL } from "@/types/subq";
import type { CubeFixture } from "@/engine/benchmark/fixtures";
import type {
  SessionSettings,
  SessionStatus,
  SolverSession,
  TerminationReason,
} from "@/types/session";
import { isTerminalStatus } from "@/types/session";

export function createSolverSession(
  fixture: CubeFixture,
  settings: SessionSettings,
): SolverSession {
  const now = Date.now();
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    status: "READY",
    terminationReason: null,
    revision: 0,
    fixture: {
      scrambleLength: fixture.scrambleLength,
      seed: fixture.seed,
      initialFacelets: fixture.initialFacelets,
      scramble: [...fixture.scramble],
    },
    settings,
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
    model: SUBQ_MODEL,
    appVersion: APP_VERSION,
    promptVersion: PROMPT_VERSION,
    pricing: DEFAULT_PRICING,
  };
}

export function canStart(session: SolverSession): boolean {
  return (
    session.status === "READY" ||
    session.status === "PAUSED" ||
    session.status === "INTERRUPTED"
  );
}

export function canPause(session: SolverSession): boolean {
  return session.status === "RUNNING";
}

export function canResume(session: SolverSession): boolean {
  return session.status === "PAUSED" || session.status === "INTERRUPTED";
}

export function canStep(session: SolverSession): boolean {
  return (
    session.status === "READY" ||
    session.status === "PAUSED" ||
    session.status === "INTERRUPTED"
  );
}

export function canStop(session: SolverSession): boolean {
  return (
    session.status === "RUNNING" ||
    session.status === "PAUSED" ||
    session.status === "INTERRUPTED"
  );
}

export function isRunnable(session: SolverSession): boolean {
  return !isTerminalStatus(session.status) && session.status !== "IDLE";
}

export function withStatus(
  session: SolverSession,
  status: SessionStatus,
  terminationReason: TerminationReason | null = null,
  now = Date.now(),
): SolverSession {
  const terminal = isTerminalStatus(status);
  return {
    ...session,
    status,
    terminationReason,
    updatedAt: now,
    startedAt:
      status === "RUNNING" && session.startedAt === null ? now : session.startedAt,
    finishedAt: terminal ? now : null,
  };
}

export function withStarted(
  session: SolverSession,
  now = Date.now(),
): SolverSession {
  return {
    ...session,
    status: "RUNNING",
    terminationReason: null,
    startedAt: session.startedAt ?? now,
    finishedAt: null,
    updatedAt: now,
    errorMessage: null,
  };
}

export function withPaused(
  session: SolverSession,
  now = Date.now(),
): SolverSession {
  return { ...session, status: "PAUSED", updatedAt: now };
}

export function withFinished(
  session: SolverSession,
  status: Extract<SessionStatus, "SOLVED" | "UNSOLVED" | "CANCELLED" | "ERROR">,
  terminationReason: TerminationReason | null,
  now = Date.now(),
): SolverSession {
  return {
    ...session,
    status,
    terminationReason,
    finishedAt: now,
    updatedAt: now,
  };
}

export function withError(
  session: SolverSession,
  message: string,
  now = Date.now(),
): SolverSession {
  return {
    ...withFinished(session, "ERROR", "PROVIDER_ERROR", now),
    errorMessage: message,
  };
}
