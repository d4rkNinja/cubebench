import { stickerMatch } from "@/engine/cube/cube-metrics";
import type { CubeMove } from "@/engine/cube/cube-moves";
import type { DecisionRecord } from "@/types/decision";
import type { SolverSession } from "@/types/session";

/** Number of committed moves currently displayed. Null selection means live. */
export function viewStep(
  records: readonly DecisionRecord[],
  selectedStep: number | null,
): number {
  return selectedStep ?? records.length;
}

export function faceletsAtStep(
  session: SolverSession,
  records: readonly DecisionRecord[],
  step: number,
): string {
  if (step <= 0) return session.fixture.initialFacelets;
  return records[step - 1]?.stateAfter ?? session.currentFacelets;
}

export function movesAtStep(
  session: SolverSession,
  step: number,
): CubeMove[] {
  return session.executedMoves.slice(0, Math.max(0, step));
}

/** Record for a selected step (1-based), or the latest record in live mode. */
export function recordAtStep(
  records: readonly DecisionRecord[],
  selectedStep: number | null,
): DecisionRecord | null {
  if (selectedStep === null) return records[records.length - 1] ?? null;
  if (selectedStep <= 0) return null;
  return records[selectedStep - 1] ?? null;
}

export function isLive(selectedStep: number | null): boolean {
  return selectedStep === null;
}

/**
 * Percentage of the 54 stickers that match the solved cube. Re-exported from
 * the engine metric so existing imports from this module keep working.
 */
export { stickerMatch };

export interface MatchPoint {
  step: number;
  percent: number;
  /** Change in percentage points compared with the previous step. */
  delta: number;
}

/** Match percentage for the initial state and every committed step. */
export function matchSeries(
  session: SolverSession,
  records: readonly DecisionRecord[],
): MatchPoint[] {
  let previous = stickerMatch(session.fixture.initialFacelets);
  const points: MatchPoint[] = [{ step: 0, percent: previous, delta: 0 }];
  records.forEach((record, index) => {
    const percent = stickerMatch(record.stateAfter);
    points.push({ step: index + 1, percent, delta: percent - previous });
    previous = percent;
  });
  return points;
}

/** Match percentage at one step, without walking the whole run. */
export function matchAtStep(
  session: SolverSession,
  records: readonly DecisionRecord[],
  step: number,
): MatchPoint {
  const clamped = Math.max(0, Math.min(step, records.length));
  const percent = stickerMatch(faceletsAtStep(session, records, clamped));
  const previousPercent = stickerMatch(
    faceletsAtStep(session, records, Math.max(0, clamped - 1)),
  );
  return {
    step: clamped,
    percent,
    delta: clamped === 0 ? 0 : percent - previousPercent,
  };
}
