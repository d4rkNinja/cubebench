import { useEffect, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Pause,
  Play,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MoveNotation } from "@/components/cube/MoveNotation";
import { useSessionStore } from "@/stores/session-store";
import { matchSeries } from "@/lib/session-view";
import { cn } from "@/lib/utils";

function repeatedSteps(
  initialFacelets: string,
  records: readonly { stateAfter: string }[],
): boolean[] {
  const seen = new Set<string>([initialFacelets]);
  return records.map((record) => {
    const repeated = seen.has(record.stateAfter);
    seen.add(record.stateAfter);
    return repeated;
  });
}

export function MoveTimeline() {
  const session = useSessionStore((state) => state.session);
  const records = useSessionStore((state) => state.records);
  const selectedStep = useSessionStore((state) => state.selectedStep);
  const selectStep = useSessionStore((state) => state.selectStep);
  const replaying = useSessionStore((state) => state.replaying);
  const startReplay = useSessionStore((state) => state.startReplay);
  const stopReplay = useSessionStore((state) => state.stopReplay);
  const busy = useSessionStore((state) => state.busy);

  const stripRef = useRef<HTMLDivElement | null>(null);
  const current = selectedStep ?? records.length;
  const repeats = repeatedSteps(session?.fixture.initialFacelets ?? "", records);
  const matches = session ? matchSeries(session, records) : [];

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const active = strip.querySelector<HTMLElement>('[data-active="true"]');
    if (!active) return;
    // Scroll only the strip. scrollIntoView() also scrolls the page, which
    // dragged the whole app sideways as the timeline grew.
    const stripRect = strip.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const centered =
      strip.scrollLeft +
      (activeRect.left - stripRect.left) -
      (stripRect.width - activeRect.width) / 2;
    const max = Math.max(0, strip.scrollWidth - strip.clientWidth);
    strip.scrollTo({
      left: Math.max(0, Math.min(centered, max)),
      behavior: "smooth",
    });
  }, [current, records.length]);

  return (
    <section
      aria-label="Move timeline"
      className="border border-border bg-card"
    >
      <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
        <span className="mr-1 font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
          Timeline
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() => selectStep(0)}
          disabled={records.length === 0}
          aria-label="Jump to initial state"
          title="Initial state"
        >
          <ChevronsLeft />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() => selectStep(Math.max(0, current - 1))}
          disabled={records.length === 0 || current === 0}
          aria-label="Previous decision"
          title="Previous"
        >
          <ChevronLeft />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() =>
            selectStep(Math.min(records.length, current + 1))
          }
          disabled={records.length === 0 || current === records.length}
          aria-label="Next decision"
          title="Next"
        >
          <ChevronRight />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() => selectStep(null)}
          disabled={selectedStep === null}
          aria-label="Jump to latest state"
          title="Latest / live"
        >
          <ChevronsRight />
        </Button>
        <span className="tabular ml-1 font-mono text-[10px] text-muted-foreground">
          {current}/{records.length}
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          className="ml-auto"
          onClick={() => (replaying ? stopReplay() : startReplay())}
          disabled={busy || records.length === 0}
          aria-label={replaying ? "Pause replay" : "Play replay"}
          title={replaying ? "Pause replay" : "Replay"}
        >
          {replaying ? <Pause /> : <Play />}
        </Button>
      </div>

      {records.length === 0 ? (
        <p className="px-3 py-3 font-mono text-[10px] text-muted-foreground">
          No moves yet. Start the solver or run a single decision step.
        </p>
      ) : (
        <div
          ref={stripRef}
          className="flex gap-1 overflow-x-auto px-2 py-2 [scrollbar-width:thin]"
        >
          <button
            type="button"
            data-active={current === 0}
            onClick={() => selectStep(0)}
            className={cn(
              "flex h-11 shrink-0 flex-col items-center justify-center border px-2 font-mono text-[10px]",
              current === 0
                ? "border-primary bg-primary/10 text-primary-ink"
                : "border-border bg-background text-muted-foreground hover:border-foreground/40",
            )}
          >
            <span className="text-[9px] opacity-60">start</span>
            <span>
              init
              {matches[0] && (
                <span className="ml-0.5 text-[8px] opacity-70">
                  {matches[0].percent}%
                </span>
              )}
            </span>
          </button>
          {records.map((record, index) => {
            const step = index + 1;
            const active = current === step;
            const match = matches[index + 1];
            return (
              <button
                key={record.step}
                type="button"
                data-active={active}
                onClick={() => selectStep(step)}
                title={`Step ${step}: ${record.selectedActionId} · match ${match?.percent ?? 0}%${match && match.delta !== 0 ? ` (${match.delta > 0 ? "+" : ""}${match.delta})` : ""}${repeats[index] ? " (state repeated)" : ""}`}
                className={cn(
                  "flex h-11 min-w-12 shrink-0 flex-col items-center justify-center border px-2",
                  active
                    ? "border-primary bg-primary/10"
                    : "border-border bg-background hover:border-foreground/40",
                )}
              >
                <span className="flex items-baseline gap-0.5 font-mono text-[9px] text-muted-foreground">
                  {step}
                  {match && (
                    <span
                      className={cn(
                        "text-[8px]",
                        match.delta > 0
                          ? "text-primary-ink"
                          : match.delta < 0
                            ? "text-destructive"
                            : "opacity-60",
                      )}
                    >
                      {match.percent}%
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "font-pixel text-sm leading-none",
                    active ? "text-primary-ink" : "text-foreground",
                  )}
                >
                  <MoveNotation move={record.selectedMove} />
                  {repeats[index] && (
                    <span
                      className="ml-0.5 align-super text-[8px] text-warning"
                      aria-label="state repeated"
                    >
                      ◆
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
