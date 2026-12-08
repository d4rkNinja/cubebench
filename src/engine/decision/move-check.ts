import { cubeEngine } from "@/engine/cube/cube-engine";
import { stickerMatch } from "@/engine/cube/cube-metrics";
import type { CubieState, CubeState } from "@/engine/cube/cube-state";
import {
  getActionById,
  type ActionId,
  type CubeMove,
} from "@/engine/cube/cube-moves";

export interface MoveCheckResult {
  actionId: ActionId;
  move: CubeMove;
  resultingFacelets: string;
  resultingCubies: CubieState;
  matchPercent: number;
  deltaPercent: number;
  solved: boolean;
}

/**
 * Apply one proposed action to the current state and report the factual
 * outcome. This never corrects, ranks or replaces the proposed move: an
 * identifier outside the exact 18 legal actions returns null.
 */
export function checkMove(
  state: CubeState,
  actionId: string,
): MoveCheckResult | null {
  const action = getActionById(actionId);
  if (!action) return null;

  const resultingState = cubeEngine.applyMove(state, action.move);
  const matchPercent = stickerMatch(resultingState.facelets);

  return {
    actionId: action.id,
    move: action.move,
    resultingFacelets: cubeEngine.serialize(resultingState),
    resultingCubies: cubeEngine.getCubies(resultingState),
    matchPercent,
    deltaPercent: matchPercent - stickerMatch(state.facelets),
    solved: cubeEngine.isSolved(resultingState),
  };
}
