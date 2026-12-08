import { useState } from "react";
import { Loader2, ScanSearch, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { CubeNet } from "@/components/cube/CubeNet";
import { MoveNotation } from "@/components/cube/MoveNotation";
import { cubeEngine } from "@/engine/cube/cube-engine";
import {
  ACTIONS,
  ACTION_DESCRIPTIONS,
  type ActionId,
} from "@/engine/cube/cube-moves";
import { checkMove } from "@/engine/decision/move-check";
import {
  buildMoveScoreRequest,
  MOVE_SCORE_LEGEND,
} from "@/engine/decision/move-score-request";
import {
  requestMoveScore,
  type SubQScoreResult,
} from "@/providers/subq/subq-client";
import { stickerMatch } from "@/lib/session-view";
import { cn } from "@/lib/utils";
import { useApiKeyStore } from "@/stores/api-key-store";
import { useSessionStore } from "@/stores/session-store";

function scoreEntries(score: SubQScoreResult) {
  return Object.entries(score.probabilities)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([key, probability]) => ({
      key,
      label:
        score.legend[key] ??
        MOVE_SCORE_LEGEND[Number(key)] ??
        `level ${key}`,
      probability,
    }));
}

function levelLabel(score: SubQScoreResult): string {
  const nearest = Math.round(score.score);
  return (
    score.legend[String(nearest)] ??
    MOVE_SCORE_LEGEND[nearest] ??
    "unrated"
  );
}

export function MoveCheckDialog() {
  const session = useSessionStore((state) => state.session);
  // Move scoring uses the SubQ Decisions API, so it reads the SubQ slot.
  const apiKey = useApiKeyStore((state) => state.apiKeys.subq);

  const [open, setOpen] = useState(false);
  const [actionId, setActionId] = useState<ActionId | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scored, setScored] = useState<{
    key: string;
    result: SubQScoreResult;
  } | null>(null);

  const currentFacelets = session?.currentFacelets ?? "";
  const currentState = session
    ? cubeEngine.deserialize(session.currentFacelets)
    : null;
  const check =
    currentState && actionId ? checkMove(currentState, actionId) : null;
  const checkKey = `${currentFacelets}:${actionId ?? ""}`;
  const score = scored?.key === checkKey ? scored.result : null;
  const maxLevel = Math.max(
    MOVE_SCORE_LEGEND.length - 1,
    Object.keys(score?.legend ?? {}).length - 1,
  );

  const runScore = async () => {
    if (!session || !check) return;
    if (!apiKey) {
      setError("Add a SubQ API key first. It stays in memory only.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const request = buildMoveScoreRequest(session, check);
      const controller = new AbortController();
      const result = await requestMoveScore({
        apiKey,
        signal: controller.signal,
        timeoutMs: session.settings.requestTimeoutMs,
        maxRetries: session.settings.maxRetries,
        requestBody: request,
      });
      setScored({ key: checkKey, result });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "SubQ could not score this move.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Check a move"
          title="Move check"
        >
          <ScanSearch />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanSearch className="size-4 text-primary-ink" />
            Move check
          </DialogTitle>
          <DialogDescription>
            Pass a move, see the factual result, then ask SubQ Snap to score
            how correct it is. Nothing is applied to the run.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
            <span>step {session?.executedMoves.length ?? 0}</span>
            <span>
              current match{" "}
              {stickerMatch(session?.currentFacelets ?? "")}%
            </span>
            <span className="truncate">{session?.model ?? "no session"}</span>
          </div>

          <div className="grid grid-cols-6 gap-1">
            {ACTIONS.map((action) => (
              <button
                key={action.id}
                type="button"
                aria-pressed={actionId === action.id}
                onClick={() => {
                  setActionId(action.id);
                  setError(null);
                }}
                className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <MoveNotation
                  move={action.move}
                  size="sm"
                  active={actionId === action.id}
                  muted={actionId !== action.id}
                  className="w-full"
                />
              </button>
            ))}
          </div>

          {check ? (
            <div className="grid gap-2 border border-border bg-background p-2 sm:grid-cols-[auto_1fr]">
              <div className="mx-auto grid content-start gap-1 sm:mx-0">
                <CubeNet facelets={check.resultingFacelets} size="sm" />
                {check.solved && (
                  <span className="text-center font-pixel text-xs text-primary-ink">
                    SOLVED
                  </span>
                )}
              </div>
              <div className="grid content-start gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                    Result
                  </span>
                  <Badge
                    variant="outline"
                    className="h-5 rounded-sm px-1 font-mono text-[9px]"
                  >
                    {check.actionId}
                  </Badge>
                  {check.solved && (
                    <Badge className="h-5 rounded-sm px-1 font-mono text-[9px]">
                      SOLVED
                    </Badge>
                  )}
                </div>
                <p className="font-mono text-[10px] text-muted-foreground">
                  {ACTION_DESCRIPTIONS[check.actionId]}
                </p>
                <div className="flex items-center gap-2 font-mono text-[10px]">
                  <span>match {check.matchPercent}%</span>
                  <span
                    className={cn(
                      check.deltaPercent > 0
                        ? "text-primary-ink"
                        : check.deltaPercent < 0
                          ? "text-destructive"
                          : "text-muted-foreground",
                    )}
                  >
                    {check.deltaPercent > 0 ? "+" : ""}
                    {check.deltaPercent}
                  </span>
                </div>
                <Progress value={check.matchPercent} />
                <p className="break-all font-mono text-[9px] leading-relaxed text-muted-foreground">
                  {check.resultingFacelets}
                </p>
              </div>
            </div>
          ) : (
            <p className="border border-dashed border-border px-3 py-4 text-center font-mono text-[10px] text-muted-foreground">
              Pick one of the 18 legal moves to check it.
            </p>
          )}

          <div className="grid gap-2 border border-border p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                SubQ score
              </span>
              <Button
                size="xs"
                onClick={() => void runScore()}
                disabled={loading || !check || !apiKey}
              >
                {loading ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Sparkles />
                )}
                {loading ? "Scoring…" : "Score with SubQ"}
              </Button>
              {!apiKey && (
                <span className="font-mono text-[9px] text-muted-foreground">
                  API key required
                </span>
              )}
            </div>

            {score ? (
              <>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-pixel text-2xl text-primary-ink">
                    {score.score.toFixed(2)}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    / {maxLevel} · {levelLabel(score)}
                  </span>
                  <Badge
                    variant="outline"
                    className="ml-auto h-5 rounded-sm px-1 font-mono text-[9px]"
                  >
                    confidence {(score.confidence * 100).toFixed(0)}%
                  </Badge>
                </div>
                <div className="grid gap-1">
                  {scoreEntries(score).map((entry) => (
                    <div
                      key={entry.key}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"
                    >
                      <span className="truncate font-mono text-[9px] text-muted-foreground">
                        {entry.label}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-24 bg-muted sm:w-32">
                          <span
                            className="block h-full bg-primary"
                            style={{ width: `${entry.probability * 100}%` }}
                          />
                        </span>
                        <span className="tabular w-10 text-right font-mono text-[9px]">
                          {(entry.probability * 100).toFixed(1)}%
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
                <p className="font-mono text-[9px] text-muted-foreground">
                  SubQ Snap's judgment of the move, not a solver result.{" "}
                  {score.inputTokens.toLocaleString()} input tokens ·{" "}
                  {Math.round(score.latencyMs)} ms.
                </p>
              </>
            ) : (
              <p className="font-mono text-[9px] text-muted-foreground">
                No score yet. The move is checked locally above; scoring sends
                one request to SubQ.
              </p>
            )}

            {error && (
              <p className="font-mono text-[10px] text-destructive">{error}</p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
