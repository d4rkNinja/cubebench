import {
  FACES,
  FACE_INDEX,
  SOLVED_FACELETS,
  type CubeState,
  type Face,
  type FaceGrids,
} from "./cube-state";

const FACE_SET = new Set<string>(FACES);

export const FACELET_PATTERN = /^[URFDLB]{54}$/;

export function isFaceletString(value: unknown): value is string {
  return typeof value === "string" && FACELET_PATTERN.test(value);
}

/** Parse a canonical facelet string into per-face rows. Throws on malformed input. */
export function parseFacelets(facelets: string): Face[][] {
  if (!isFaceletString(facelets)) {
    throw new Error(
      "Invalid cube serialization: expected 54 facelets from the alphabet URFDLB.",
    );
  }
  const faces: Face[][] = [];
  for (let faceIndex = 0; faceIndex < 6; faceIndex += 1) {
    const start = faceIndex * 9;
    const chars = facelets.slice(start, start + 9).split("");
    for (const char of chars) {
      if (!FACE_SET.has(char)) {
        throw new Error(`Invalid facelet: ${char}`);
      }
    }
    faces.push(chars as Face[]);
  }
  return faces;
}

export function serialize(state: CubeState): string {
  return state.facelets;
}

export function deserialize(facelets: string): CubeState {
  parseFacelets(facelets);
  return { facelets };
}

export function getFaceGrids(state: CubeState): FaceGrids {
  const faces = parseFacelets(state.facelets);
  const grids = {} as FaceGrids;
  FACES.forEach((face, index) => {
    const stickers = faces[index]!;
    grids[face] = [
      stickers.slice(0, 3),
      stickers.slice(3, 6),
      stickers.slice(6, 9),
    ];
  });
  return grids;
}

export function solvedState(): CubeState {
  return { facelets: SOLVED_FACELETS };
}

/** Human-readable 2D net, useful in logs and exports. */
export function formatNet(state: CubeState): string {
  const g = getFaceGrids(state);
  const blank = "      ";
  const row = (face: Face, r: number) => g[face][r]!.join(" ");
  return [
    `${blank}${row("U", 0)}`,
    `${blank}${row("U", 1)}`,
    `${blank}${row("U", 2)}`,
    `${row("L", 0)}   ${row("F", 0)}   ${row("R", 0)}   ${row("B", 0)}`,
    `${row("L", 1)}   ${row("F", 1)}   ${row("R", 1)}   ${row("B", 1)}`,
    `${row("L", 2)}   ${row("F", 2)}   ${row("R", 2)}   ${row("B", 2)}`,
    `${blank}${row("D", 0)}`,
    `${blank}${row("D", 1)}`,
    `${blank}${row("D", 2)}`,
  ].join("\n");
}

export function faceIndex(face: Face): number {
  return FACE_INDEX[face];
}
