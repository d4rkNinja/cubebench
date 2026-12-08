import { cubeEngine } from "@/engine/cube/cube-engine";
import { ACTION_DESCRIPTIONS } from "@/engine/cube/cube-moves";
import { FACE_ORIENTATION, SOLVED_FACELETS } from "@/engine/cube/cube-state";
import type { DecisionRequest } from "@/types/decision";
import type { SolverSession } from "@/types/session";
import { SUBQ_MODEL } from "@/types/subq";
import type { MoveCheckResult } from "./move-check";

/**
 * Ordered correctness scale for one proposed move. Index 0 is the worst score
 * and index 4 the best. The levels describe the outcome only; they name no
 * solving method.
 */
export const MOVE_SCORE_LEGEND: readonly string[] = [
  "0: Counterproductive. The move undoes clear progress or leaves the cube harder to solve.",
  "1: Poor. The move offers little benefit and creates new problems.",
  "2: Neutral. The move neither clearly helps nor clearly hurts.",
  "3: Good. The move makes clear progress toward the solved state.",
  "4: Correct. The move is the right continuation toward solving the cube.",
];

const MOVE_SCORE_INSTRUCTIONS = `A proposed move has already been applied to the cube. The factual outcome in this request is the exact configuration produced by that move; it is not a prediction.

Rate how correct and helpful the move is for solving the cube from the current configuration.

Use the target configuration and the physical positions, identities, and orientations of the corner and edge pieces. A move may temporarily disturb correctly placed pieces to prepare later progress, so judge how much it advances the solve rather than only how many stickers match immediately.

The match percentage counts the stickers equal to the target, and the match delta is the change this move causes. Solved is true only when the resulting configuration is exactly the target.

Return exactly one score from the legend, ordered from 0 (worst) to 4 (best).`;

/**
 * Build the request that asks the model to score one proposed move. The move
 * is applied locally first, so the model only judges the factual outcome and
 * never receives the original scramble.
 */
export function buildMoveScoreRequest(
  session: SolverSession,
  check: MoveCheckResult,
): DecisionRequest {
  const currentState = cubeEngine.deserialize(session.currentFacelets);

  return {
    model: SUBQ_MODEL,
    state: {
      task: {
        puzzle: "Standard 3x3 Rubik's Cube",
        objective:
          "Restore every corner and edge piece to its correct position and orientation.",
        decision_rule: "Score one proposed move.",
        metric:
          "Half-turn metric. Every legal face rotation counts as one move.",
      },
      coordinate_convention: {
        face_order: ["U", "R", "F", "D", "L", "B"],
        rotation:
          "Clockwise means clockwise when viewing the rotated face directly from outside.",
        face_orientation: FACE_ORIENTATION,
      },
      target_state: {
        facelets: SOLVED_FACELETS,
      },
      current_configuration: {
        facelets: session.currentFacelets,
        faces: cubeEngine.getFaceGrids(currentState),
        cubies: cubeEngine.getCubies(currentState),
      },
      proposed_move: {
        action_id: check.actionId,
        notation: check.move,
        description: ACTION_DESCRIPTIONS[check.actionId],
      },
      factual_outcome: {
        resulting_facelets: check.resultingFacelets,
        resulting_cubies: check.resultingCubies,
        match_percent: check.matchPercent,
        match_delta: check.deltaPercent,
        solved: check.solved,
      },
    },
    questions: {
      move_score: {
        type: "score",
        instructions: MOVE_SCORE_INSTRUCTIONS,
        criteria: [...MOVE_SCORE_LEGEND],
      },
    },
  };
}
