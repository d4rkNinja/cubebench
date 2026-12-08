/**
 * Canonical cube representation.
 *
 * The cube is 54 facelets in U R F D L B face order. Each face is nine
 * stickers in row-major order as seen from outside the cube.
 */

export const FACES = ["U", "R", "F", "D", "L", "B"] as const;

export type Face = (typeof FACES)[number];

export const FACE_INDEX: Record<Face, number> = {
  U: 0,
  R: 1,
  F: 2,
  D: 3,
  L: 4,
  B: 5,
};

/** The solved cube. Face letters are durable face identities, not just colors. */
export const SOLVED_FACELETS =
  "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB" as const;

/**
 * Orientation of each face as seen from outside the cube. `top` is the
 * neighbouring face shown above this face in a 2D net, `left` the neighbour
 * shown to its left. These are the orientations used by the engine, the API
 * payload, the 2D net and the 3D viewer.
 */
export const FACE_ORIENTATION = {
  U: { top: "B", left: "L" },
  R: { top: "U", left: "F" },
  F: { top: "U", left: "L" },
  D: { top: "F", left: "L" },
  L: { top: "U", left: "B" },
  B: { top: "U", left: "R" },
} as const satisfies Record<Face, { top: Face; left: Face }>;

export type Vec3 = readonly [number, number, number];

/** Right-handed coordinates: +x right, +y up, +z front. */
export const FACE_NORMALS: Record<Face, Vec3> = {
  U: [0, 1, 0],
  R: [1, 0, 0],
  F: [0, 0, 1],
  D: [0, -1, 0],
  L: [-1, 0, 0],
  B: [0, 0, -1],
};

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Immutable authoritative cube state. The facelet string is the state identity. */
export interface CubeState {
  readonly facelets: string;
}

/** Each face as a 3x3 matrix of face identities, rows top to bottom. */
export type FaceGrids = Record<Face, string[][]>;

export interface PieceState {
  /** Current position, e.g. "URF". */
  position: string;
  /** Piece identity, e.g. "UBR" (its home position). */
  piece: string;
  /** Home position of this piece. */
  targetPosition: string;
  /** Documented standard orientation number (see cube-validation.ts). */
  orientation: number;
  /** Home face of each sticker -> the face it currently sits on. */
  stickers: Record<string, string>;
}

export interface CubieState {
  corners: PieceState[];
  edges: PieceState[];
}

export const CORNER_POSITIONS = [
  "URF",
  "UFL",
  "ULB",
  "UBR",
  "DFR",
  "DLF",
  "DBL",
  "DRB",
] as const;

export const EDGE_POSITIONS = [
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
] as const;

export type CornerPosition = (typeof CORNER_POSITIONS)[number];
export type EdgePosition = (typeof EDGE_POSITIONS)[number];

export function faceletIndex(face: Face, row: number, col: number): number {
  return FACE_INDEX[face] * 9 + row * 3 + col;
}

export function faceOfIndex(index: number): Face {
  const face = FACES[Math.floor(index / 9)];
  if (!face) {
    throw new RangeError(`Facelet index out of range: ${index}`);
  }
  return face;
}
