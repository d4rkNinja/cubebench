import { ACTIONS } from "@/engine/cube/cube-moves";
import { MoveNotation } from "@/components/cube/MoveNotation";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface ProbabilityBarsProps {
  probabilities: Record<string, number> | null;
  selectedActionId: string;
}

const UNIFORM = 1 / 18;

export function ProbabilityBars({
  probabilities,
  selectedActionId,
}: ProbabilityBarsProps) {
  if (!probabilities) {
    return (
      <p className="px-3 py-4 font-mono text-[10px] text-muted-foreground">
        This response did not include action probabilities.
      </p>
    );
  }

  const max = Math.max(
    UNIFORM,
    ...ACTIONS.map((action) => probabilities[action.id] ?? 0),
  );

  return (
    <div className="px-2.5 py-2">
      <div className="mb-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
        <span>All 18 actions · canonical order</span>
        <span>uniform {formatPercent(UNIFORM, 2)}</span>
      </div>
      <ol className="grid gap-0.5">
        {ACTIONS.map((action) => {
          const value = probabilities[action.id] ?? 0;
          const selected = action.id === selectedActionId;
          const width = Math.max(0, Math.min(100, (value / max) * 100));
          return (
            <li
              key={action.id}
              className={cn(
                "grid grid-cols-[2.4rem_5.2rem_1fr_3.2rem] items-center gap-1.5 px-1 py-0.5 sm:grid-cols-[2.4rem_6rem_1fr_3.4rem]",
                selected && "bg-primary/10",
              )}
            >
              <MoveNotation move={action.move} size="sm" active={selected} />
              <span
                className={cn(
                  "truncate font-mono text-[9px]",
                  selected ? "text-primary-ink" : "text-muted-foreground",
                )}
                title={action.id}
              >
                {action.id}
              </span>
              <span className="relative h-2.5 overflow-hidden border border-border/70 bg-muted/40">
                <span
                  className={cn(
                    "absolute inset-y-0 left-0 transition-[width] duration-300",
                    selected ? "bg-primary" : "bg-foreground/25",
                  )}
                  style={{ width: `${width}%` }}
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 border-l border-dashed border-foreground/25"
                  style={{ left: `${(UNIFORM / max) * 100}%` }}
                />
              </span>
              <span
                className={cn(
                  "tabular text-right font-mono text-[10px]",
                  selected ? "text-primary-ink" : "text-muted-foreground",
                )}
              >
                {formatPercent(value, 2)}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1.5 border-t border-border pt-1.5 font-mono text-[9px] text-muted-foreground">
        Values are shown exactly as returned, in canonical order. No ranking,
        smoothing, or fallback is applied.
      </p>
    </div>
  );
}
