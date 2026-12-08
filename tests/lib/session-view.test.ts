import { describe, expect, it } from "vitest";
import { generateFixture, solvedFixture } from "@/engine/benchmark/fixtures";
import { applyMove, createSolved } from "@/engine/cube/cube-engine";
import { requireActionById } from "@/engine/cube/cube-moves";
import { createSolverSession } from "@/engine/runner/session-machine";
import { matchAtStep, matchSeries, stickerMatch } from "@/lib/session-view";
import { DEFAULT_BUDGETS } from "@/types/session";
import type { DecisionRecord } from "@/types/decision";

const SETTINGS = {
  difficulty: 0,
  budgets: DEFAULT_BUDGETS,
  requestTimeoutMs: 5_000,
  maxRetries: 0,
};

function recordsFor(
  sessionId: string,
  actionIds: readonly string[],
): DecisionRecord[] {
  let cube = createSolved();
  return actionIds.map((actionId, index) => {
    const action = requireActionById(actionId);
    const stateBefore = cube.facelets;
    cube = applyMove(cube, action.move);
    return {
      sessionId,
      step: index + 1,
      stateBefore,
      selectedActionId: actionId,
      selectedMove: action.move,
      stateAfter: cube.facelets,
      selectedProbability: null,
      confidence: null,
      latencyMs: 0,
      inputTokens: null,
      outputTokens: null,
      timestamp: index,
      probabilities: null,
      model: "subq-snap-1.3",
    };
  });
}

describe("sticker match", () => {
  it("is 100% for the solved cube", () => {
    expect(stickerMatch(createSolved().facelets)).toBe(100);
  });

  it("drops below 100% after a move", () => {
    const turned = applyMove(createSolved(), "U");
    const percent = stickerMatch(turned.facelets);
    expect(percent).toBeLessThan(100);
    expect(percent).toBeGreaterThan(0);
  });
});

describe("match series", () => {
  it("records the initial state and every step with deltas", () => {
    const session = createSolverSession(solvedFixture(), SETTINGS);
    const records = recordsFor(session.id, ["UP_CW", "UP_CW", "UP_CW", "UP_CW"]);
    const series = matchSeries(session, records);

    expect(series).toHaveLength(5);
    expect(series[0]).toMatchObject({ step: 0, percent: 100, delta: 0 });
    expect(series[4]).toMatchObject({ step: 4, percent: 100 });
    expect(series[4]?.delta).toBeGreaterThan(0);
    expect(series[1]?.percent).toBeLessThan(100);

    for (let index = 1; index < series.length; index += 1) {
      expect(series[index]?.delta).toBe(
        (series[index]?.percent ?? 0) - (series[index - 1]?.percent ?? 0),
      );
    }
  });

  it("starts from the fixture's scrambled state", () => {
    const fixture = generateFixture(5, 42);
    const session = createSolverSession(fixture, SETTINGS);
    const records = recordsFor(session.id, ["RIGHT_CW"]);
    const series = matchSeries(session, records);

    expect(series[0]?.percent).toBe(stickerMatch(fixture.initialFacelets));
    expect(series[1]?.percent).toBe(stickerMatch(records[0]?.stateAfter ?? ""));
  });

  it("reads one step without walking the run", () => {
    const session = createSolverSession(solvedFixture(), SETTINGS);
    const records = recordsFor(session.id, ["FRONT_CW", "UP_CCW", "RIGHT_CW"]);
    const series = matchSeries(session, records);

    for (const step of [0, 1, 2, 3]) {
      expect(matchAtStep(session, records, step)).toEqual(series[step]);
    }
    expect(matchAtStep(session, records, 99)).toEqual(series[3]);
  });
});
