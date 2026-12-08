import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { MoveNotation } from "@/components/cube/MoveNotation";
import { CubeNet } from "@/components/cube/CubeNet";
import { cubeEngine } from "@/engine/cube/cube-engine";
import { buildCandidates } from "@/engine/decision/candidate-builder";
import { DecisionMemory } from "@/engine/decision/decision-memory";
import type { DecisionRecord } from "@/types/decision";
import type { SolverSession } from "@/types/session";
import { cn } from "@/lib/utils";

export interface CandidateExplorerProps {
  session: SolverSession;
  records: DecisionRecord[];
  record: DecisionRecord;
}

export function CandidateExplorer({
  session,
  records,
  record,
}: CandidateExplorerProps) {
  const [selectedAction, setSelectedAction] = useState(record.selectedActionId);

  useEffect(() => {
    setSelectedAction(record.selectedActionId);
  }, [record.step, record.selectedActionId]);

  const { candidates, memoryAtStep } = useMemo(() => {
    const priorRecords = records.filter((entry) => entry.step < record.step);
    const memory = new DecisionMemory(
      session.id,
      session.fixture.initialFacelets,
      priorRecords,
    );
    return {
      candidates: buildCandidates(
        cubeEngine.deserialize(record.stateBefore),
        memory,
      ),
      memoryAtStep: memory,
    };
  }, [
    records,
    record.step,
    record.stateBefore,
    session.id,
    session.fixture.initialFacelets,
  ]);

  const candidate =
    candidates.find((entry) => entry.actionId === selectedAction) ??
    candidates[0];

  if (!candidate) return null;

  const transitionSteps = memoryAtStep.getTransitionSteps(
    record.stateBefore,
    candidate.actionId,
  );

  return (
    <div className="flex min-h-0 flex-col">
      <div className="grid grid-cols-3 gap-1 p-2 sm:grid-cols-6">
        {candidates.map((entry) => {
          const active = entry.actionId === candidate.actionId;
          const chosen = entry.actionId === record.selectedActionId;
          return (
            <button
              key={entry.actionId}
              type="button"
              onClick={() => setSelectedAction(entry.actionId)}
              aria-pressed={active}
              title={entry.actionId}
              className={cn(
                "relative flex h-11 flex-col items-center justify-center gap-0.5 border px-1",
                active
                  ? "border-primary bg-primary/10"
                  : "border-border bg-background hover:border-foreground/40",
              )}
            >
              <MoveNotation
                move={entry.move}
                size="sm"
                active={active || chosen}
                className="h-5 min-w-5 border-0 bg-transparent px-0 text-[11px]"
              />
              <span className="flex h-2 items-center gap-0.5 font-mono text-[8px] leading-none">
                {entry.observations.previousVisits > 0 && (
                  <span className="text-warning">
                    ×{entry.observations.previousVisits}
                  </span>
                )}
                {entry.observations
                  .timesActionPreviouslyTakenFromThisState > 0 && (
                  <span className="text-warning">↻</span>
                )}
                {entry.observations.returnsToPreviousState && (
                  <span className="text-destructive">↺</span>
                )}
                {chosen && (
                  <span className="text-primary-ink" aria-label="selected by SubQ">
                    ◆
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-2 border-t border-border p-2 sm:grid-cols-[auto_1fr]">
        <div className="flex justify-center overflow-auto">
          <CubeNet
            facelets={candidate.resultingState.facelets}
            size="sm"
          />
        </div>
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-foreground">
              {candidate.actionId}
            </span>
            <Badge
              variant="outline"
              className="h-4 rounded-sm px-1 font-mono text-[8px]"
            >
              successor
            </Badge>
            {candidate.actionId === record.selectedActionId && (
              <Badge className="h-4 rounded-sm px-1 font-mono text-[8px]">
                SubQ choice
              </Badge>
            )}
          </div>
          <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 font-mono text-[9px]">
            <dt className="text-muted-foreground">previous visits</dt>
            <dd className="tabular text-right text-foreground">
              {candidate.observations.previousVisits}
            </dd>
            <dt className="text-muted-foreground">last visited at step</dt>
            <dd className="tabular text-right text-foreground">
              {candidate.observations.lastVisitedAtStep ?? "never"}
            </dd>
            <dt className="text-muted-foreground">
              this action from this state
            </dt>
            <dd className="tabular text-right text-foreground">
              {candidate.observations.timesActionPreviouslyTakenFromThisState}
            </dd>
            <dt className="text-muted-foreground">returns to previous state</dt>
            <dd className="text-right text-foreground">
              {candidate.observations.returnsToPreviousState ? "yes" : "no"}
            </dd>
            <dt className="text-muted-foreground">matches target state</dt>
            <dd className="text-right text-foreground">
              {candidate.observations.reachesTarget ? "yes" : "no"}
            </dd>
            <dt className="text-muted-foreground">recorded transition steps</dt>
            <dd className="truncate text-right text-foreground">
              {transitionSteps.length > 0 ? transitionSteps.join(", ") : "none"}
            </dd>
          </dl>
          <p className="mt-1.5 border-t border-border pt-1 font-mono text-[9px] text-muted-foreground">
            All 18 successors are generated from the same state. Observations
            are facts from decision memory, not scores.
          </p>
        </div>
      </div>
    </div>
  );
}
