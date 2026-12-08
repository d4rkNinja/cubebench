import { describe, expect, it } from "vitest";
import { generateFixture } from "@/engine/benchmark/fixtures";
import { cubeEngine } from "@/engine/cube/cube-engine";
import { SOLVED_FACELETS } from "@/engine/cube/cube-state";
import { ACTION_IDS, moveToActionId } from "@/engine/cube/cube-moves";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import {
  buildDecisionRequest,
  estimateDecisionRequestTokens,
} from "@/engine/decision/request-builder";
import { createSolverSession } from "@/engine/runner/session-machine";
import { DEFAULT_BUDGETS, type SessionSettings } from "@/types/session";
import { SUBQ_MODEL } from "@/types/subq";
import type { DecisionRecord } from "@/types/decision";

const settings: SessionSettings = {
  difficulty: 2,
  budgets: { ...DEFAULT_BUDGETS },
  requestTimeoutMs: 60_000,
  maxRetries: 2,
};

function setup(records: DecisionRecord[] = []) {
  const fixture = generateFixture(2, 424242);
  const session = createSolverSession(fixture, settings);
  const memory = new DecisionMemory(
    session.id,
    session.fixture.initialFacelets,
    records,
  );
  return { fixture, session, memory };
}

describe("buildDecisionRequest", () => {
  it("asks exactly one question with all 18 action criteria", () => {
    const { session, memory } = setup();
    const request = buildDecisionRequest(session, memory);

    expect(request.model).toBe(SUBQ_MODEL);
    expect(Object.keys(request.questions)).toEqual(["next_move"]);
    const question = request.questions.next_move as {
      type: string;
      criteria: Record<string, string>;
    };
    expect(question.type).toBe("choice");
    expect(Object.keys(question.criteria).sort()).toEqual(
      [...ACTION_IDS].sort(),
    );
  });

  it("includes the staged strategy and the beginner solving guide", () => {
    const { session, memory } = setup();
    const request = buildDecisionRequest(session, memory);
    const instructions = (
      request.questions.next_move as { instructions: string }
    ).instructions;

    for (const stage of [
      "Cross:",
      "First layer:",
      "Middle layer:",
      "Last layer:",
    ]) {
      expect(instructions).toContain(stage);
    }
    // Beginner layer-by-layer knowledge the model may use; the app never
    // applies an algorithm itself.
    expect(instructions).toContain("SOLVING GUIDE");
    expect(instructions).toContain("R U R' U'");
    expect(instructions).toContain("STAGE 7");
    // The pivot may never leak: the original scramble stays out of the request.
    expect(JSON.stringify(request)).not.toContain(
      JSON.stringify(session.fixture.scramble),
    );
  });

  it("includes all 18 distinct successors with factual observations only", () => {
    const { session, memory } = setup();
    const request = buildDecisionRequest(session, memory);
    const state = request.state as {
      available_action_outcomes: {
        actionId: string;
        resultingState: { facelets: string };
        observations: Record<string, unknown>;
      }[];
    };

    expect(state.available_action_outcomes).toHaveLength(18);
    expect(
      new Set(
        state.available_action_outcomes.map(
          (candidate) => candidate.resultingState.facelets,
        ),
      ).size,
    ).toBe(18);
    expect(
      new Set(state.available_action_outcomes.map((c) => c.actionId)).size,
    ).toBe(18);
    for (const candidate of state.available_action_outcomes) {
      expect(Object.keys(candidate.observations).sort()).toEqual([
        "lastVisitedAtStep",
        "previousVisits",
        "reachesTarget",
        "returnsToPreviousState",
        "timesActionPreviouslyTakenFromThisState",
      ]);
      expect(candidate).not.toHaveProperty("score");
      expect(candidate).not.toHaveProperty("rank");
    }
  });

  it("flags the candidate that reaches the target state", () => {
    const { session, memory } = setup();
    const oneAway = cubeEngine.serialize(
      cubeEngine.applyMove(cubeEngine.deserialize(SOLVED_FACELETS), "R"),
    );
    const request = buildDecisionRequest(
      { ...session, currentFacelets: oneAway },
      memory,
    );
    const state = request.state as {
      available_action_outcomes: {
        resultingState: { facelets: string };
        observations: { reachesTarget: boolean };
      }[];
    };
    const reaching = state.available_action_outcomes.filter(
      (candidate) => candidate.observations.reachesTarget,
    );

    expect(reaching).toHaveLength(1);
    expect(reaching[0]?.resultingState.facelets).toBe(SOLVED_FACELETS);
  });

  it("never includes the original scramble sequence", () => {
    const { session, memory } = setup();
    const request = buildDecisionRequest(session, memory);
    const json = JSON.stringify(request);

    expect(json).not.toContain('"scramble"');
    expect(json).not.toContain(JSON.stringify(session.fixture.scramble));
    expect(session.fixture.scramble.length).toBe(2);
  });

  it("carries the decision memory and executed moves, not the scramble", () => {
    const { fixture, session } = setup();
    const move = fixture.scramble[0]!;
    const stateAfter = cubeEngine.serialize(
      cubeEngine.applyMove(cubeEngine.deserialize(session.currentFacelets), move),
    );
    const record: DecisionRecord = {
      sessionId: session.id,
      step: 1,
      stateBefore: session.currentFacelets,
      selectedActionId: moveToActionId(move),
      selectedMove: move,
      stateAfter,
      selectedProbability: 0.3,
      confidence: 0.5,
      latencyMs: 120,
      inputTokens: 800,
      outputTokens: 0,
      timestamp: Date.now(),
      probabilities: null,
      model: SUBQ_MODEL,
    };
    const memoryWithRecord = new DecisionMemory(
      session.id,
      session.fixture.initialFacelets,
      [record],
    );
    const sessionAfter = {
      ...session,
      currentFacelets: stateAfter,
      executedMoves: [move],
    };
    const request = buildDecisionRequest(sessionAfter, memoryWithRecord);
    const state = request.state as {
      execution_context: { executed_moves: string[] };
      complete_state_history: { states: string[] };
      decision_memory: {
        recent_transitions: unknown[];
        coverage: { recentTransitionsIncluded: number };
      };
    };

    expect(state.execution_context.executed_moves).toEqual([move]);
    expect(state.complete_state_history.states).toEqual([
      session.fixture.initialFacelets,
      stateAfter,
    ]);
    expect(state.decision_memory.recent_transitions).toHaveLength(1);
    expect(
      state.decision_memory.coverage.recentTransitionsIncluded,
    ).toBe(1);
  });

  it("estimates tokens from the serialized request", () => {
    const { session, memory } = setup();
    const request = buildDecisionRequest(session, memory);
    expect(estimateDecisionRequestTokens(request)).toBeGreaterThan(1000);
  });
});
