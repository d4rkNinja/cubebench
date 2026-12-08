import { applyMove, applyMoves, createSolved } from "../cube/cube-engine";
import {
  MOVES,
  getActionByMove,
  invertMove,
  moveFace,
  type CubeMove,
} from "../cube/cube-moves";

export const DIFFICULTY_OPTIONS = [1, 2, 3, 5, 10, 15, 20, 25] as const;

export type Difficulty = (typeof DIFFICULTY_OPTIONS)[number];

export interface CubeFixture {
  id: string;
  /** Nominal scramble length. Not an independently established exact distance. */
  scrambleLength: number;
  seed: number;
  /** Private local metadata. Never included in a decision request. */
  scramble: CubeMove[];
  initialFacelets: string;
  createdAt: number;
}

/** Small deterministic PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed(): number {
  if (typeof crypto !== "undefined" && "getRandomValues" in crypto) {
    return crypto.getRandomValues(new Uint32Array(1))[0]!;
  }
  return Math.floor(Math.random() * 0xffffffff);
}

/**
 * Generate a scramble by applying legal rotations to a solved cube. The same
 * face is never turned twice in a row, which removes the most obvious
 * cancellations. Scramble length is a nominal fixture parameter, not a claim
 * about optimal distance.
 */
export function generateScramble(
  length: number,
  seed: number,
): CubeMove[] {
  const random = mulberry32(seed);
  const moves: CubeMove[] = [];
  let previousFace: string | null = null;
  while (moves.length < length) {
    const faceIndex = Math.floor(random() * 6);
    const face = ["U", "R", "F", "D", "L", "B"][faceIndex]!;
    if (face === previousFace) continue;
    const turnIndex = Math.floor(random() * 3);
    const suffix = ["", "'", "2"][turnIndex]!;
    moves.push(`${face}${suffix}` as CubeMove);
    previousFace = face;
  }
  return moves;
}

export function generateFixture(
  scrambleLength: number,
  seed: number = randomSeed(),
): CubeFixture {
  const scramble = generateScramble(scrambleLength, seed);
  const initial = applyMoves(createSolved(), scramble);
  return {
    id: `fixture-${seed.toString(16)}-${scrambleLength}`,
    scrambleLength,
    seed,
    scramble,
    initialFacelets: initial.facelets,
    createdAt: Date.now(),
  };
}

export function solvedFixture(): CubeFixture {
  return {
    id: "fixture-solved",
    scrambleLength: 0,
    seed: 0,
    scramble: [],
    initialFacelets: createSolved().facelets,
    createdAt: Date.now(),
  };
}

export interface OneMoveFixture {
  move: CubeMove;
  initialFacelets: string;
  /** Private test metadata. Never sent to the model. */
  expectedActionId: string;
}

/** All 18 states one legal move away from solved, with the solving action. */
export function oneMoveFixtures(): OneMoveFixture[] {
  const solved = createSolved();
  return MOVES.map((move) => {
    const state = applyMove(solved, move);
    return {
      move,
      initialFacelets: state.facelets,
      expectedActionId: getActionByMove(invertMove(move)).id,
    };
  });
}

export function scrambleFaces(scramble: CubeMove[]): string[] {
  return scramble.map(moveFace);
}
