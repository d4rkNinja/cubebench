import { cubeEngine } from "@/engine/cube/cube-engine";
import { stickerMatch } from "@/engine/cube/cube-metrics";
import type { SolverSession } from "@/types/session";
import type { DecisionMemory } from "./decision-memory";

/**
 * Full state history for the LLM prompt: every state visited so far with the
 * % achieved (sticker-match vs the solved cube) at each step. This is
 * observation only: nothing here ranks, scores for selection, or prunes the
 * legal actions. The full candidate data stays available to the Snap path.
 * The leader advances only from committed DecisionRecords, never from a
 * tool-result guess.
 */
export function buildLlmContext(
  session: SolverSession,
  memory: DecisionMemory,
): string {
  const current = cubeEngine.deserialize(session.currentFacelets);
  const currentKey = cubeEngine.serialize(current);
  const cubies = cubeEngine.getCubies(current);

  const placed = (pieces: typeof cubies.corners) =>
    pieces.filter((p) => p.position === p.targetPosition).length;
  const oriented = (pieces: typeof cubies.corners) =>
    pieces.filter((p) => p.orientation === 0).length;

  const pct = (state: string) => stickerMatch(state);

  const leader = memory.stateHistory.reduce(
    (best, state, idx) => {
      const p = pct(state);
      return p > best.pct ? { pct: p, step: idx } : best;
    },
    { pct: -1, step: 0 },
  );

  const lines = memory.stateHistory.map((state, idx) => {
    const record = memory.records[idx - 1];
    const via = record ? ` via ${record.selectedMove}` : "";
    return `step ${idx}: ${state} - ${pct(state)}% achieved${via}`;
  });

  return [
    "STATE HISTORY (every state so far, oldest first; % achieved = sticker match vs solved cube):",
    ...lines,
    "",
    "CURRENT SUMMARY (facts only):",
    `state: ${currentKey}`,
    `match vs solved: ${pct(currentKey)}% achieved`,
    `best so far: ${leader.pct}% achieved at step ${leader.step}`,
    `corners placed ${placed(cubies.corners)}/8, oriented ${oriented(cubies.corners)}/8; edges placed ${placed(cubies.edges)}/12, oriented ${oriented(cubies.edges)}/12`,
    `unique states visited: ${memory.uniqueStateCount}; repeated states: ${memory.repeatedStateCount}; detected cycles: ${memory.cycles.length}`,
    memory.cycles.length > 0
      ? `known cycles (step ranges): ${memory.cycles
          .slice(0, 4)
          .map((c) => `${c.startStep}-${c.endStep}`)
          .join(", ")}`
      : "known cycles: none",
    "",
    "NOTES:",
    "- Pass one or many moves to move_cube; it applies them and returns the new state with % achieved.",
    "- A move that solves the cube returns solved=true and 100% achieved.",
    "- Judge algorithms at their completion boundary, not mid-sequence.",
  ].join("\n");
}

/** Compact summary of the current decision memory, facts only. */
export interface CompactSolverContext {
  currentState: string;
  currentStep: number;
  matchPercent: number;
  bestPercent: number;
  cornersPlaced: number;
  cornersOriented: number;
  edgesPlaced: number;
  edgesOriented: number;
  uniqueStates: number;
  repeatedStates: number;
  cycles: number;
  recentMoves: string[];
  lastMove: string | null;
  movesSinceBest: number;
}

/**
 * Compact per-turn context for stateful follow-ups. The full state history
 * stays in IndexedDB (and in the first turn of a stateful conversation); a
 * chained turn only needs the current state, the last moves and the loop
 * facts, because the server replays the earlier turns itself.
 */
export function buildCompactSolverContext(
  session: SolverSession,
  memory: DecisionMemory,
): CompactSolverContext {
  const current = cubeEngine.deserialize(session.currentFacelets);
  const currentKey = cubeEngine.serialize(current);
  const cubies = cubeEngine.getCubies(current);
  const placed = (pieces: typeof cubies.corners) =>
    pieces.filter((p) => p.position === p.targetPosition).length;
  const oriented = (pieces: typeof cubies.corners) =>
    pieces.filter((p) => p.orientation === 0).length;
  const pct = (state: string) => stickerMatch(state);

  let bestStep = 0;
  let bestPercent = pct(memory.stateHistory[0] ?? currentKey);
  memory.stateHistory.forEach((state, idx) => {
    const p = pct(state);
    if (p > bestPercent) {
      bestPercent = p;
      bestStep = idx;
    }
  });

  const records = memory.records;
  return {
    currentState: currentKey,
    currentStep: records.length,
    matchPercent: pct(currentKey),
    bestPercent,
    cornersPlaced: placed(cubies.corners),
    cornersOriented: oriented(cubies.corners),
    edgesPlaced: placed(cubies.edges),
    edgesOriented: oriented(cubies.edges),
    uniqueStates: memory.uniqueStateCount,
    repeatedStates: memory.repeatedStateCount,
    cycles: memory.cycles.length,
    recentMoves: records.slice(-12).map((r) => r.selectedMove),
    lastMove: records.length > 0 ? records[records.length - 1]!.selectedMove : null,
    movesSinceBest: records.length - bestStep,
  };
}

/** Render the compact context as the follow-up turn sent to the model. */
export function buildCompactTurnInput(
  ctx: CompactSolverContext,
  remainingMoveBudget?: number,
): string {
  return [
    `CONTINUATION TURN ${ctx.currentStep}: your previous move(s) were executed.`,
    `currentState: ${ctx.currentState}`,
    `match: ${ctx.matchPercent}% achieved (best ${ctx.bestPercent}%); corners placed ${ctx.cornersPlaced}/8 oriented ${ctx.cornersOriented}/8; edges placed ${ctx.edgesPlaced}/12 oriented ${ctx.edgesOriented}/12`,
    `unique states: ${ctx.uniqueStates}; repeated states: ${ctx.repeatedStates}; cycles: ${ctx.cycles}; moves since best: ${ctx.movesSinceBest}`,
    `last move: ${ctx.lastMove ?? "(none yet)"}; recent moves: ${ctx.recentMoves.join(" ") || "(none)"}`,
    remainingMoveBudget !== undefined ? `moves remaining: ${remainingMoveBudget}` : "",
    "Percentage is descriptive only: a valid algorithm can dip mid-sequence. Judge at the completion boundary and avoid revisiting states.",
    "Call move_cube now with your next chosen move(s).",
  ]
    .filter((line) => line !== "")
    .join("\n");
}
