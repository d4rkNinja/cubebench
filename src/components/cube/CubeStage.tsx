import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Camera,
  Expand,
  Grid2X2,
  Minimize,
  RotateCcw,
  SkipForward,
  Tags,
  Undo2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  faceletsAtStep,
  matchAtStep,
  movesAtStep,
  viewStep,
} from "@/lib/session-view";
import { useSettingsStore } from "@/stores/settings-store";
import type { DecisionRecord } from "@/types/decision";
import type { SolverSession } from "@/types/session";
import { llmModelOrDefault } from "@/types/subq";
import { cn } from "@/lib/utils";
import { CubeNet } from "./CubeNet";

const CubeViewer3D = lazy(() =>
  import("./CubeViewer3D").then((module) => ({
    default: module.CubeViewer3D,
  })),
);

export interface CubeStageProps {
  session: SolverSession;
  records: DecisionRecord[];
  selectedStep: number | null;
  locked: boolean;
  onReturnToLive: () => void;
}

function statusTone(session: SolverSession): string {
  switch (session.status) {
    case "SOLVED":
      return "border-primary/50 bg-primary/10 text-primary-ink";
    case "UNSOLVED":
    case "ERROR":
      return "border-destructive/50 bg-destructive/10 text-destructive";
    case "RUNNING":
      return "border-primary/40 bg-primary/5 text-primary-ink";
    case "PAUSED":
    case "INTERRUPTED":
      return "border-[#e8d06f]/50 bg-[#e8d06f]/10 text-warning";
    default:
      return "border-border bg-muted/40 text-muted-foreground";
  }
}

export function CubeStage({
  session,
  records,
  selectedStep,
  locked,
  onReturnToLive,
}: CubeStageProps) {
  const viewerMode = useSettingsStore((state) => state.viewerMode);
  const setViewerMode = useSettingsStore((state) => state.setViewerMode);
  const showLabels = useSettingsStore((state) => state.showStickerLabels);
  const setShowLabels = useSettingsStore(
    (state) => state.setShowStickerLabels,
  );
  const speed = useSettingsStore((state) => state.animationSpeed);
  const solverProvider = useSettingsStore((state) => state.solverProvider);
  const llmConfig = useSettingsStore((state) => state.llmConfig);
  const activeModel =
    records[records.length - 1]?.model ??
    (solverProvider === "llm"
      ? llmModelOrDefault(llmConfig.model)
      : session.model);
  const compact = useMediaQuery("(max-width: 640px)");

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [cameraKey, setCameraKey] = useState(0);
  const [catchUpToken, setCatchUpToken] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const previousSelectedStep = useRef(selectedStep);

  const step = viewStep(records, selectedStep);
  const facelets = faceletsAtStep(session, records, step);
  const match = matchAtStep(session, records, step);
  const alg = movesAtStep(session, step).join(" ");
  const setupAlg = session.fixture.scramble.join(" ");
  const historical = selectedStep !== null;
  // Seeking (including returning to live) should snap; only moves committed
  // while already live are worth animating.
  const liveContinuation =
    selectedStep === null && previousSelectedStep.current === null;

  useEffect(() => {
    previousSelectedStep.current = selectedStep;
  }, [selectedStep]);

  useEffect(() => {
    const onChange = () =>
      setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await containerRef.current.requestFullscreen();
    }
  };

  return (
    <section
      ref={containerRef}
      aria-label="Cube stage"
      className={cn(
        "flex min-h-0 flex-col overflow-hidden border border-border bg-card",
        fullscreen && "h-svh w-svw border-0",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2.5 py-2">
        <Badge
          variant="outline"
          className={cn(
            "h-5 gap-1 rounded-sm px-1.5 font-mono text-[10px] uppercase tracking-wider",
            statusTone(session),
          )}
        >
          {session.status === "RUNNING" && (
            <span className="size-1.5 animate-pulse rounded-full bg-primary" />
          )}
          {session.status}
        </Badge>
        <span className="font-mono text-[10px] text-muted-foreground">
          {historical
            ? `replay · ${step}/${records.length}`
            : `live · ${step}/${records.length}`}
        </span>

        <div className="ml-auto flex items-center gap-1">
          {historical && (
            <Button
              size="xs"
              variant="outline"
              onClick={onReturnToLive}
              className="gap-1 font-mono text-[10px]"
            >
              <Undo2 className="size-3" />
              Return to live
            </Button>
          )}
          {viewerMode === "3d" && (
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => setCatchUpToken((value) => value + 1)}
              aria-label="Skip animation to latest state"
              title="Skip animation to latest state"
            >
              <SkipForward />
            </Button>
          )}
          <Button
            size="icon-xs"
            variant={viewerMode === "2d" ? "secondary" : "ghost"}
            onClick={() => setViewerMode(viewerMode === "3d" ? "2d" : "3d")}
            aria-label="Toggle 3D or 2D viewer"
            title="Toggle 3D / 2D"
          >
            {viewerMode === "3d" ? <Grid2X2 /> : <Camera />}
          </Button>
          {viewerMode === "2d" && (
            <Button
              size="icon-xs"
              variant={showLabels ? "secondary" : "ghost"}
              onClick={() => setShowLabels(!showLabels)}
              aria-label="Toggle sticker labels"
              title="Toggle sticker labels"
            >
              <Tags />
            </Button>
          )}
          {viewerMode === "3d" && (
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => setCameraKey((value) => value + 1)}
              aria-label="Reset camera"
              title="Reset camera"
            >
              <RotateCcw />
            </Button>
          )}
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={() => void toggleFullscreen()}
            aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
          >
            {fullscreen ? <Minimize /> : <Expand />}
          </Button>
        </div>
      </div>

      <div
        className={cn(
          "pixel-dots relative flex min-h-[360px] flex-1 touch-none select-none items-center justify-center overflow-hidden p-3 sm:min-h-[440px] lg:min-h-[520px]",
          fullscreen && "min-h-0",
        )}
      >
        {viewerMode === "2d" ? (
          <div className="flex w-full items-center justify-center overflow-auto py-2">
            <CubeNet
              facelets={facelets}
              size={compact ? "sm" : "md"}
              showLabels={showLabels}
            />
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex w-full max-w-md flex-col items-center gap-3">
                <Skeleton className="aspect-square w-full max-w-sm" />
                <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Loading 3D viewer…
                </span>
              </div>
            }
          >
            <CubeViewer3D
              key={cameraKey}
              setupAlg={setupAlg}
              alg={alg}
              speed={speed}
              locked={locked}
              animate={liveContinuation}
              catchUpToken={catchUpToken}
              className="h-full w-full"
            />
          </Suspense>
        )}

        {session.status === "SOLVED" && (
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
            <span className="border border-primary/60 bg-background/90 px-3 py-1 font-pixel text-sm text-primary-ink">
              SOLVED
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground">
        <span>scramble {session.fixture.scrambleLength}</span>
        <span>seed {session.fixture.seed}</span>
        <span
          title="Share of stickers matching the solved cube. Descriptive only: it is not a solve distance and the model never sees it."
          className={cn(
            match.delta > 0
              ? "text-primary-ink"
              : match.delta < 0
                ? "text-destructive"
                : undefined,
          )}
        >
          match {match.percent}%
          {match.delta !== 0 &&
            ` (${match.delta > 0 ? "+" : ""}${match.delta})`}
        </span>
        <span className="truncate">{activeModel}</span>
        <span className="ml-auto hidden sm:inline">
          {viewerMode === "3d" ? "drag to orbit · scroll to zoom" : "2D facelet net"}
        </span>
      </div>
    </section>
  );
}
