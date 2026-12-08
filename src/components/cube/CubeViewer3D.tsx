import { useEffect, useRef, useState } from "react";
import { TwistyPlayer } from "cubing/twisty";
import {
  animateAppendedMoves,
  planAlgChange,
  snapToAlg,
  snapToEnd,
} from "./twisty-animation";

export interface CubeViewer3DProps {
  setupAlg: string;
  alg: string;
  speed: number;
  locked: boolean;
  /** Animate only when the next committed move extends the current sequence. */
  animate: boolean;
  /** Increment to snap the player to the end of the current sequence. */
  catchUpToken: number;
  className?: string;
}

/**
 * Thin React wrapper around cubing.js TwistyPlayer. The player only renders the
 * authoritative move sequence; it is never the source of cube state.
 */
export function CubeViewer3D({
  setupAlg,
  alg,
  speed,
  locked,
  animate,
  catchUpToken,
  className,
}: CubeViewer3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<TwistyPlayer | null>(null);
  const previousAlg = useRef("");
  const forceJump = useRef(true);
  const animationToken = useRef(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let player: TwistyPlayer;
    try {
      player = new TwistyPlayer({
        puzzle: "3x3x3",
        visualization: "3D",
        controlPanel: "none",
        background: "none",
        hintFacelets: "none",
        experimentalSetupAnchor: "start",
        experimentalMovePressInput: locked ? "none" : "auto",
        experimentalDragInput: locked ? "none" : "auto",
        cameraLatitude: 35,
        cameraLongitude: 30,
        tempoScale: speed,
      });
    } catch {
      setFailed(true);
      return;
    }
    player.style.display = "grid";
    player.style.gridTemplateRows = "100%";
    player.style.width = "100%";
    player.style.height = "100%";
    player.style.minHeight = "320px";
    player.style.background = "transparent";
    container.appendChild(player);
    playerRef.current = player;
    return () => {
      animationToken.current += 1;
      playerRef.current = null;
      player.remove();
    };
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.experimentalSetupAlg = setupAlg;
    previousAlg.current = "";
    forceJump.current = true;
    const token = animationToken.current + 1;
    animationToken.current = token;
    void snapToEnd(player, () => animationToken.current !== token);
  }, [setupAlg]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const token = animationToken.current + 1;
    animationToken.current = token;
    const isCancelled = () => animationToken.current !== token;

    const plan = planAlgChange({
      previousAlg: previousAlg.current,
      nextAlg: alg,
      animate,
      forceJump: forceJump.current,
    });
    forceJump.current = false;
    previousAlg.current = alg;

    if (plan === "snap") {
      void snapToAlg(player, alg, isCancelled);
      return;
    }

    void animateAppendedMoves(player, alg, isCancelled).then((animated) => {
      if (!animated && !isCancelled()) {
        void snapToAlg(player, alg, isCancelled);
      }
    });
  }, [alg, animate]);

  useEffect(() => {
    if (catchUpToken === 0) return;
    const player = playerRef.current;
    if (!player) return;
    const token = animationToken.current + 1;
    animationToken.current = token;
    void snapToEnd(player, () => animationToken.current !== token);
  }, [catchUpToken]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.tempoScale = speed;
  }, [speed]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.experimentalMovePressInput = locked ? "none" : "auto";
    player.experimentalDragInput = locked ? "none" : "auto";
  }, [locked]);

  if (failed) {
    return (
      <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 p-4 text-center">
        <p className="font-mono text-xs text-destructive">
          3D viewer unavailable in this browser.
        </p>
        <p className="max-w-sm text-xs text-muted-foreground">
          WebGL or custom elements could not be initialized. Switch to the 2D
          net to inspect the cube.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={["touch-none select-none", className ?? ""].join(" ")}
    />
  );
}
