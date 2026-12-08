import { SOLVED_FACELETS } from "./cube-state";

/**
 * Percentage (rounded integer) of positions that equal the target cube. The
 * target defaults to the solved cube. This is a descriptive similarity score,
 * not a solve distance: it never ranks or picks moves.
 */
export function stickerMatch(
  facelets: string,
  target: string = SOLVED_FACELETS,
): number {
  let matches = 0;
  for (let index = 0; index < target.length; index += 1) {
    if (facelets[index] === target[index]) matches += 1;
  }
  return Math.round((matches / target.length) * 100);
}
