import { describe, expect, it } from "vitest";
import { applyMove, createSolved } from "@/engine/cube/cube-engine";
import { deserialize } from "@/engine/cube/cube-serialization";
import {
  ACTIONS,
  ACTION_IDS,
  getActionByMove,
  invertMove,
  type CubeMove,
} from "@/engine/cube/cube-moves";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import { buildCandidates } from "@/engine/decision/candidate-builder";
import { buildDecisionRequest } from "@/engine/decision/request-builder";
import { generateFixture } from "@/engine/benchmark/fixtures";
import { createSolverSession } from "@/engine/runner/session-machine";
import { DEFAULT_BUDGETS } from "@/types/session";
import type { DecisionRecord } from "@/types/decision";

const SESSION_ID = "memory-test";
const SOLVED = createSolved().facelets;

const SETTINGS = {
  difficulty: 5,
  budgets: DEFAULT_BUDGETS,
  requestTimeoutMs: 30_000,
  maxRetries: 1,
};

function uniformProbabilities(): Record<string, number> {
  return Object.fromEntries(ACTIONS.map((action) => [action.id, 1 / 18]));
}

function record(
  step: number,
  stateBefore: string,
  move: CubeMove,
  stateAfter: string,
): DecisionRecord {
  const action = getActionByMove(move);
  return {
    sessionId: SESSION_ID,
    step,
    stateBefore,
    selectedActionId: action.id,
    selectedMove: move,
    stateAfter,
    selectedProbability: 1 / 18,
    confidence: 0.1,
    latencyMs: 100,
    inputTokens: 500,
    outputTokens: 0,
    timestamp: step,
    probabilities: uniformProbabilities(),
    model: "subq-snap-1.3",
  };
}

function buildRecords(initial: string, moves: CubeMove[]): DecisionRecord[] {
  let state = deserialize(initial);
  return moves.map((move, index) => {
    const before = state.facelets;
    state = applyMove(state, move);
    return record(index + 1, before, move, state.facelets);
  });
}

describe("decision memory", () => {
  it("registers the initial state at step zero", () => {
    const memory = new DecisionMemory(SESSION_ID, SOLVED, []);
    expect(memory.stateHistory).toEqual([SOLVED]);
    expect(memory.currentStateKey).toBe(SOLVED);
    expect(memory.previousStateKey).toBeNull();
    expect(memory.uniqueStateCount).toBe(1);
    expect(memory.repeatedStateCount).toBe(0);
    expect(memory.getVisitCount(SOLVED)).toBe(1);
    expect(memory.getLastVisit(SOLVED)).toBe(0);
  });

  it("includes step one's committed decision at step two", () => {
    const records = buildRecords(SOLVED, ["R"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    expect(memory.currentStateKey).toBe(records[0]!.stateAfter);
    expect(memory.previousStateKey).toBe(SOLVED);
    expect(memory.getRecentTransitions()).toHaveLength(1);
    expect(memory.getRecentTransitions()[0]!.step).toBe(1);
    expect(memory.getVisitCount(records[0]!.stateAfter)).toBe(1);
  });

  it("includes preceding state transitions at step three", () => {
    const records = buildRecords(SOLVED, ["R", "U"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    const recent = memory.getRecentTransitions();
    expect(recent.map((entry) => entry.step)).toEqual([1, 2]);
    expect(recent[1]!.stateBefore).toBe(records[0]!.stateAfter);
    expect(recent[1]!.stateAfter).toBe(records[1]!.stateAfter);
  });

  it("includes relevant history by step twenty and caps detailed history", () => {
    const moves: CubeMove[] = [];
    for (let i = 0; i < 10; i += 1) moves.push("R", "U", "R'", "U'");
    const records = buildRecords(SOLVED, moves);
    expect(records).toHaveLength(40);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    expect(memory.records).toHaveLength(40);
    expect(memory.getRecentTransitions()).toHaveLength(32);
    expect(memory.getRecentTransitions()[31]!.step).toBe(40);
    expect(memory.getCoverage().recentTransitionsTotal).toBe(40);
    expect(memory.getCoverage().recentTransitionsIncluded).toBe(32);
  });

  it("updates visit counts for repeated states", () => {
    const records = buildRecords(SOLVED, ["R", "R", "R", "R"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    expect(memory.getVisitCount(SOLVED)).toBe(2);
    expect(memory.uniqueStateCount).toBe(4);
    expect(memory.repeatedStateCount).toBe(1);
    const visit = memory.toVisitRecords().find((entry) => entry.state === SOLVED);
    expect(visit).toMatchObject({
      firstVisitedAtStep: 0,
      lastVisitedAtStep: 4,
      visitCount: 2,
    });
  });

  it("updates transition counts for repeated transitions", () => {
    const records = buildRecords(SOLVED, ["R", "R'", "R"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    expect(memory.getTransitionCount(SOLVED, "RIGHT_CW")).toBe(2);
    expect(
      memory.getTransitionSteps(SOLVED, "RIGHT_CW"),
    ).toEqual([1, 3]);
    expect(memory.repeatedTransitionCount).toBe(1);
  });

  it("detects four identical quarter turns as a complete cycle", () => {
    const records = buildRecords(SOLVED, ["R", "R", "R", "R"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    expect(memory.cycles).toHaveLength(1);
    expect(memory.cycles[0]).toMatchObject({
      startStep: 0,
      endStep: 4,
      cycleLength: 4,
      occurrences: 1,
      startingState: SOLVED,
      endingState: SOLVED,
    });
    expect(memory.cycles[0]!.actions).toEqual(["R", "R", "R", "R"]);
  });

  it("detects repeated multi-step cycles and two-state oscillation", () => {
    const records = buildRecords(SOLVED, [
      "R",
      "L'",
      "R'",
      "L",
      "R",
      "L'",
      "R'",
      "L",
      "R",
      "R'",
    ]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    const fourStep = memory.cycles.find(
      (cycle) => cycle.cycleLength === 4 && cycle.actions[0] === "R",
    );
    expect(fourStep?.occurrences).toBeGreaterThanOrEqual(2);
    const oscillation = memory.cycles.find((cycle) => cycle.cycleLength === 2);
    expect(oscillation?.actions).toEqual(["R", "R'"]);
  });

  it("reports repetition observations", () => {
    const records = buildRecords(SOLVED, ["R", "R", "R", "R"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    expect(memory.longestIdenticalActionStreak).toBe(4);
    expect(memory.immediateInverseCount).toBe(0);
    expect(memory.faceActionDistribution.R).toBe(4);
    expect(memory.faceActionDistribution.U).toBe(0);
  });

  it("reflects actual previous actions in candidate memory", () => {
    const records = buildRecords(SOLVED, ["R", "R'"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    const candidates = buildCandidates(createSolved(), memory);
    expect(candidates).toHaveLength(18);
    const right = candidates.find((candidate) => candidate.actionId === "RIGHT_CW");
    expect(right?.observations.previousVisits).toBe(1);
    expect(right?.observations.lastVisitedAtStep).toBe(1);
    expect(right?.observations.timesActionPreviouslyTakenFromThisState).toBe(1);
  });

  it("marks candidates that return to the preceding state", () => {
    const records = buildRecords(SOLVED, ["R"]);
    const memory = new DecisionMemory(SESSION_ID, SOLVED, records);
    const current = deserialize(memory.currentStateKey);
    const candidates = buildCandidates(current, memory);
    const inverse = candidates.find((candidate) => candidate.actionId === "RIGHT_CCW");
    expect(inverse?.observations.returnsToPreviousState).toBe(true);
  });
});

describe("decision request", () => {
  it("uses the latest committed cube state and keeps all 18 options", () => {
    const fixture = generateFixture(5, 77);
    const session = createSolverSession(fixture, SETTINGS);
    const records = buildRecords(
      session.fixture.initialFacelets,
      ["R", "U", "F'"],
    );
    session.currentFacelets = records[records.length - 1]!.stateAfter;
    session.executedMoves = records.map((entry) => entry.selectedMove);
    const memory = new DecisionMemory(session.id, session.fixture.initialFacelets, records);
    const request = buildDecisionRequest(session, memory);

    const state = request.state as {
      current_configuration: { facelets: string };
      available_action_outcomes: unknown[];
      initial_configuration: Record<string, unknown>;
      decision_memory: { recent_transitions: unknown[] };
    };
    expect(state.current_configuration.facelets).toBe(memory.currentStateKey);
    expect(state.available_action_outcomes).toHaveLength(18);
    expect(state.decision_memory.recent_transitions).toHaveLength(3);
    expect(Object.keys(state.initial_configuration)).toEqual(["facelets"]);

    const questions = request.questions as {
      next_move: { criteria: Record<string, string> };
    };
    expect(Object.keys(questions.next_move.criteria).sort()).toEqual(
      [...ACTION_IDS].sort(),
    );
    expect(ACTIONS).toHaveLength(18);
  });

  it("never exposes the scramble sequence or its inverse", () => {
    const fixture = generateFixture(10, 4242);
    const session = createSolverSession(fixture, SETTINGS);
    const memory = new DecisionMemory(session.id, session.fixture.initialFacelets, []);
    const request = buildDecisionRequest(session, memory);
    const serialized = JSON.stringify(request);
    const scramble = session.fixture.scramble.join(" ");
    const inverse = [...session.fixture.scramble]
      .reverse()
      .map((move) => invertMove(move))
      .join(" ");
    expect(serialized.includes(scramble)).toBe(false);
    expect(serialized.includes(inverse)).toBe(false);
    expect(serialized.includes('"scramble"')).toBe(false);
  });
});
