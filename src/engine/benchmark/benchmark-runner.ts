import type { SessionSummary } from "@/types/session";

export interface ScrambleLengthComparison {
  scrambleLength: number;
  runs: number;
  solved: number;
  unsolved: number;
  successRate: number | null;
  medianMoves: number | null;
  medianLatencyMs: number | null;
  totalInputTokens: number;
  totalEstimatedCostUsd: number;
}

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

/**
 * Compare completed runs at the same nominal scramble length. This reports the
 * exact number of runs and never excludes failures from the success rate.
 */
export function compareRunsByScrambleLength(
  summaries: readonly SessionSummary[],
): ScrambleLengthComparison[] {
  const groups = new Map<number, SessionSummary[]>();
  for (const summary of summaries) {
    const group = groups.get(summary.scrambleLength);
    if (group) group.push(summary);
    else groups.set(summary.scrambleLength, [summary]);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([scrambleLength, runs]) => {
      const solved = runs.filter((run) => run.solved).length;
      return {
        scrambleLength,
        runs: runs.length,
        solved,
        unsolved: runs.length - solved,
        successRate: runs.length > 0 ? solved / runs.length : null,
        medianMoves: medianOf(runs.map((run) => run.moves)),
        medianLatencyMs: medianOf(
          runs
            .map((run) => run.medianLatencyMs)
            .filter((value): value is number => value !== null),
        ),
        totalInputTokens: runs.reduce((sum, run) => sum + run.inputTokens, 0),
        totalEstimatedCostUsd: runs.reduce(
          (sum, run) => sum + run.estimatedCostUsd,
          0,
        ),
      };
    });
}
