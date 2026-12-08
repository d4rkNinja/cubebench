import type { TwistyPlayer } from "cubing/twisty";

type TimelineInfo = Awaited<
  ReturnType<TwistyPlayer["experimentalModel"]["detailedTimelineInfo"]["get"]>
>;

const MAX_WAIT_FRAMES = 90;
const TIMESTAMP_EPSILON_MS = 0.5;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

export function moveCount(alg: string): number {
  const trimmed = alg.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}

function moves(alg: string): string[] {
  const trimmed = alg.trim();
  return trimmed === "" ? [] : trimmed.split(/\s+/);
}

/** True when `next` is exactly `previous` with one move appended. */
export function extendsByOneMove(previous: string, next: string): boolean {
  const previousMoves = moves(previous);
  const nextMoves = moves(next);
  if (nextMoves.length !== previousMoves.length + 1) return false;
  return previousMoves.every((move, index) => nextMoves[index] === move);
}

/** True when `next` keeps every move of `previous` and appends at least one. */
export function extendsSequence(previous: string, next: string): boolean {
  const previousMoves = moves(previous);
  const nextMoves = moves(next);
  if (nextMoves.length <= previousMoves.length) return false;
  return previousMoves.every((move, index) => nextMoves[index] === move);
}

export type AlgChangePlan = "animate" | "snap";

export interface AlgChangePlanOptions {
  previousAlg: string;
  nextAlg: string;
  animate: boolean;
  /** The first change after mount/setup must snap, never replay. */
  forceJump: boolean;
}

/**
 * Decide whether an algorithm change should be animated or snapped. Only a
 * change that appends moves to the currently shown sequence is animated; every
 * other change (scramble, reset, timeline seek, catch-up) snaps.
 */
export function planAlgChange({
  previousAlg,
  nextAlg,
  animate,
  forceJump,
}: AlgChangePlanOptions): AlgChangePlan {
  if (forceJump || !animate) return "snap";
  return extendsSequence(previousAlg, nextAlg) ? "animate" : "snap";
}

/**
 * Wait until the timeline has been re-indexed for a longer algorithm. This is
 * the signal that the appended move exists in the player's timeline and can be
 * played; it avoids both reading a stale indexer and guessing a leaf count.
 */
async function waitForTimelineGrowth(
  player: TwistyPlayer,
  previousEnd: number,
  isCancelled: () => boolean,
): Promise<boolean> {
  for (let attempt = 0; attempt < MAX_WAIT_FRAMES; attempt += 1) {
    if (isCancelled()) return false;
    const timeRange = await player.experimentalModel.timeRange.get();
    if (timeRange.end > previousEnd + TIMESTAMP_EPSILON_MS) return true;
    await nextFrame();
  }
  return false;
}

/**
 * Play the newly appended part of the timeline from wherever the player
 * currently is. Because the timestamp request is pinned to a number before the
 * algorithm changes, the player never jumps forward to the new end and then
 * back; it simply walks forward through the appended moves in order.
 *
 * Returns false when the player could not be prepared in time (the caller then
 * snaps to the end so the cube is never left on a stale state).
 */
export async function animateAppendedMoves(
  player: TwistyPlayer,
  alg: string,
  isCancelled: () => boolean,
): Promise<boolean> {
  const playingInfo = await player.experimentalModel.playingInfo.get();
  if (isCancelled()) return false;

  if (!playingInfo.playing) {
    const info: TimelineInfo =
      await player.experimentalModel.detailedTimelineInfo.get();
    if (isCancelled()) return false;
    // Pin the current position as a number. A smart request such as "end"
    // resolves against the new algorithm and would skip the animation.
    player.timestamp = info.timestamp;
  }

  const timeRange = await player.experimentalModel.timeRange.get();
  if (isCancelled()) return false;

  player.alg = alg;
  const ready = await waitForTimelineGrowth(
    player,
    timeRange.end,
    isCancelled,
  );
  if (!ready || isCancelled()) return false;

  player.controller.animationController.play({
    untilBoundary: "entire-timeline",
    autoSkipToOtherEndIfStartingAtBoundary: false,
  });
  return true;
}

/**
 * Jump to the end of the current timeline without replaying it. The request is
 * reasserted for a couple of frames so an in-flight animation frame cannot
 * leave the player on an intermediate timestamp.
 */
export async function snapToEnd(
  player: TwistyPlayer,
  isCancelled: () => boolean,
): Promise<void> {
  player.controller.animationController.pause();
  player.timestamp = "end";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await nextFrame();
    if (isCancelled()) return;
    player.timestamp = "end";
  }
}

/** Jump to the end of `alg`, replacing the shown sequence if needed. */
export async function snapToAlg(
  player: TwistyPlayer,
  alg: string,
  isCancelled: () => boolean,
): Promise<void> {
  player.controller.animationController.pause();
  // Replace the algorithm first: a smart "end" request then resolves against
  // the new (possibly shorter) timeline instead of flashing the old end state.
  player.alg = alg;
  await snapToEnd(player, isCancelled);
}
