import { ACTIONS } from "@/engine/cube/cube-moves";
import { cubeEngine } from "@/engine/cube/cube-engine";
import type { CubeState } from "@/engine/cube/cube-state";
import type { DecisionCandidate } from "@/types/decision";
import type { DecisionMemory } from "./decision-memory";

/**
 * Generate the immediate successor of every legal action from the same state.
 * Candidates are never cumulative, scored, or sorted: the model makes the
 * semantic decision. The environment only reports factual observations.
 */
export function buildCandidates(
  currentState: CubeState,
  memory: DecisionMemory,
): DecisionCandidate[] {
  const currentKey = cubeEngine.serialize(currentState);

  return ACTIONS.map((action) => {
    const successor = cubeEngine.applyMove(currentState, action.move);
    const successorKey = cubeEngine.serialize(successor);

    return {
      actionId: action.id,
      move: action.move,
      resultingState: {
        facelets: successorKey,
        faces: cubeEngine.getFaceGrids(successor),
        cubies: cubeEngine.getCubies(successor),
      },
      observations: {
        previousVisits: memory.getVisitCount(successorKey),
        lastVisitedAtStep: memory.getLastVisit(successorKey),
        timesActionPreviouslyTakenFromThisState: memory.getTransitionCount(
          currentKey,
          action.id,
        ),
        returnsToPreviousState: successorKey === memory.previousStateKey,
        reachesTarget: cubeEngine.isSolved(successor),
      },
    };
  });
}
