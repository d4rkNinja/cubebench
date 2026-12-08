import { describe, expect, it } from "vitest";
import {
  applyMove,
  applyMoves,
  createSolved,
  isSolved,
  validate,
} from "@/engine/cube/cube-engine";
import {
  MOVES,
  getActionById,
  invertMove,
  type CubeMove,
} from "@/engine/cube/cube-moves";
import {
  FACES,
  SOLVED_FACELETS,
  faceletIndex,
} from "@/engine/cube/cube-state";
import {
  deserialize,
  getFaceGrids,
  serialize,
} from "@/engine/cube/cube-serialization";
import { getCubies } from "@/engine/cube/cube-validation";
import {
  generateFixture,
  generateScramble,
  oneMoveFixtures,
} from "@/engine/benchmark/fixtures";

const solved = createSolved();

function faceCounts(facelets: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const char of facelets) counts[char] = (counts[char] ?? 0) + 1;
  return counts;
}

function cycleType(permutation: number[]): number[] {
  const seen = new Set<number>();
  const lengths: number[] = [];
  for (let i = 0; i < permutation.length; i += 1) {
    if (seen.has(i)) continue;
    let length = 0;
    let current = i;
    while (!seen.has(current)) {
      seen.add(current);
      current = permutation[current]!;
      length += 1;
    }
    lengths.push(length);
  }
  return lengths.sort((a, b) => a - b);
}

describe("canonical representation", () => {
  it("has the documented solved state", () => {
    expect(SOLVED_FACELETS).toBe(
      "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB",
    );
    expect(serialize(solved)).toBe(SOLVED_FACELETS);
    expect(isSolved(solved)).toBe(true);
    expect(validate(solved)).toBe(true);
  });

  it("round trips through serialization", () => {
    const state = applyMoves(solved, ["R", "U", "F'", "D2", "L"]);
    expect(serialize(deserialize(serialize(state)))).toBe(serialize(state));
  });

  it("keeps 54 stickers with nine of each face identity", () => {
    for (const move of MOVES) {
      const state = applyMove(solved, move);
      expect(state.facelets).toHaveLength(54);
      expect(faceCounts(state.facelets)).toEqual({
        U: 9,
        R: 9,
        F: 9,
        D: 9,
        L: 9,
        B: 9,
      });
      expect(validate(state)).toBe(true);
    }
  });

  it("keeps face centres fixed", () => {
    const state = applyMoves(solved, generateScramble(40, 123456));
    for (const face of FACES) {
      expect(state.facelets[faceletIndex(face, 1, 1)]).toBe(face);
    }
  });

  it("rejects malformed and structurally impossible states", () => {
    expect(validate({ facelets: "U".repeat(54) })).toBe(false);
    expect(validate({ facelets: "U".repeat(53) })).toBe(false);
    const centreBroken =
      SOLVED_FACELETS.slice(0, 4) + "R" + SOLVED_FACELETS.slice(5);
    expect(validate({ facelets: centreBroken })).toBe(false);
    // Swap a U sticker with an R sticker: invalid piece structure.
    const swapped = SOLVED_FACELETS.split("");
    [swapped[0], swapped[9]] = [swapped[9]!, swapped[0]!];
    expect(validate({ facelets: swapped.join("") })).toBe(false);
  });
});

describe("legal moves", () => {
  it.each(MOVES)("is invertible and legal: %s", (move) => {
    const state = applyMove(solved, move);
    expect(validate(state)).toBe(true);
    expect(isSolved(applyMove(state, invertMove(move)))).toBe(true);
  });

  it("restores the cube after four quarter turns", () => {
    for (const face of ["U", "R", "F", "D", "L", "B"] as const) {
      const move = face as CubeMove;
      let state = solved;
      for (let i = 0; i < 4; i += 1) state = applyMove(state, move);
      expect(isSolved(state)).toBe(true);
    }
  });

  it("restores the cube after two half turns", () => {
    for (const face of ["U", "R", "F", "D", "L", "B"] as const) {
      const move = `${face}2` as CubeMove;
      let state = solved;
      for (let i = 0; i < 2; i += 1) state = applyMove(state, move);
      expect(isSolved(state)).toBe(true);
    }
  });

  it("does not mutate the source state", () => {
    const state = applyMoves(solved, ["R", "U", "F"]);
    const before = state.facelets;
    for (const move of MOVES) applyMove(state, move);
    expect(state.facelets).toBe(before);
  });

  it("generates every candidate independently from the same state", () => {
    const state = applyMoves(solved, ["R", "U2", "L'", "B"]);
    const before = state.facelets;
    const candidates = MOVES.map((move) => applyMove(state, move));
    expect(state.facelets).toBe(before);
    candidates.forEach((candidate, index) => {
      expect(candidate.facelets).toBe(
        applyMoves(state, [MOVES[index]!]).facelets,
      );
      expect(validate(candidate)).toBe(true);
    });
  });
});

describe("orientation convention", () => {
  it("maps the U face grid with B at the top and L on the left", () => {
    const state = applyMove(solved, "U");
    const grid = getFaceGrids(state);
    // U clockwise carries F to L, L to B, B to R and R to F.
    expect(grid.L[0]).toEqual(["F", "F", "F"]);
    expect(grid.B[0]).toEqual(["L", "L", "L"]);
    expect(grid.R[0]).toEqual(["B", "B", "B"]);
    expect(grid.F[0]).toEqual(["R", "R", "R"]);
  });

  it("maps the R face grid with U at the top and F on the left", () => {
    const state = applyMove(solved, "R");
    const grid = getFaceGrids(state);
    // R clockwise carries F to U, U to B, B to D and D to F.
    expect(grid.U.map((row) => row[2])).toEqual(["F", "F", "F"]);
    expect(grid.B.map((row) => row[0])).toEqual(["U", "U", "U"]);
    expect(grid.D.map((row) => row[2])).toEqual(["B", "B", "B"]);
    expect(grid.F.map((row) => row[2])).toEqual(["D", "D", "D"]);
  });

  it("keeps corner and edge orientation sums legal", () => {
    for (let i = 0; i < 25; i += 1) {
      const state = applyMoves(solved, generateScramble(25, 9000 + i));
      const cubies = getCubies(state.facelets);
      expect(cubies.corners.reduce((s, p) => s + p.orientation, 0) % 3).toBe(0);
      expect(cubies.edges.reduce((s, p) => s + p.orientation, 0) % 2).toBe(0);
      expect(new Set(cubies.corners.map((p) => p.piece)).size).toBe(8);
      expect(new Set(cubies.edges.map((p) => p.piece)).size).toBe(12);
      expect(cubies.corners.every((p) => Object.keys(p.stickers).length === 3)).toBe(
        true,
      );
      expect(cubies.edges.every((p) => Object.keys(p.stickers).length === 2)).toBe(
        true,
      );
    }
  });
});

describe("known group relations", () => {
  it("has order 6 for the sexy move", () => {
    let state = solved;
    for (let i = 0; i < 6; i += 1) {
      state = applyMoves(state, ["R", "U", "R'", "U'"]);
    }
    expect(isSolved(state)).toBe(true);
  });

  it("has order 105 for R U", () => {
    let state = solved;
    for (let i = 0; i < 105; i += 1) state = applyMoves(state, ["R", "U"]);
    expect(isSolved(state)).toBe(true);
  });
});

describe("cubing.js cross-check", () => {
  it("agrees on move cycle structure and sequence orders", async () => {
    const { cube3x3x3 } = await import("cubing/puzzles");
    const kpuzzle = await cube3x3x3.kpuzzle();
    const identity = kpuzzle.defaultPattern();

    for (const move of MOVES) {
      const ourCubies = getCubies(applyMove(solved, move).facelets);
      const ourCorners = ourCubies.corners.map((piece) =>
        ["URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB"].indexOf(
          piece.piece,
        ),
      );
      const ourEdges = ourCubies.edges.map((piece) =>
        [
          "UR",
          "UF",
          "UL",
          "UB",
          "DR",
          "DF",
          "DL",
          "DB",
          "FR",
          "FL",
          "BL",
          "BR",
        ].indexOf(piece.piece),
      );
      const pattern = identity.applyMove(move);
      expect(cycleType(ourCorners)).toEqual(
        cycleType(pattern.patternData.CORNERS?.pieces as number[]),
      );
      expect(cycleType(ourEdges)).toEqual(
        cycleType(pattern.patternData.EDGES?.pieces as number[]),
      );
    }

    const sequences = [
      "R U",
      "R U'",
      "R U R' U'",
      "R2 U2",
      "F D F'",
      "R U F' L2",
      "U2 D2",
      "L B' R2 F",
    ];
    for (const sequence of sequences) {
      let state = solved;
      let ourOrder = 0;
      do {
        state = applyMoves(state, sequence.split(" ") as CubeMove[]);
        ourOrder += 1;
      } while (!isSolved(state) && ourOrder < 2000);

      let pattern = identity;
      let libraryOrder = 0;
      do {
        pattern = pattern.applyAlg(sequence);
        libraryOrder += 1;
      } while (!pattern.isIdentical(identity) && libraryOrder < 2000);

      expect(ourOrder).toBe(libraryOrder);
    }
  });
});

describe("fixtures", () => {
  it("is deterministic for a seed", () => {
    const a = generateFixture(20, 42);
    const b = generateFixture(20, 42);
    expect(a.scramble).toEqual(b.scramble);
    expect(a.initialFacelets).toBe(b.initialFacelets);
    expect(validate(deserialize(a.initialFacelets))).toBe(true);
  });

  it("never repeats the same face consecutively", () => {
    const scramble = generateScramble(100, 7);
    for (let i = 1; i < scramble.length; i += 1) {
      expect(scramble[i]![0]).not.toBe(scramble[i - 1]![0]);
    }
  });

  it("provides all 18 one-move fixtures with private expected actions", () => {
    const fixtures = oneMoveFixtures();
    expect(fixtures).toHaveLength(18);
    for (const fixture of fixtures) {
      const state = deserialize(fixture.initialFacelets);
      expect(isSolved(applyMove(state, invertMove(fixture.move)))).toBe(true);
      expect(getActionById(fixture.expectedActionId)?.move).toBe(
        invertMove(fixture.move),
      );
    }
  });
});
