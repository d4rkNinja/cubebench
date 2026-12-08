import { describe, expect, it } from "vitest";
import { applyMove, applyMoves, createSolved } from "@/engine/cube/cube-engine";
import { ACTION_IDS, type CubeMove } from "@/engine/cube/cube-moves";
import { SOLVED_FACELETS } from "@/engine/cube/cube-state";
import { getCubies } from "@/engine/cube/cube-validation";
import {
  MOVE_CUBE_TOOL,
  SUBMIT_MOVE_TOOL,
  TOOL_DEFINITIONS,
  createCubeEnvironment,
} from "@/engine/decision/cube-environment-tools";
import type { DecisionRecord } from "@/types/decision";

const SCRAMBLE: CubeMove[] = ["R", "U", "F'", "L2", "B", "D'"];
const SCRAMBLED_FACELETS = applyMoves(createSolved(), SCRAMBLE).facelets;

function decisionRecord(
  step: number,
  actionId: string,
  move: CubeMove,
  stateAfter: string,
): DecisionRecord {
  return {
    sessionId: "session-1",
    step,
    stateBefore: SOLVED_FACELETS,
    selectedActionId: actionId,
    selectedMove: move,
    stateAfter,
    selectedProbability: null,
    confidence: null,
    latencyMs: 1,
    inputTokens: null,
    outputTokens: null,
    timestamp: step,
    probabilities: null,
    model: "test-model",
  };
}

describe("createCubeEnvironment", () => {
  it("reports the state it was created with", () => {
    const solved = createCubeEnvironment({ currentState: SOLVED_FACELETS });
    expect(solved.getCurrentState()).toBe(SOLVED_FACELETS);

    const scrambled = createCubeEnvironment({
      currentState: SCRAMBLED_FACELETS,
    });
    expect(scrambled.getCurrentState()).toBe(SCRAMBLED_FACELETS);
  });

  it("exposes the 18 action identifiers as a defensive copy", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });
    expect(environment.getActionIds()).toEqual(ACTION_IDS);
    expect(environment.getActionIds()).toHaveLength(18);

    environment.getActionIds().pop();
    expect(environment.getActionIds()).toHaveLength(18);
    expect(ACTION_IDS).toHaveLength(18);
  });

  it("inspects the solved URF corner with orientation 0", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });
    const result = environment.inspectPiece("URF");

    expect(result.found).toBe(true);
    if (!result.found) throw new Error("expected the URF corner");
    expect(result.piece.position).toBe("URF");
    expect(result.piece.piece).toBe("URF");
    expect(result.piece.targetPosition).toBe("URF");
    expect(result.piece.orientation).toBe(0);
    expect(result.piece.stickers).toEqual({ U: "U", R: "R", F: "F" });
  });

  it("reads scrambled pieces straight from the facelets", () => {
    const environment = createCubeEnvironment({
      currentState: SCRAMBLED_FACELETS,
    });
    const cubies = getCubies(SCRAMBLED_FACELETS);

    for (const position of ["URF", "DLF", "UBR", "UR", "BR", "DL"]) {
      const expected =
        cubies.corners.find((corner) => corner.position === position) ??
        cubies.edges.find((edge) => edge.position === position);
      expect(expected).toBeDefined();
      expect(environment.inspectPiece(position)).toEqual({
        found: true,
        piece: expected,
      });
    }
  });

  it("rejects unknown positions with the legal position lists", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });
    const result = environment.inspectPiece("XYZ");

    expect(result.found).toBe(false);
    if (result.found) throw new Error("expected an unknown position");
    expect(result.error).toContain('Unknown position "XYZ"');
    expect(result.error).toContain("Corner positions: URF");
    expect(result.error).toContain("Edge positions: UR");
  });

  it("simulates a move without changing the current state", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });
    const result = environment.simulateMove("UP_CW");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected a successful simulation");
    expect(result.resultingState).toBe(applyMove(createSolved(), "U").facelets);
    expect(result.resultingState).not.toBe(SOLVED_FACELETS);
    expect(result.matchPercent).toBeLessThan(100);
    expect(result.deltaPercent).toBeLessThan(0);
    expect(result.solved).toBe(false);
    expect(environment.getCurrentState()).toBe(SOLVED_FACELETS);
  });

  it("rejects unknown action identifiers and lists the legal ones", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });
    const result = environment.simulateMove("BOGUS");

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected an unknown action");
    expect(result.error).toContain('Unknown action identifier "BOGUS"');
    for (const actionId of ACTION_IDS) {
      expect(result.error).toContain(actionId);
    }
  });

  it("returns history oldest first with each recorded resulting state", () => {
    const firstState = applyMove(createSolved(), "U").facelets;
    const secondState = applyMove(createSolved(), "R").facelets;
    const thirdState = applyMove(createSolved(), "F").facelets;
    const records = [
      decisionRecord(1, "UP_CW", "U", firstState),
      decisionRecord(2, "RIGHT_CW", "R", secondState),
      decisionRecord(3, "FRONT_CW", "F", thirdState),
    ];
    const environment = createCubeEnvironment({
      currentState: thirdState,
      records,
    });

    expect(environment.getHistory()).toEqual([
      { step: 1, actionId: "UP_CW", move: "U", resultingState: firstState },
      { step: 2, actionId: "RIGHT_CW", move: "R", resultingState: secondState },
      { step: 3, actionId: "FRONT_CW", move: "F", resultingState: thirdState },
    ]);
  });

  it("limits history to the most recent entries", () => {
    const records = [
      decisionRecord(1, "UP_CW", "U", "state-1"),
      decisionRecord(2, "RIGHT_CW", "R", "state-2"),
      decisionRecord(3, "FRONT_CW", "F", "state-3"),
    ];
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
      records,
    });

    expect(environment.getHistory(2).map((entry) => entry.step)).toEqual([
      2, 3,
    ]);
    expect(environment.getHistory(1).map((entry) => entry.step)).toEqual([3]);
    expect(environment.getHistory(0)).toEqual([]);
    expect(environment.getHistory(10)).toHaveLength(3);
  });

  it("returns an empty history when there are no records", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });

    expect(environment.getHistory()).toEqual([]);
    expect(environment.getHistory(5)).toEqual([]);
  });
});

describe("tool definitions", () => {
  it("defines the five read-only tools with valid JSON schemas", () => {
    expect(TOOL_DEFINITIONS).toHaveLength(5);
    expect(TOOL_DEFINITIONS.map((tool) => tool.function.name)).toEqual([
      "get_current_state",
      "inspect_piece",
      "simulate_move",
      "simulate_moves",
      "get_history",
    ]);

    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.type).toBe("function");
      expect(tool.function.name.length).toBeGreaterThan(0);
      expect(tool.function.description.length).toBeGreaterThan(0);

      const parameters = tool.function.parameters;
      expect(parameters.type).toBe("object");
      expect(parameters.additionalProperties).toBe(false);
      expect(parameters.properties).toBeTypeOf("object");
      for (const required of parameters.required ?? []) {
        expect(parameters.properties).toHaveProperty(required);
      }
    }
  });

  it("declares get_current_state without parameters", () => {
    const tool = TOOL_DEFINITIONS.find(
      (definition) => definition.function.name === "get_current_state",
    );
    expect(tool).toBeDefined();
    expect(tool?.function.parameters.properties).toEqual({});
    expect(tool?.function.parameters.required).toBeUndefined();
  });

  it("uses the 18 action identifiers as the simulate_move enum", () => {
    const tool = TOOL_DEFINITIONS.find(
      (definition) => definition.function.name === "simulate_move",
    );
    expect(tool).toBeDefined();

    const actionId = tool?.function.parameters.properties.actionId as
      | { type: string; enum: string[] }
      | undefined;
    expect(actionId?.type).toBe("string");
    expect(actionId?.enum).toEqual(ACTION_IDS);
    expect(actionId?.enum).toHaveLength(18);
    expect(tool?.function.parameters.required).toEqual(["actionId"]);
  });

  it("simulates a full algorithm sequence without touching the current state", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });
    const result = environment.simulateMoves(["R", "U", "R'", "U'"]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.solved).toBe(false);
      expect(result.resultingState).toHaveLength(54);
      expect(result.cubies.corners).toHaveLength(8);
      expect(result.cubies.edges).toHaveLength(12);
    }
    // Six repetitions of the trigger return to the start (order-6 element).
    const cycle = environment.simulateMoves([
      "R", "U", "R'", "U'", "R", "U", "R'", "U'", "R", "U", "R'", "U'",
      "R", "U", "R'", "U'", "R", "U", "R'", "U'", "R", "U", "R'", "U'",
    ]);
    expect(cycle.ok).toBe(true);
    if (cycle.ok) expect(cycle.solved).toBe(true);
    expect(environment.getCurrentState()).toBe(SOLVED_FACELETS);

    expect(environment.simulateMoves(["BOGUS"]).ok).toBe(false);
    expect(environment.simulateMoves([]).ok).toBe(false);
  });

  it("moveCube applies one or many moves and reports state + % achieved", () => {
    const environment = createCubeEnvironment({
      currentState: SOLVED_FACELETS,
    });
    const single = environment.moveCube(["U"]);
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(single.appliedMoves).toEqual(["U"]);
      expect(single.resultingState).toHaveLength(54);
      expect(single.progressPercent).toBeLessThan(100);
      expect(single.solved).toBe(false);
    }
    const many = environment.moveCube(["R", "U", "R'", "U'"]);
    expect(many.ok).toBe(true);
    if (many.ok) expect(many.appliedMoves).toEqual(["R", "U", "R'", "U'"]);

    expect(environment.moveCube(["BOGUS"]).ok).toBe(false);
    expect(environment.moveCube([]).ok).toBe(false);
    // The pivot state is never mutated by the tool.
    expect(environment.getCurrentState()).toBe(SOLVED_FACELETS);

    expect(MOVE_CUBE_TOOL.function.name).toBe("move_cube");
    expect(MOVE_CUBE_TOOL.function.parameters.required).toEqual(["moves"]);
    expect(MOVE_CUBE_TOOL.function.parameters.properties).toHaveProperty(
      "moves",
    );
  });

  it("defines submit_move with the 18 identifiers and an optional rationale", () => {
    expect(SUBMIT_MOVE_TOOL.type).toBe("function");
    expect(SUBMIT_MOVE_TOOL.function.name).toBe("submit_move");
    expect(SUBMIT_MOVE_TOOL.function.description).toContain("records");

    const parameters = SUBMIT_MOVE_TOOL.function.parameters;
    expect(parameters.required).toEqual(["actionId"]);

    const actionId = parameters.properties.actionId as {
      type: string;
      enum: string[];
    };
    expect(actionId.type).toBe("string");
    expect(actionId.enum).toEqual(ACTION_IDS);
    expect(actionId.enum).toHaveLength(18);

    expect(parameters.properties).toHaveProperty("rationale");
    expect(parameters.required).not.toContain("rationale");
  });
});
