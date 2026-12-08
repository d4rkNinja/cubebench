import {
  FACES,
  FACE_NORMALS,
  FACE_ORIENTATION,
  SOLVED_FACELETS,
  dot,
  type CubeState,
  type CubieState,
  type Face,
  type FaceGrids,
  type Vec3,
} from "./cube-state";
import {
  MOVES,
  isCubeMove,
  type CubeMove,
} from "./cube-moves";
import {
  deserialize,
  getFaceGrids,
  serialize,
  solvedState,
} from "./cube-serialization";
import {
  getCubies,
  validateFacelets,
} from "./cube-validation";

export interface CubeEngine {
  createSolved(): CubeState;
  applyMove(state: CubeState, move: CubeMove): CubeState;
  applyMoves(state: CubeState, moves: CubeMove[]): CubeState;
  serialize(state: CubeState): string;
  deserialize(facelets: string): CubeState;
  getFaceGrids(state: CubeState): FaceGrids;
  getCubies(state: CubeState): CubieState;
  validate(state: CubeState): boolean;
  isSolved(state: CubeState): boolean;
}

/*
 * Move tables are derived from 3D sticker geometry rather than hand-written
 * permutations. Each sticker has an integer position on the surface of the
 * cube; a face turn rotates the stickers in that layer by 90 degrees about the
 * face normal. The resulting permutation is then applied to the canonical
 * facelet string. The table is cross-checked against cubing.js in the test
 * suite.
 */

interface FaceletGeometry {
  face: Face;
  row: number;
  col: number;
  position: Vec3;
}

const SCALE = 2; // sticker centres are at coordinates 3 on the face axis and -2,0,2 otherwise

function faceletGeometry(): FaceletGeometry[] {
  const geometry: FaceletGeometry[] = [];
  for (const face of FACES) {
    const normal = FACE_NORMALS[face];
    const top = FACE_NORMALS[FACE_ORIENTATION[face].top];
    const left = FACE_NORMALS[FACE_ORIENTATION[face].left];
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        const position: Vec3 = [0, 1, 2].map(
          (axis) =>
            normal[axis]! * (SCALE + 1) +
            top[axis]! * (SCALE - row * 2) +
            left[axis]! * (SCALE - col * 2),
        ) as unknown as Vec3;
        geometry.push({ face, row, col, position });
      }
    }
  }
  return geometry;
}

const GEOMETRY = faceletGeometry();

const KEY_BY_POSITION = new Map<string, number>();
GEOMETRY.forEach((sticker, index) => {
  KEY_BY_POSITION.set(sticker.position.join(","), index);
});

function rotatePositiveQuarter(point: Vec3, axis: "x" | "y" | "z"): Vec3 {
  const [x, y, z] = point;
  if (axis === "x") return [x, -z, y];
  if (axis === "y") return [z, y, -x];
  return [-y, x, z];
}

function rotateClockwise(point: Vec3, face: Face, quarterTurns: 1 | 2 | 3): Vec3 {
  const normal = FACE_NORMALS[face];
  const axisIndex = normal[0] !== 0 ? 0 : normal[1] !== 0 ? 1 : 2;
  const axis = axisIndex === 0 ? "x" : axisIndex === 1 ? "y" : "z";
  const sign = normal[axisIndex]!;
  // Clockwise from outside is -90 degrees about the outward normal.
  const positiveTurns = (((4 - quarterTurns) * sign) % 4 + 4) % 4;
  let result = point;
  for (let turn = 0; turn < positiveTurns; turn += 1) {
    result = rotatePositiveQuarter(result, axis);
  }
  return result;
}

type Permutation = number[];

function clockwisePermutation(face: Face): Permutation {
  const normal = FACE_NORMALS[face];
  const permutation = GEOMETRY.map((_, index) => index);
  GEOMETRY.forEach((sticker, index) => {
    if (dot(sticker.position, normal) > 0) {
      const destination = rotateClockwise(sticker.position, face, 1);
      const destinationIndex = KEY_BY_POSITION.get(destination.join(","));
      if (destinationIndex === undefined) {
        throw new Error(
          `Geometry error: no sticker at rotated position for ${face}`,
        );
      }
      permutation[index] = destinationIndex;
    }
  });
  return permutation;
}

function compose(first: Permutation, second: Permutation): Permutation {
  // Apply `second`, then `first`.
  return second.map((destination) => first[destination]!);
}

function invert(permutation: Permutation): Permutation {
  const inverse = new Array<number>(permutation.length);
  permutation.forEach((destination, source) => {
    inverse[destination] = source;
  });
  return inverse;
}

const BASE_CLOCKWISE: Record<Face, Permutation> = Object.fromEntries(
  FACES.map((face) => [face, clockwisePermutation(face)]),
) as Record<Face, Permutation>;

const MOVE_PERMUTATIONS = {} as Record<CubeMove, Permutation>;
for (const move of MOVES) {
  const face = move[0] as Face;
  const clockwise = BASE_CLOCKWISE[face];
  if (move.endsWith("2")) {
    MOVE_PERMUTATIONS[move] = compose(clockwise, clockwise);
  } else if (move.endsWith("'")) {
    MOVE_PERMUTATIONS[move] = invert(clockwise);
  } else {
    MOVE_PERMUTATIONS[move] = clockwise;
  }
}

export function movePermutation(move: CubeMove): readonly number[] {
  return MOVE_PERMUTATIONS[move];
}

export function createSolved(): CubeState {
  return solvedState();
}

export function applyMove(state: CubeState, move: CubeMove): CubeState {
  if (!isCubeMove(move)) {
    throw new Error(`Illegal move: ${String(move)}`);
  }
  if (state.facelets.length !== 54) {
    throw new Error("Cannot apply a move to a malformed cube state.");
  }
  const permutation = MOVE_PERMUTATIONS[move];
  const source = state.facelets;
  const destination = new Array<string>(54);
  for (let index = 0; index < 54; index += 1) {
    destination[permutation[index]!] = source[index]!;
  }
  return { facelets: destination.join("") };
}

export function applyMoves(state: CubeState, moves: CubeMove[]): CubeState {
  return moves.reduce((current, move) => applyMove(current, move), state);
}

export function validate(state: CubeState): boolean {
  return validateFacelets(state.facelets);
}

export function isSolved(state: CubeState): boolean {
  return state.facelets === SOLVED_FACELETS;
}

export const cubeEngine: CubeEngine = {
  createSolved,
  applyMove,
  applyMoves,
  serialize,
  deserialize,
  getFaceGrids,
  getCubies: (state) => getCubies(state.facelets),
  validate,
  isSolved,
};
