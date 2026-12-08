import type { CubeMove } from "@/engine/cube/cube-moves";
import type { DecisionRecord, DetectedCycle } from "@/types/decision";

/**
 * Exact state-based cycle detection.
 *
 * A cycle exists whenever the cube returns to a configuration it has already
 * occupied. `startStep` and `endStep` are state-history indices: step 0 is the
 * initial state, step k is the state after decision k. The actions are the
 * committed moves between those two identical configurations.
 *
 * Cycles with the same starting state and action sequence are merged and their
 * occurrence count is incremented.
 */
export function detectStateCycles(
  sessionId: string,
  initialStateKey: string,
  records: readonly DecisionRecord[],
): DetectedCycle[] {
  const ordered = [...records].sort((a, b) => a.step - b.step);
  const stateHistory: string[] = [initialStateKey];
  for (const record of ordered) {
    stateHistory.push(record.stateAfter);
  }

  const occurrencesByState = new Map<string, number[]>();
  stateHistory.forEach((state, step) => {
    const list = occurrencesByState.get(state);
    if (list) list.push(step);
    else occurrencesByState.set(state, [step]);
  });

  const merged = new Map<string, DetectedCycle>();
  for (const [state, steps] of occurrencesByState) {
    if (steps.length < 2) continue;
    for (let index = 1; index < steps.length; index += 1) {
      const startStep = steps[index - 1]!;
      const endStep = steps[index]!;
      const actions = ordered
        .slice(startStep, endStep)
        .map((record) => record.selectedMove);
      if (actions.length === 0) continue;
      const key = `${state}|${actions.join(" ")}`;
      const existing = merged.get(key);
      if (existing) {
        existing.occurrences += 1;
        existing.endStep = Math.max(existing.endStep, endStep);
      } else {
        merged.set(key, {
          sessionId,
          startStep,
          endStep,
          startingState: state,
          endingState: state,
          actions: actions as CubeMove[],
          cycleLength: actions.length,
          occurrences: 1,
          kind: "state_repeat",
          note: `The sequence ${actions.join(", ")} returned the cube to an identical configuration.`,
        });
      }
    }
  }

  return [...merged.values()].sort((a, b) => b.endStep - a.endStep);
}
