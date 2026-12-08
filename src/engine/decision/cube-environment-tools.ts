/**
 * Read-only observation and simulation helpers for one cube-solving step.
 *
 * Guarantee: these tools are read-only observation/simulator helpers. None of
 * them executes a move or chooses/ranks moves. `simulate_move` only projects a
 * move's outcome, and `submit_move` (see SUBMIT_MOVE_TOOL) only records the
 * model's own choice.
 */

import { applyMoves } from "@/engine/cube/cube-engine";
import { isCubeMove } from "@/engine/cube/cube-moves";
import { stickerMatch } from "@/engine/cube/cube-metrics";
import { deserialize, serialize } from "@/engine/cube/cube-serialization";
import {
  CORNER_POSITIONS,
  EDGE_POSITIONS,
  SOLVED_FACELETS,
  type CubieState,
  type PieceState,
} from "@/engine/cube/cube-state";
import { ACTION_IDS, type CubeMove } from "@/engine/cube/cube-moves";
import { getCubies } from "@/engine/cube/cube-validation";
import { checkMove } from "@/engine/decision/move-check";
import type { DecisionRecord } from "@/types/decision";

export interface PieceInspectionFound {
  found: true;
  piece: PieceState;
}

export interface PieceInspectionMissing {
  found: false;
  error: string;
}

export type PieceInspection = PieceInspectionFound | PieceInspectionMissing;

export interface MoveSimulationSuccess {
  ok: true;
  resultingState: string;
  matchPercent: number;
  deltaPercent: number;
  solved: boolean;
}

export interface MoveSimulationFailure {
  ok: false;
  error: string;
}

export type MoveSimulation = MoveSimulationSuccess | MoveSimulationFailure;

export interface SequenceSimulationSuccess {
  ok: true;
  resultingState: string;
  matchPercent: number;
  solved: boolean;
  cubies: CubieState;
}

export interface SequenceSimulationFailure {
  ok: false;
  error: string;
}

export type SequenceSimulation =
  | SequenceSimulationSuccess
  | SequenceSimulationFailure;

export interface HistoryEntry {
  step: number;
  actionId: string;
  move: CubeMove;
  resultingState: string;
}

/**
 * Read-only view of one cube state plus the decision records committed so far.
 * No method applies a move to the current state.
 */
export interface CubeEnvironment {
  getCurrentState(): string;
  getActionIds(): string[];
  inspectPiece(position: string): PieceInspection;
  simulateMove(actionId: string): MoveSimulation;
  simulateMoves(moves: string[]): SequenceSimulation;
  /** Apply the model's chosen moves (one or many) and report the new state + % achieved. */
  moveCube(moves: string[]): MoveCubeResult;
  getHistory(limit?: number): HistoryEntry[];
}

export interface MoveCubeSuccess {
  ok: true;
  appliedMoves: string[];
  resultingState: string;
  /** Descriptive sticker-match percentage vs the solved cube ("50% achieved"). */
  progressPercent: number;
  solved: boolean;
}

export interface MoveCubeFailure {
  ok: false;
  error: string;
}

export type MoveCubeResult = MoveCubeSuccess | MoveCubeFailure;

export interface CubeEnvironmentParams {
  currentState: string;
  records?: readonly DecisionRecord[];
  /** Step annotation for the caller; it does not alter the readable state or history. */
  currentStep?: number;
}

export interface ToolParameterSchema {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: ToolParameterSchema;
  };
}

const CORNER_POSITION_SET: ReadonlySet<string> = new Set(CORNER_POSITIONS);
const EDGE_POSITION_SET: ReadonlySet<string> = new Set(EDGE_POSITIONS);

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unknownPositionError(position: string): string {
  return [
    `Unknown position "${position}".`,
    `Corner positions: ${CORNER_POSITIONS.join(", ")}.`,
    `Edge positions: ${EDGE_POSITIONS.join(", ")}.`,
  ].join(" ");
}

function resultSolved(facelets: string): boolean {
  return facelets === SOLVED_FACELETS;
}

function readCubies(facelets: string): CubieState | null {
  try {
    return getCubies(facelets);
  } catch {
    return null;
  }
}

/**
 * Build a read-only environment over one state. The environment never mutates
 * `currentState`; simulations are pure projections of what a move would do.
 */
export function createCubeEnvironment(
  params: CubeEnvironmentParams,
): CubeEnvironment {
  const currentState = params.currentState;
  const records: readonly DecisionRecord[] = params.records ?? [];

  return {
    getCurrentState(): string {
      return currentState;
    },

    getActionIds(): string[] {
      return [...ACTION_IDS];
    },

    inspectPiece(position: string): PieceInspection {
      const isCorner = CORNER_POSITION_SET.has(position);
      const isEdge = EDGE_POSITION_SET.has(position);
      if (!isCorner && !isEdge) {
        return { found: false, error: unknownPositionError(position) };
      }

      const cubies = readCubies(currentState);
      if (!cubies) {
        return {
          found: false,
          error: `Cannot inspect pieces: the current state is not a valid cube state.`,
        };
      }

      const piece = isCorner
        ? cubies.corners.find((corner) => corner.position === position)
        : cubies.edges.find((edge) => edge.position === position);
      if (!piece) {
        return {
          found: false,
          error: `No piece found at position "${position}".`,
        };
      }
      return { found: true, piece };
    },

    simulateMove(actionId: string): MoveSimulation {
      try {
        const result = checkMove(deserialize(currentState), actionId);
        if (!result) {
          return {
            ok: false,
            error: `Unknown action identifier "${actionId}". Legal action identifiers: ${ACTION_IDS.join(", ")}.`,
          };
        }
        return {
          ok: true,
          resultingState: result.resultingFacelets,
          matchPercent: result.matchPercent,
          deltaPercent: result.deltaPercent,
          solved: result.solved,
        };
      } catch (error) {
        return { ok: false, error: describeError(error) };
      }
    },

    simulateMoves(moves: string[]): SequenceSimulation {
      try {
        if (!Array.isArray(moves) || moves.length === 0) {
          return { ok: false, error: "Provide at least one move to simulate." };
        }
        if (moves.length > 24) {
          return {
            ok: false,
            error: `Sequence too long (${moves.length} moves); simulate at most 24 at once.`,
          };
        }
        for (const move of moves) {
          if (typeof move !== "string" || !isCubeMove(move)) {
            return {
              ok: false,
              error: `Unknown move "${String(move)}". Use Singmaster notation: ${["U", "U'", "U2", "R", "R'", "R2", "F", "F'", "F2", "D", "D'", "D2", "L", "L'", "L2", "B", "B'", "B2"].join(", ")}.`,
            };
          }
        }
        const resulting = applyMoves(
          deserialize(currentState),
          [...moves] as CubeMove[],
        );
        const resultingFacelets = serialize(resulting);
        return {
          ok: true,
          resultingState: resultingFacelets,
          matchPercent: stickerMatch(resultingFacelets),
          solved: resultSolved(resultingFacelets),
          cubies: getCubies(resultingFacelets),
        };
      } catch (error) {
        return { ok: false, error: describeError(error) };
      }
    },

    moveCube(moves: string[]): MoveCubeResult {
      try {
        if (!Array.isArray(moves) || moves.length === 0) {
          return { ok: false, error: "Provide at least one move for move_cube." };
        }
        if (moves.length > 24) {
          return {
            ok: false,
            error: `Too many moves at once (${moves.length}); pass at most 24 moves per move_cube call.`,
          };
        }
        for (const move of moves) {
          if (typeof move !== "string" || !isCubeMove(move)) {
            return {
              ok: false,
              error: `Unknown move "${String(move)}". Use Singmaster notation: ${["U", "U'", "U2", "R", "R'", "R2", "F", "F'", "F2", "D", "D'", "D2", "L", "L'", "L2", "B", "B'", "B2"].join(", ")}.`,
            };
          }
        }
        const resulting = applyMoves(
          deserialize(currentState),
          [...moves] as CubeMove[],
        );
        const resultingFacelets = serialize(resulting);
        return {
          ok: true,
          appliedMoves: [...moves],
          resultingState: resultingFacelets,
          progressPercent: stickerMatch(resultingFacelets),
          solved: resultSolved(resultingFacelets),
        };
      } catch (error) {
        return { ok: false, error: describeError(error) };
      }
    },

    getHistory(limit?: number): HistoryEntry[] {
      try {
        const entries: HistoryEntry[] = records
          .map((record) => ({
            step: record.step,
            actionId: record.selectedActionId,
            move: record.selectedMove,
            resultingState: record.stateAfter,
          }))
          .sort((first, second) => first.step - second.step);

        if (limit === undefined || !Number.isFinite(limit)) return entries;

        const count = Math.max(0, Math.floor(limit));
        return entries.slice(Math.max(0, entries.length - count));
      } catch {
        return [];
      }
    },
  };
}

const ACTION_ID_ENUM: string[] = [...ACTION_IDS];

/**
 * OpenAI-format function schemas for the four read-only tools. They observe or
 * simulate only; none of them executes a move or chooses/ranks moves.
 */
export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "get_current_state",
      description:
        "Read the current 54-facelet cube state (U, R, F, D, L, B face order). Read-only observation: it never executes or chooses a move.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "inspect_piece",
      description:
        "Read the corner or edge piece currently occupying a position, including its identity, stickers and orientation. Read-only observation: it never executes or chooses a move.",
      parameters: {
        type: "object",
        properties: {
          position: {
            type: "string",
            description: `Piece position. Corner positions: ${CORNER_POSITIONS.join(", ")}. Edge positions: ${EDGE_POSITIONS.join(", ")}.`,
          },
        },
        required: ["position"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "simulate_move",
      description:
        "Simulate one legal action on the current state and report the resulting state, the solved-sticker match percentage, its delta and whether the cube would be solved. Simulation only: it never executes the move.",
      parameters: {
        type: "object",
        properties: {
          actionId: {
            type: "string",
            enum: ACTION_ID_ENUM,
            description: "One of the 18 legal action identifiers.",
          },
        },
        required: ["actionId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "simulate_moves",
      description:
        "Simulate a short sequence of Singmaster moves (e.g. [\"R\", \"U\", \"R'\", \"U'\"]) from the current state and report the resulting state, cubie positions/orientations, match percentage and solved flag. Use this to verify a complete algorithm before committing its moves one per turn. Simulation only: nothing is executed.",
      parameters: {
        type: "object",
        properties: {
          moves: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            maxItems: 24,
            description:
              "Moves in Singmaster notation: U, U', U2, R, R', R2, F, F', F2, D, D', D2, L, L', L2, B, B', B2.",
          },
        },
        required: ["moves"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_history",
      description:
        "Read the recorded decision history, oldest first, optionally limited to the most recent entries. Read-only observation: it never executes or chooses a move.",
      parameters: {
        type: "object",
        properties: {
          limit: {
            type: "integer",
            minimum: 1,
            description: "Return only the most recent N entries.",
          },
        },
        additionalProperties: false,
      },
    },
  },
];

/**
 * The only tool that records an intent: it stores the model's own chosen move.
 * It does not choose, rank or execute moves.
 * @deprecated Kept for schema compatibility; the LLM path uses MOVE_CUBE_TOOL.
 */
export const SUBMIT_MOVE_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "submit_move",
    description:
      "Record the model's own chosen move. This tool only records the choice; it does not choose, rank or execute moves.",
    parameters: {
      type: "object",
      properties: {
        actionId: {
          type: "string",
          enum: ACTION_ID_ENUM,
          description: "One of the 18 legal action identifiers.",
        },
        rationale: {
          type: "string",
          description: "Optional short explanation of the choice.",
        },
      },
      required: ["actionId"],
      additionalProperties: false,
    },
  },
};

/**
 * The single LLM tool: the model passes one or many moves (Singmaster
 * notation), the tool applies exactly those moves to the current state and
 * returns the new state with the % achieved. It chooses and ranks nothing.
 */
export const MOVE_CUBE_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "move_cube",
    description:
      "Apply one or many Singmaster moves (e.g. [\"R\"], [\"R\", \"U\", \"R'\", \"U'\"]) to the cube and return the resulting state and the % achieved (sticker match vs solved). This is the only tool: pass your chosen move(s) here.",
    parameters: {
      type: "object",
      properties: {
        moves: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 24,
          description:
            "Moves in Singmaster notation: U, U', U2, R, R', R2, F, F', F2, D, D', D2, L, L', L2, B, B', B2.",
        },
      },
      required: ["moves"],
      additionalProperties: false,
    },
  },
};
