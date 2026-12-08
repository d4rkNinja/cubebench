import { describe, expect, it } from "vitest";
import { generateFixture } from "@/engine/benchmark/fixtures";
import { cubeEngine } from "@/engine/cube/cube-engine";
import { SOLVED_FACELETS } from "@/engine/cube/cube-state";
import { ACTION_DESCRIPTIONS } from "@/engine/cube/cube-moves";
import { checkMove } from "@/engine/decision/move-check";
import {
  MOVE_SCORE_LEGEND,
  buildMoveScoreRequest,
} from "@/engine/decision/move-score-request";
import { createSolverSession } from "@/engine/runner/session-machine";
import { DEFAULT_BUDGETS, type SessionSettings } from "@/types/session";
import { SUBQ_MODEL } from "@/types/subq";

const settings: SessionSettings = {
  difficulty: 2,
  budgets: { ...DEFAULT_BUDGETS },
  requestTimeoutMs: 60_000,
  maxRetries: 2,
};

function setup(actionId = "RIGHT_CW") {
  const fixture = generateFixture(2, 424242);
  const session = createSolverSession(fixture, settings);
  const check = checkMove(
    cubeEngine.deserialize(session.currentFacelets),
    actionId,
  );
  if (!check) throw new Error(`No check result for ${actionId}`);
  return { fixture, session, check };
}

describe("MOVE_SCORE_LEGEND", () => {
  it("has exactly five ordered levels from worst to best", () => {
    expect(MOVE_SCORE_LEGEND).toHaveLength(5);
    expect(new Set(MOVE_SCORE_LEGEND).size).toBe(5);
    expect(MOVE_SCORE_LEGEND[0]).toMatch(/^0:/);
    expect(MOVE_SCORE_LEGEND[4]).toMatch(/^4:/);
  });
});

describe("buildMoveScoreRequest", () => {
  it("asks exactly one move_score question with the five criteria", () => {
    const { session, check } = setup();
    const request = buildMoveScoreRequest(session, check);

    expect(request.model).toBe(SUBQ_MODEL);
    expect(Object.keys(request.questions)).toEqual(["move_score"]);
    const question = request.questions.move_score as {
      type: string;
      criteria: string[];
      instructions: string;
    };
    expect(question.type).toBe("score");
    expect(question.criteria).toEqual([...MOVE_SCORE_LEGEND]);
    expect(question.instructions).toContain("already been applied");
  });

  it("carries the proposed move and its factual outcome", () => {
    const { session, check } = setup();
    const request = buildMoveScoreRequest(session, check);
    const state = request.state as {
      target_state: { facelets: string };
      current_configuration: { facelets: string; faces: unknown; cubies: unknown };
      proposed_move: {
        action_id: string;
        notation: string;
        description: string;
      };
      factual_outcome: Record<string, unknown>;
    };

    expect(state.target_state.facelets).toBe(SOLVED_FACELETS);
    expect(state.current_configuration.facelets).toBe(session.currentFacelets);
    expect(state.proposed_move).toEqual({
      action_id: check.actionId,
      notation: check.move,
      description: ACTION_DESCRIPTIONS[check.actionId],
    });
    expect(state.factual_outcome).toEqual({
      resulting_facelets: check.resultingFacelets,
      resulting_cubies: check.resultingCubies,
      match_percent: check.matchPercent,
      match_delta: check.deltaPercent,
      solved: check.solved,
    });
  });

  it("never includes the original scramble sequence", () => {
    const { session, check } = setup();
    const request = buildMoveScoreRequest(session, check);
    const json = JSON.stringify(request);

    expect(json).not.toContain('"scramble"');
    expect(json).not.toContain(JSON.stringify(session.fixture.scramble));
    expect(session.fixture.scramble.length).toBe(2);
  });
});
