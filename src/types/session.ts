import type { CubeMove } from "@/engine/cube/cube-moves";

export const SESSION_STATUSES = [
  "IDLE",
  "READY",
  "RUNNING",
  "PAUSED",
  "SOLVED",
  "UNSOLVED",
  "CANCELLED",
  "ERROR",
  "INTERRUPTED",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const TERMINATION_REASONS = [
  "MOVE_LIMIT",
  "REQUEST_LIMIT",
  "TIME_LIMIT",
  "TOKEN_LIMIT",
  "COST_LIMIT",
  "USER_CANCELLED",
  "PROVIDER_ERROR",
] as const;

export type TerminationReason = (typeof TERMINATION_REASONS)[number];

export const TERMINAL_STATUSES: readonly SessionStatus[] = [
  "SOLVED",
  "UNSOLVED",
  "CANCELLED",
  "ERROR",
];

export function isTerminalStatus(status: SessionStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export interface ExecutionBudgets {
  maxMoves: number;
  maxRequests: number;
  maxTimeMs: number;
  maxInputTokens: number;
  maxCostUsd: number;
}

export const STANDARD_BUDGETS: ExecutionBudgets = {
  maxMoves: 200,
  maxRequests: 200,
  maxTimeMs: 30 * 60 * 1000,
  maxInputTokens: 4_000_000,
  maxCostUsd: 1,
};

/**
 * Long run: up to 1,000 model decisions, with time, token and cost limits set
 * beyond reach. The API key's quota, real charges and the model context window
 * still apply; Stop remains the only guard.
 */
export const LONG_RUN_BUDGETS: ExecutionBudgets = {
  maxMoves: 1_000,
  maxRequests: 1_000,
  maxTimeMs: Number.MAX_SAFE_INTEGER,
  maxInputTokens: Number.MAX_SAFE_INTEGER,
  maxCostUsd: Number.MAX_SAFE_INTEGER,
};

export const DEFAULT_BUDGETS: ExecutionBudgets = { ...LONG_RUN_BUDGETS };

const UNLIMITED_THRESHOLD = 1e12;

export function isUnlimitedBudget(value: number): boolean {
  return !Number.isFinite(value) || value >= UNLIMITED_THRESHOLD;
}

export function budgetsAreLongRun(budgets: ExecutionBudgets): boolean {
  return (
    budgets.maxMoves >= 1_000 &&
    budgets.maxRequests >= 1_000 &&
    isUnlimitedBudget(budgets.maxTimeMs) &&
    isUnlimitedBudget(budgets.maxInputTokens) &&
    isUnlimitedBudget(budgets.maxCostUsd)
  );
}

export interface PricingSnapshot {
  currency: "USD";
  inputPerMillionTokens: number;
  outputPerMillionTokens: number;
  source: string;
  capturedAt: string;
}

export interface SessionSettings {
  difficulty: number;
  budgets: ExecutionBudgets;
  requestTimeoutMs: number;
  maxRetries: number;
}

export interface SessionFixture {
  scrambleLength: number;
  seed: number;
  initialFacelets: string;
  /** Private local metadata. Never sent to the decision model. */
  scramble: CubeMove[];
}

export interface SolverSession {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: SessionStatus;
  terminationReason: TerminationReason | null;
  revision: number;
  fixture: SessionFixture;
  settings: SessionSettings;
  currentFacelets: string;
  executedMoves: CubeMove[];
  requestCount: number;
  httpAttemptCount: number;
  startedAt: number | null;
  finishedAt: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalLatencyMs: number;
  estimatedCostUsd: number;
  errorMessage: string | null;
  model: string;
  appVersion: string;
  promptVersion: string;
  pricing: PricingSnapshot;
}

export interface SessionSummary {
  id: string;
  createdAt: number;
  finishedAt: number | null;
  status: SessionStatus;
  terminationReason: TerminationReason | null;
  scrambleLength: number;
  solved: boolean;
  moves: number;
  requests: number;
  durationMs: number;
  medianLatencyMs: number | null;
  p95LatencyMs: number | null;
  inputTokens: number;
  estimatedCostUsd: number;
  repeatedStates: number;
  cycles: number;
  model: string;
  seed: number;
}
