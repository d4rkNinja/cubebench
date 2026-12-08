import type { SolverSession, TerminationReason } from "@/types/session";

export interface BudgetCheck {
  exceeded: boolean;
  reason: TerminationReason | null;
  detail: string | null;
}

export function checkExecutionBudget(
  session: SolverSession,
  now = Date.now(),
): BudgetCheck {
  const { budgets } = session.settings;

  if (session.executedMoves.length >= budgets.maxMoves) {
    return {
      exceeded: true,
      reason: "MOVE_LIMIT",
      detail: `Move budget reached (${budgets.maxMoves}).`,
    };
  }
  if (session.requestCount >= budgets.maxRequests) {
    return {
      exceeded: true,
      reason: "REQUEST_LIMIT",
      detail: `Request budget reached (${budgets.maxRequests}).`,
    };
  }
  const elapsed = session.startedAt === null ? 0 : now - session.startedAt;
  if (elapsed >= budgets.maxTimeMs) {
    return {
      exceeded: true,
      reason: "TIME_LIMIT",
      detail: "Time budget reached.",
    };
  }
  if (session.totalInputTokens >= budgets.maxInputTokens) {
    return {
      exceeded: true,
      reason: "TOKEN_LIMIT",
      detail: `Input token budget reached (${budgets.maxInputTokens}).`,
    };
  }
  if (session.estimatedCostUsd >= budgets.maxCostUsd) {
    return {
      exceeded: true,
      reason: "COST_LIMIT",
      detail: `Cost budget reached ($${budgets.maxCostUsd.toFixed(2)}).`,
    };
  }
  return { exceeded: false, reason: null, detail: null };
}

export function remainingMoves(session: SolverSession): number {
  return Math.max(
    0,
    session.settings.budgets.maxMoves - session.executedMoves.length,
  );
}

export function remainingRequests(session: SolverSession): number {
  return Math.max(0, session.settings.budgets.maxRequests - session.requestCount);
}

export function elapsedMs(session: SolverSession, now = Date.now()): number {
  if (session.startedAt === null) return 0;
  return Math.max(0, (session.finishedAt ?? now) - session.startedAt);
}
