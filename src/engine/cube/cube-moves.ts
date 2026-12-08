import type { Face } from "./cube-state";

/** The 18 legal face turns, in the order used throughout the application. */
export const MOVES = [
  "U",
  "U'",
  "U2",
  "R",
  "R'",
  "R2",
  "F",
  "F'",
  "F2",
  "D",
  "D'",
  "D2",
  "L",
  "L'",
  "L2",
  "B",
  "B'",
  "B2",
] as const;

export type CubeMove = (typeof MOVES)[number];

export const ACTIONS = [
  { id: "UP_CW", move: "U" },
  { id: "UP_CCW", move: "U'" },
  { id: "UP_180", move: "U2" },

  { id: "RIGHT_CW", move: "R" },
  { id: "RIGHT_CCW", move: "R'" },
  { id: "RIGHT_180", move: "R2" },

  { id: "FRONT_CW", move: "F" },
  { id: "FRONT_CCW", move: "F'" },
  { id: "FRONT_180", move: "F2" },

  { id: "DOWN_CW", move: "D" },
  { id: "DOWN_CCW", move: "D'" },
  { id: "DOWN_180", move: "D2" },

  { id: "LEFT_CW", move: "L" },
  { id: "LEFT_CCW", move: "L'" },
  { id: "LEFT_180", move: "L2" },

  { id: "BACK_CW", move: "B" },
  { id: "BACK_CCW", move: "B'" },
  { id: "BACK_180", move: "B2" },
] as const;

export type ActionId = (typeof ACTIONS)[number]["id"];

export interface ActionDefinition {
  readonly id: ActionId;
  readonly move: CubeMove;
}

export const ACTION_IDS = ACTIONS.map((action) => action.id) as ActionId[];

const ACTION_BY_ID = new Map<string, ActionDefinition>(
  ACTIONS.map((action): [string, ActionDefinition] => [action.id, action]),
);

const ACTION_BY_MOVE = new Map<CubeMove, ActionDefinition>(
  ACTIONS.map((action): [CubeMove, ActionDefinition] => [action.move, action]),
);

/** Exact identifier lookup. Never substring matching. */
export function getActionById(id: string): ActionDefinition | undefined {
  return ACTION_BY_ID.get(id);
}

export function requireActionById(id: string): ActionDefinition {
  const action = ACTION_BY_ID.get(id);
  if (!action) {
    throw new Error(`Unknown action identifier: ${id}`);
  }
  return action;
}

export function getActionByMove(move: CubeMove): ActionDefinition {
  const action = ACTION_BY_MOVE.get(move);
  if (!action) {
    throw new Error(`No action identifier for move: ${move}`);
  }
  return action;
}

export function moveToActionId(move: CubeMove): ActionId {
  return getActionByMove(move).id;
}

export function actionIdToMove(id: string): CubeMove {
  return requireActionById(id).move;
}

export function moveFace(move: CubeMove): Face {
  return move[0] as Face;
}

export function isCubeMove(value: string): value is CubeMove {
  return (MOVES as readonly string[]).includes(value);
}

/** Inverse of a move under the half-turn metric. */
export function invertMove(move: CubeMove): CubeMove {
  if (move.endsWith("2")) return move;
  if (move.endsWith("'")) return move.slice(0, -1) as CubeMove;
  return `${move}'` as CubeMove;
}

/** Quarter-turn count of a move: 1, 2 or 3 (counter-clockwise is 3). */
export function moveQuarterTurns(move: CubeMove): 1 | 2 | 3 {
  if (move.endsWith("2")) return 2;
  if (move.endsWith("'")) return 3;
  return 1;
}

export const ACTION_DESCRIPTIONS: Record<ActionId, string> = {
  UP_CW: "U — clockwise quarter turn of the upper face",
  UP_CCW: "U' — counter-clockwise quarter turn of the upper face",
  UP_180: "U2 — half turn of the upper face",
  RIGHT_CW: "R — clockwise quarter turn of the right face",
  RIGHT_CCW: "R' — counter-clockwise quarter turn of the right face",
  RIGHT_180: "R2 — half turn of the right face",
  FRONT_CW: "F — clockwise quarter turn of the front face",
  FRONT_CCW: "F' — counter-clockwise quarter turn of the front face",
  FRONT_180: "F2 — half turn of the front face",
  DOWN_CW: "D — clockwise quarter turn of the down face",
  DOWN_CCW: "D' — counter-clockwise quarter turn of the down face",
  DOWN_180: "D2 — half turn of the down face",
  LEFT_CW: "L — clockwise quarter turn of the left face",
  LEFT_CCW: "L' — counter-clockwise quarter turn of the left face",
  LEFT_180: "L2 — half turn of the left face",
  BACK_CW: "B — clockwise quarter turn of the back face",
  BACK_CCW: "B' — counter-clockwise quarter turn of the back face",
  BACK_180: "B2 — half turn of the back face",
};
