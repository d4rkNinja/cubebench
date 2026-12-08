import {
  CORNER_POSITIONS,
  EDGE_POSITIONS,
  FACES,
  FACE_NORMALS,
  FACE_ORIENTATION,
  dot,
  faceletIndex,
  type CubieState,
  type Face,
  type PieceState,
  type Vec3,
} from "./cube-state";
import { isFaceletString } from "./cube-serialization";

/**
 * Orientation definitions
 * -----------------------
 * Corners: the three faces meeting at a corner are put in a fixed outward
 * order (a, b, c) with the right-handed condition (a x b) . c > 0. The piece's
 * home faces and the position's current faces are each ordered this way. The
 * orientation is the cyclic offset k in {0,1,2} such that home sticker i sits
 * on current face (i + k) mod 3. A home-oriented piece has k = 0. The sum of k
 * over the eight corners is invariant modulo 3 for every legal state.
 *
 * Edges: each edge position's two faces are ordered by a fixed priority
 * (U/D, then F/B, then R/L), and each edge piece's home faces are ordered the
 * same way. Orientation is 0 when the sticker mapping preserves that order and
 * 1 when it reverses it. The sum is invariant modulo 2.
 *
 * Sticker-to-face mappings are exposed for every piece as well, since numeric
 * orientation is easy to misread.
 */

interface StickerLocation {
  face: Face;
  index: number;
}

function positionFaces(position: string): Face[] {
  return position.split("") as Face[];
}

function stickerLocations(faces: Face[]): StickerLocation[] {
  return faces.map((face) => {
    const others = faces.filter((other) => other !== face);
    const direction = [0, 1, 2].map((axis) =>
      others.reduce((sum, other) => sum + FACE_NORMALS[other][axis]!, 0),
    ) as unknown as Vec3;
    const topDir = FACE_NORMALS[FACE_ORIENTATION[face].top];
    const leftDir = FACE_NORMALS[FACE_ORIENTATION[face].left];
    const row = 1 - dot(direction, topDir);
    const col = 1 - dot(direction, leftDir);
    return { face, index: faceletIndex(face, row, col) };
  });
}

const CORNER_STICKERS = new Map(
  CORNER_POSITIONS.map((position) => [
    position,
    stickerLocations(positionFaces(position)),
  ]),
);

const EDGE_STICKERS = new Map(
  EDGE_POSITIONS.map((position) => [
    position,
    stickerLocations(positionFaces(position)),
  ]),
);

const CORNER_KEY_TO_POSITION = new Map(
  CORNER_POSITIONS.map((position) => [
    positionFaces(position).sort().join(""),
    position,
  ]),
);

const EDGE_KEY_TO_POSITION = new Map(
  EDGE_POSITIONS.map((position) => [
    positionFaces(position).sort().join(""),
    position,
  ]),
);

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function orderedFaces(faces: Face[]): [Face, Face, Face] {
  const [a, b, c] = faces;
  if (!a || !b || !c) throw new Error(`Expected three faces, got ${faces.join("")}`);
  const triple = dot(cross(FACE_NORMALS[a], FACE_NORMALS[b]), FACE_NORMALS[c]);
  return triple > 0 ? [a, b, c] : [a, c, b];
}

export function cornerOrientation(
  piece: string,
  stickers: Record<string, string>,
): number {
  const home = orderedFaces(positionFaces(piece));
  const current = orderedFaces(
    Object.keys(stickers).map((face) => stickers[face]! as Face),
  );
  for (let offset = 0; offset < 3; offset += 1) {
    if (home.every((face, i) => stickers[face] === current[(i + offset) % 3])) {
      return offset;
    }
  }
  throw new Error(`Inconsistent corner stickers for piece ${piece}`);
}

function edgeFacePriority(face: Face): number {
  if (face === "U" || face === "D") return 0;
  if (face === "F" || face === "B") return 1;
  return 2;
}

function orderedEdgeFaces(faces: Face[]): [Face, Face] {
  const [a, b] = faces;
  if (!a || !b) throw new Error(`Expected two faces, got ${faces.join("")}`);
  return edgeFacePriority(a) <= edgeFacePriority(b) ? [a, b] : [b, a];
}

export function edgeOrientation(
  piece: string,
  stickers: Record<string, string>,
): number {
  const [homeA, homeB] = orderedEdgeFaces(positionFaces(piece));
  const [currentA, currentB] = orderedEdgeFaces(
    Object.keys(stickers).map((face) => stickers[face]! as Face),
  );
  const mapped: [string | undefined, string | undefined] = [
    stickers[homeA],
    stickers[homeB],
  ];
  return mapped[0] === currentA && mapped[1] === currentB ? 0 : 1;
}

function readPiece(
  flat: string[],
  position: string,
  locations: StickerLocation[],
  keyToPosition: Map<string, string>,
  kind: "corner" | "edge",
): PieceState {
  const colors = locations.map((location) => flat[location.index]!);
  const key = [...colors].sort().join("");
  const piece = keyToPosition.get(key);
  if (!piece) {
    throw new Error(`Invalid ${kind} stickers at ${position}: ${colors.join("")}`);
  }
  const stickers: Record<string, string> = {};
  locations.forEach((location, i) => {
    stickers[colors[i]!] = location.face;
  });
  const orientation =
    kind === "corner"
      ? cornerOrientation(piece, stickers)
      : edgeOrientation(piece, stickers);
  return {
    position,
    piece,
    targetPosition: piece,
    orientation,
    stickers,
  };
}

/** Derive the physical corner and edge state directly from the facelets. */
export function getCubies(facelets: string): CubieState {
  if (!isFaceletString(facelets)) {
    throw new Error("Cannot read cubies from a malformed facelet string.");
  }
  const flat = facelets.split("");
  const corners = CORNER_POSITIONS.map((position) =>
    readPiece(
      flat,
      position,
      CORNER_STICKERS.get(position)!,
      CORNER_KEY_TO_POSITION,
      "corner",
    ),
  );
  const edges = EDGE_POSITIONS.map((position) =>
    readPiece(
      flat,
      position,
      EDGE_STICKERS.get(position)!,
      EDGE_KEY_TO_POSITION,
      "edge",
    ),
  );
  return { corners, edges };
}

function permutationParity(pieces: string[], solvedOrder: readonly string[]): number {
  const perm = pieces.map((piece) => solvedOrder.indexOf(piece));
  let inversions = 0;
  for (let i = 0; i < perm.length; i += 1) {
    for (let j = i + 1; j < perm.length; j += 1) {
      if (perm[i]! > perm[j]!) inversions += 1;
    }
  }
  return inversions % 2;
}

/** Full structural validation of a cube state. */
export function validateFacelets(facelets: string): boolean {
  if (!isFaceletString(facelets)) return false;

  const counts = new Map<string, number>();
  for (const char of facelets) {
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  for (const face of FACES) {
    if (counts.get(face) !== 9) return false;
    if (facelets[faceletIndex(face, 1, 1)] !== face) return false;
  }

  let cubies: CubieState;
  try {
    cubies = getCubies(facelets);
  } catch {
    return false;
  }

  const cornerPieces = cubies.corners.map((piece) => piece.piece);
  const edgePieces = cubies.edges.map((piece) => piece.piece);
  if (new Set(cornerPieces).size !== CORNER_POSITIONS.length) return false;
  if (new Set(edgePieces).size !== EDGE_POSITIONS.length) return false;

  const cornerTwist =
    cubies.corners.reduce((sum, piece) => sum + piece.orientation, 0) % 3;
  if (cornerTwist !== 0) return false;

  const edgeFlip =
    cubies.edges.reduce((sum, piece) => sum + piece.orientation, 0) % 2;
  if (edgeFlip !== 0) return false;

  const cornerParity = permutationParity(cornerPieces, CORNER_POSITIONS);
  const edgeParity = permutationParity(edgePieces, EDGE_POSITIONS);
  return cornerParity === edgeParity;
}

/** Descriptive placement counts. Observational only, never fed into action choice. */
export function piecePlacementStats(cubies: CubieState): {
  cornersPositioned: number;
  cornersOriented: number;
  edgesPositioned: number;
  edgesOriented: number;
} {
  return {
    cornersPositioned: cubies.corners.filter(
      (piece) => piece.position === piece.targetPosition,
    ).length,
    cornersOriented: cubies.corners.filter((piece) => piece.orientation === 0)
      .length,
    edgesPositioned: cubies.edges.filter(
      (piece) => piece.position === piece.targetPosition,
    ).length,
    edgesOriented: cubies.edges.filter((piece) => piece.orientation === 0).length,
  };
}
