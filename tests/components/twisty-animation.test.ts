import { describe, expect, it } from "vitest";
import {
  extendsByOneMove,
  extendsSequence,
  moveCount,
  planAlgChange,
} from "@/components/cube/twisty-animation";

describe("twisty animation helpers", () => {
  it("counts moves, not characters", () => {
    expect(moveCount("")).toBe(0);
    expect(moveCount("R")).toBe(1);
    expect(moveCount("R U2")).toBe(2);
    expect(moveCount("  R   U'  F2 ")).toBe(3);
  });

  it("detects exactly one appended move", () => {
    expect(extendsByOneMove("", "R")).toBe(true);
    expect(extendsByOneMove("R", "R U")).toBe(true);
    expect(extendsByOneMove("R U", "R U F'")).toBe(true);
    expect(extendsByOneMove("R U2", "R U2 F")).toBe(true);
  });

  it("rejects replacements, removals, reorderings, and repeats", () => {
    expect(extendsByOneMove("R U", "R U2")).toBe(false);
    expect(extendsByOneMove("R U", "R")).toBe(false);
    expect(extendsByOneMove("R U", "R F")).toBe(false);
    expect(extendsByOneMove("R U", "U R")).toBe(false);
    expect(extendsByOneMove("R U", "R U")).toBe(false);
    expect(extendsByOneMove("R", "R R")).toBe(true);
  });

  it("detects any number of appended moves", () => {
    expect(extendsSequence("", "R")).toBe(true);
    expect(extendsSequence("R", "R U")).toBe(true);
    expect(extendsSequence("R", "R U F'")).toBe(true);
    expect(extendsSequence("R U", "R U F' D2")).toBe(true);
  });

  it("rejects non-appends", () => {
    expect(extendsSequence("R", "R")).toBe(false);
    expect(extendsSequence("R U", "R")).toBe(false);
    expect(extendsSequence("R U", "R F")).toBe(false);
    expect(extendsSequence("R U", "R U2")).toBe(false);
    expect(extendsSequence("R U", "U R F")).toBe(false);
    expect(extendsSequence("R", "")).toBe(false);
  });

  it("plans a snap for the first change, non-appends, and disabled animation", () => {
    expect(
      planAlgChange({
        previousAlg: "",
        nextAlg: "R",
        animate: true,
        forceJump: true,
      }),
    ).toBe("snap");
    expect(
      planAlgChange({
        previousAlg: "R",
        nextAlg: "R U",
        animate: false,
        forceJump: false,
      }),
    ).toBe("snap");
    expect(
      planAlgChange({
        previousAlg: "R U",
        nextAlg: "R F",
        animate: true,
        forceJump: false,
      }),
    ).toBe("snap");
    expect(
      planAlgChange({
        previousAlg: "R U",
        nextAlg: "R U",
        animate: true,
        forceJump: false,
      }),
    ).toBe("snap");
  });

  it("plans an animation for appended moves", () => {
    expect(
      planAlgChange({
        previousAlg: "R",
        nextAlg: "R U",
        animate: true,
        forceJump: false,
      }),
    ).toBe("animate");
    expect(
      planAlgChange({
        previousAlg: "R",
        nextAlg: "R U F'",
        animate: true,
        forceJump: false,
      }),
    ).toBe("animate");
  });
});
