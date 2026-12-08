import type { Face } from "@/engine/cube/cube-state";

/**
 * Sticker palette tuned for the dark graphite instrument UI. Face identities
 * are durable ("U" stays the up face after a turn), so the colors are keyed by
 * identity rather than by position.
 */
export const FACE_COLORS: Record<Face, string> = {
  U: "#e9e7df",
  R: "#cf4b3f",
  F: "#3f9e54",
  D: "#e3c341",
  L: "#dd8a2f",
  B: "#3f6fd1",
};

const DARK_TEXT = "#111214";
const LIGHT_TEXT = "#f7f5ef";

/** Faces whose sticker background is light enough to need dark text. */
const DARK_TEXT_FACES: ReadonlySet<Face> = new Set<Face>(["U", "D"]);

/** Readable text color for a sticker of the given face. */
export function stickerTextColor(face: Face): string {
  return DARK_TEXT_FACES.has(face) ? DARK_TEXT : LIGHT_TEXT;
}
