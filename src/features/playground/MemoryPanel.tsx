import {
  ChevronDown,
  Database,
  Repeat2,
  RotateCw,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { MoveNotation } from "@/components/cube/MoveNotation";
import type { DecisionMemory } from "@/engine/decision/decision-memory";
import { formatPercent } from "@/lib/format";
import type { Face } from "@/engine/cube/cube-state";
import type { SolverSession } from "@/types/session";

export interface MemoryPanelProps {
  memory: DecisionMemory | null;
  session: SolverSession;
}

const FACES: Face[] = ["U", "R", "F", "D", "L", "B"];

function shortState(state: string): string {
  return `${state.slice(0, 9)}…`;
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone?: "warn" | "default";
}) {
  return (
    <div className="border border-border bg-background px-2 py-1.5">
      <div className="font-mono text-[8px] uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </div>
      <div
        className={
          tone === "warn" && Number(value) > 0
            ? "tabular font-mono text-sm text-warning"
            : "tabular font-mono text-sm text-foreground"
        }
      >
        {value}
      </div>
    </div>
  );
}

export function MemoryPanel({ memory, session }: MemoryPanelProps) {
  if (!memory) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
        <Database className="size-4 text-muted-foreground" />
        <p className="font-mono text-[10px] text-muted-foreground">
          Memory is empty. It is rebuilt from committed decisions.
        </p>
      </div>
    );
  }

  const coverage = memory.getCoverage();
  const observations = memory.getObservations();
  const cycles = memory.getRelevantCycles();
  const transitions = memory.getRecentTransitions(32);
  const maxFace = Math.max(
    1,
    ...FACES.map((face) => observations.faceActionDistribution[face]),
  );

  return (
    <div className="grid gap-2 p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant="outline"
          className="h-5 gap-1 rounded-sm border-primary/40 px-1.5 font-mono text-[8px] text-primary-ink"
        >
          <Database className="size-2.5" />
          included in next request
        </Badge>
        <span className="font-mono text-[9px] text-muted-foreground">
          {coverage.recentTransitionsIncluded}/{coverage.recentTransitionsTotal}{" "}
          transitions · {coverage.visitRecordsIncluded} visits ·{" "}
          {coverage.cyclesIncluded}/{coverage.cyclesTotal} cycles
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
        <Metric label="unique states" value={memory.uniqueStateCount} />
        <Metric
          label="repeated states"
          value={memory.repeatedStateCount}
          tone="warn"
        />
        <Metric label="cycles" value={memory.cycles.length} tone="warn" />
        <Metric
          label="repeat transitions"
          value={memory.repeatedTransitionCount}
          tone="warn"
        />
        <Metric
          label="longest streak"
          value={memory.longestIdenticalActionStreak}
        />
        <Metric
          label="immediate inverses"
          value={memory.immediateInverseCount}
          tone="warn"
        />
      </div>

      <div>
        <div className="mb-1 flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          <Repeat2 className="size-3" />
          action face distribution
        </div>
        <div className="flex items-end gap-1">
          {FACES.map((face) => {
            const count = observations.faceActionDistribution[face];
            return (
              <div key={face} className="flex flex-1 flex-col items-center gap-0.5">
                <div className="flex h-10 w-full items-end border border-border bg-muted/30">
                  <div
                    className="w-full bg-primary/60"
                    style={{ height: `${(count / maxFace) * 100}%` }}
                  />
                </div>
                <span className="font-mono text-[9px] text-muted-foreground">
                  {face}
                  <span className="tabular ml-0.5 text-foreground">{count}</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <Collapsible defaultOpen={cycles.length > 0}>
        <CollapsibleTrigger className="group flex w-full items-center gap-1 border-y border-border py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          <TriangleAlert className="size-3" />
          detected cycles ({cycles.length})
          <ChevronDown className="ml-auto size-3 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          {cycles.length === 0 ? (
            <p className="py-2 font-mono text-[9px] text-muted-foreground">
              No state-based cycle detected.
            </p>
          ) : (
            <ul className="grid gap-1 py-1.5">
              {cycles.map((cycle, index) => (
                <li
                  key={`${cycle.startStep}-${cycle.endStep}-${index}`}
                  className="border border-border bg-background px-1.5 py-1"
                >
                  <div className="flex flex-wrap items-center gap-1 font-mono text-[9px]">
                    <Badge
                      variant="outline"
                      className="h-4 rounded-sm px-1 text-[8px] text-warning"
                    >
                      steps {cycle.startStep}–{cycle.endStep}
                    </Badge>
                    <span className="text-muted-foreground">
                      length {cycle.cycleLength} · occurrences{" "}
                      {cycle.occurrences}
                    </span>
                    <span
                      className="ml-auto truncate text-muted-foreground"
                      title={cycle.startingState}
                    >
                      {shortState(cycle.startingState)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-0.5">
                    {cycle.actions.map((move, moveIndex) => (
                      <MoveNotation
                        key={`${move}-${moveIndex}`}
                        move={move}
                        size="sm"
                        className="h-5 min-w-5 px-1 text-[10px]"
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleContent>
      </Collapsible>

      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-1 border-y border-border py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          <RotateCw className="size-3" />
          recent state → action → state ({transitions.length})
          <ChevronDown className="ml-auto size-3 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="divide-y divide-border">
            {transitions
              .slice()
              .reverse()
              .map((transition) => (
                <li
                  key={transition.step}
                  className="flex items-center gap-1.5 py-1 font-mono text-[9px]"
                >
                  <span className="tabular w-6 text-right text-muted-foreground">
                    {transition.step}
                  </span>
                  <MoveNotation
                    move={transition.move}
                    size="sm"
                    className="h-5 min-w-5 px-1 text-[10px]"
                  />
                  <span className="truncate text-muted-foreground">
                    {shortState(transition.stateBefore)}
                  </span>
                  <span className="text-primary-ink">→</span>
                  <span className="truncate text-muted-foreground">
                    {shortState(transition.stateAfter)}
                  </span>
                  <span className="tabular ml-auto shrink-0 text-muted-foreground">
                    p {formatPercent(transition.selectedProbability, 1)}
                  </span>
                </li>
              ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>

      <p className="font-mono text-[9px] leading-relaxed text-muted-foreground">
        Session {session.id.slice(0, 8)}. Memory is rebuilt from committed
        decisions, not from the model&apos;s hidden state, and the next request
        carries it explicitly.
      </p>
    </div>
  );
}
