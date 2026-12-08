import { cubeEngine } from "@/engine/cube/cube-engine";
import { moveFace } from "@/engine/cube/cube-moves";
import type { Face } from "@/engine/cube/cube-state";
import { getCubies, piecePlacementStats } from "@/engine/cube/cube-validation";
import { median, percentile } from "@/lib/format";
import { estimateCostUsd } from "@/lib/pricing";
import type { DecisionRecord, DetectedCycle } from "@/types/decision";
import type { SessionSummary, SolverSession } from "@/types/session";
import { detectStateCycles } from "@/engine/decision/cycle-detector";

export interface StepMetrics {
  step: number;
  selectedProbability: number | null;
  confidence: number | null;
  entropy: number | null;
  normalizedEntropy: number | null;
  topTwoMargin: number | null;
}

export interface SessionMetrics {
  solved: boolean;
  executedMoves: number;
  apiRequests: number;
  executionTimeMs: number;
  latestLatencyMs: number | null;
  medianLatencyMs: number | null;
  p95LatencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  uniqueStates: number;
  repeatedStates: number;
  repeatedStateRatio: number;
  repeatedTransitions: number;
  detectedCycles: DetectedCycle[];
  longestIdenticalActionStreak: number;
  faceActionDistribution: Record<Face, number>;
  progress: {
    cornersPositioned: number;
    cornersOriented: number;
    edgesPositioned: number;
    edgesOriented: number;
  };
  stepMetrics: StepMetrics[];
}

function validDistribution(
  probabilities: Record<string, number> | null,
): Record<string, number> | null {
  if (!probabilities) return null;
  const entries = Object.entries(probabilities);
  if (entries.length === 0) return null;
  let sum = 0;
  for (const [, value] of entries) {
    if (!Number.isFinite(value) || value < 0) return null;
    sum += value;
  }
  if (sum <= 0) return null;
  return Object.fromEntries(entries.map(([key, value]) => [key, value / sum]));
}

export function probabilityEntropy(
  probabilities: Record<string, number> | null,
  optionCount = 18,
): { entropy: number; normalizedEntropy: number } | null {
  const distribution = validDistribution(probabilities);
  if (!distribution) return null;
  let entropy = 0;
  for (const value of Object.values(distribution)) {
    if (value > 0) entropy -= value * Math.log(value);
  }
  const maxEntropy = Math.log(optionCount);
  return {
    entropy,
    normalizedEntropy: maxEntropy > 0 ? entropy / maxEntropy : 0,
  };
}

export function topTwoMargin(
  probabilities: Record<string, number> | null,
): number | null {
  const distribution = validDistribution(probabilities);
  if (!distribution) return null;
  const sorted = Object.values(distribution).sort((a, b) => b - a);
  if (sorted.length < 2) return null;
  return sorted[0]! - sorted[1]!;
}

export function stepMetrics(record: DecisionRecord): StepMetrics {
  const entropy = probabilityEntropy(record.probabilities);
  return {
    step: record.step,
    selectedProbability: record.selectedProbability,
    confidence: record.confidence,
    entropy: entropy?.entropy ?? null,
    normalizedEntropy: entropy?.normalizedEntropy ?? null,
    topTwoMargin: topTwoMargin(record.probabilities),
  };
}

export function computeSessionMetrics(
  session: SolverSession,
  records: readonly DecisionRecord[],
): SessionMetrics {
  const ordered = [...records].sort((a, b) => a.step - b.step);
  const latencies = ordered.map((record) => record.latencyMs);
  const inputTokens = ordered.reduce(
    (sum, record) => sum + (record.inputTokens ?? 0),
    0,
  );
  const outputTokens = ordered.reduce(
    (sum, record) => sum + (record.outputTokens ?? 0),
    0,
  );

  const stateHistory = [
    session.fixture.initialFacelets,
    ...ordered.map((record) => record.stateAfter),
  ];
  const uniqueStates = new Set(stateHistory).size;
  const repeatedStates = stateHistory.length - uniqueStates;

  const transitionKeys = new Set<string>();
  let repeatedTransitions = 0;
  for (const record of ordered) {
    const key = `${record.stateBefore}|${record.selectedActionId}`;
    if (transitionKeys.has(key)) repeatedTransitions += 1;
    else transitionKeys.add(key);
  }

  const faceActionDistribution: Record<Face, number> = {
    U: 0,
    R: 0,
    F: 0,
    D: 0,
    L: 0,
    B: 0,
  };
  let streak = 0;
  let longestStreak = 0;
  ordered.forEach((record, index) => {
    faceActionDistribution[moveFace(record.selectedMove)] += 1;
    if (index > 0 && record.selectedMove === ordered[index - 1]!.selectedMove) {
      streak += 1;
    } else {
      streak = 1;
    }
    longestStreak = Math.max(longestStreak, streak);
  });

  const finalState = cubeEngine.deserialize(session.currentFacelets);
  const cubies = getCubies(session.currentFacelets);
  const placement = piecePlacementStats(cubies);

  const end = session.finishedAt ?? session.updatedAt;
  const start = session.startedAt ?? session.createdAt;

  return {
    solved: cubeEngine.isSolved(finalState),
    executedMoves: session.executedMoves.length,
    apiRequests: session.requestCount,
    executionTimeMs: Math.max(0, end - start),
    latestLatencyMs: latencies.length > 0 ? latencies[latencies.length - 1]! : null,
    medianLatencyMs: median(latencies),
    p95LatencyMs: percentile(latencies, 95),
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateCostUsd(inputTokens, session.pricing),
    uniqueStates,
    repeatedStates,
    repeatedStateRatio:
      ordered.length > 0 ? repeatedStates / ordered.length : 0,
    repeatedTransitions,
    detectedCycles: detectStateCycles(
      session.id,
      session.fixture.initialFacelets,
      ordered,
    ),
    longestIdenticalActionStreak: longestStreak,
    faceActionDistribution,
    progress: {
      cornersPositioned: placement.cornersPositioned,
      cornersOriented: placement.cornersOriented,
      edgesPositioned: placement.edgesPositioned,
      edgesOriented: placement.edgesOriented,
    },
    stepMetrics: ordered.map(stepMetrics),
  };
}

export function summarizeSession(
  session: SolverSession,
  records: readonly DecisionRecord[],
): SessionSummary {
  const metrics = computeSessionMetrics(session, records);
  return {
    id: session.id,
    createdAt: session.createdAt,
    finishedAt: session.finishedAt,
    status: session.status,
    terminationReason: session.terminationReason,
    scrambleLength: session.fixture.scrambleLength,
    solved: metrics.solved,
    moves: metrics.executedMoves,
    requests: metrics.apiRequests,
    durationMs: metrics.executionTimeMs,
    medianLatencyMs: metrics.medianLatencyMs,
    p95LatencyMs: metrics.p95LatencyMs,
    inputTokens: metrics.inputTokens,
    estimatedCostUsd: metrics.estimatedCostUsd,
    repeatedStates: metrics.repeatedStates,
    cycles: metrics.detectedCycles.length,
    model: session.model,
    seed: session.fixture.seed,
  };
}
