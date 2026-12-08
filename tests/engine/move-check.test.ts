import { describe, expect, it } from "vitest";
import { applyMove, createSolved } from "@/engine/cube/cube-engine";
import { stickerMatch } from "@/engine/cube/cube-metrics";
import { SOLVED_FACELETS } from "@/engine/cube/cube-state";
import {
  ACTION_IDS,
  MOVES,
  invertMove,
  moveToActionId,
} from "@/engine/cube/cube-moves";
import { checkMove } from "@/engine/decision/move-check";

describe("checkMove", () => {
  it("returns null for anything outside the exact 18 identifiers", () => {
    const state = createSolved();

    expect(checkMove(state, "UP")).toBeNull();
    expect(checkMove(state, "up_cw")).toBeNull();
    expect(checkMove(state, "RIGHT")).toBeNull();
    expect(checkMove(state, "")).toBeNull();
  });

  it("returns a result for every one of the 18 action identifiers", () => {
    const state = createSolved();

    for (const actionId of ACTION_IDS) {
      const result = checkMove(state, actionId);
      expect(result).not.toBeNull();
      expect(result?.actionId).toBe(actionId);
    }
  });

  it("reports solved when the inverse of a single move is applied", () => {
    for (const move of MOVES) {
      const scrambled = applyMove(createSolved(), move);
      const inverseId = moveToActionId(invertMove(move));
      const result = checkMove(scrambled, inverseId);

      expect(result?.solved).toBe(true);
      expect(result?.resultingFacelets).toBe(SOLVED_FACELETS);
      expect(result?.matchPercent).toBe(100);
      expect(result?.deltaPercent).toBeGreaterThan(0);
    }
  });

  it("reports a negative delta for any move away from solved", () => {
    for (const actionId of ACTION_IDS) {
      const result = checkMove(createSolved(), actionId);
      expect(result?.deltaPercent).toBeLessThan(0);
      expect(result?.matchPercent).toBeLessThan(100);
    }
  });

  it("keeps match and delta consistent with the sticker match", () => {
    const state = applyMove(createSolved(), "R");
    const baseline = stickerMatch(state.facelets);

    for (const actionId of ACTION_IDS) {
      const result = checkMove(state, actionId);
      expect(result?.matchPercent).toBe(stickerMatch(result?.resultingFacelets ?? ""));
      expect(result?.deltaPercent).toBe((result?.matchPercent ?? 0) - baseline);
    }
  });

  it("reports the factual outcome of the applied move", () => {
    const state = createSolved();
    const result = checkMove(state, "RIGHT_CW");
    const expected = applyMove(state, "R");

    expect(result?.move).toBe("R");
    expect(result?.resultingFacelets).toBe(expected.facelets);
    expect(result?.resultingCubies.corners).toHaveLength(8);
    expect(result?.resultingCubies.edges).toHaveLength(12);
    expect(result?.solved).toBe(false);
  });
});
