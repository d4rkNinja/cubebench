import { Braces, GitBranch, ScanSearch, Sigma, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MoveNotation } from "@/components/cube/MoveNotation";
import { recordAtStep } from "@/lib/session-view";
import { formatMs, formatPercent } from "@/lib/format";
import { useSettingsStore } from "@/stores/settings-store";
import type { DecisionRecord } from "@/types/decision";
import type { SolverSession } from "@/types/session";
import { LLM_PROVIDER_PRESETS } from "@/types/subq";
import { CandidateExplorer } from "./CandidateExplorer";
import { ProbabilityBars } from "./ProbabilityBars";
import { RequestResponsePanel } from "./RequestResponsePanel";

export interface DecisionInspectorProps {
  session: SolverSession;
  records: DecisionRecord[];
  selectedStep: number | null;
}

function Metric({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="border border-border bg-background px-1.5 py-1">
      <div className="font-mono text-[8px] uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </div>
      <div className="tabular truncate font-mono text-xs text-foreground">
        {value}
      </div>
    </div>
  );
}

export function DecisionInspector({
  session,
  records,
  selectedStep,
}: DecisionInspectorProps) {
  const record = recordAtStep(records, selectedStep);
  const solverProvider = useSettingsStore((state) => state.solverProvider);
  const llmProvider = useSettingsStore((state) => state.llmProvider);
  const llmConfigs = useSettingsStore((state) => state.llmProviderConfigs);
  const activeModel =
    record?.model ??
    (solverProvider === "llm"
      ? llmConfigs[llmProvider].model.trim() ||
        LLM_PROVIDER_PRESETS[llmProvider].defaultModel
      : session.model);

  return (
    <section
      aria-label="Decision inspector"
      className="flex min-h-0 flex-col border border-border bg-card"
    >
      <header className="flex items-center gap-2 border-b border-border px-2.5 py-2">
        <ScanSearch className="size-3.5 text-primary-ink" />
        <h2 className="font-mono text-[10px] uppercase tracking-[0.16em] text-foreground">
          Decision inspector
        </h2>
        <Badge
          variant="outline"
          className="ml-auto h-5 rounded-sm px-1.5 font-mono text-[9px]"
        >
          {record ? `step ${record.step}` : "live"}
        </Badge>
        <Badge
          variant="outline"
          className="h-5 rounded-sm border-primary/40 px-1.5 font-mono text-[9px] text-primary-ink"
        >
          {activeModel}
        </Badge>
      </header>

      {!record ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-10 text-center">
          <div className="grid size-10 place-items-center border border-dashed border-border">
            <Sigma className="size-4 text-muted-foreground" />
          </div>
          <p className="font-mono text-[10px] text-foreground">
            Awaiting the first decision
          </p>
          <p className="max-w-56 font-mono text-[9px] leading-relaxed text-muted-foreground">
            Start the solver to inspect SubQ Snap&apos;s chosen action, its
            probabilities, all 18 candidate successors, the exact request, and
            the raw response.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[auto_1fr] items-center gap-2 border-b border-border px-2.5 py-2">
            <MoveNotation move={record.selectedMove} size="lg" active />
            <div className="min-w-0">
              <div className="truncate font-mono text-[11px] text-foreground">
                {record.selectedActionId}
              </div>
              <div className="grid grid-cols-3 gap-1 pt-1">
                <Metric
                  label="p(choice)"
                  value={formatPercent(record.selectedProbability, 2)}
                />
                <Metric
                  label="confidence"
                  value={formatPercent(record.confidence, 2)}
                />
                <Metric label="latency" value={formatMs(record.latencyMs)} />
              </div>
            </div>
          </div>

          <Tabs
            defaultValue="probabilities"
            className="flex min-h-0 flex-1 flex-col gap-0"
          >
            <TabsList className="grid h-auto w-full grid-cols-4 rounded-none border-b border-border bg-transparent p-0">
              <TabsTrigger
                value="probabilities"
                className="gap-1 rounded-none py-1.5 font-mono text-[9px] data-[state=active]:bg-primary/10"
              >
                <Sigma className="size-3" />
                <span className="hidden sm:inline">Probs</span>
              </TabsTrigger>
              <TabsTrigger
                value="candidates"
                className="gap-1 rounded-none py-1.5 font-mono text-[9px] data-[state=active]:bg-primary/10"
              >
                <GitBranch className="size-3" />
                <span className="hidden sm:inline">Candidates</span>
              </TabsTrigger>
              <TabsTrigger
                value="request"
                className="gap-1 rounded-none py-1.5 font-mono text-[9px] data-[state=active]:bg-primary/10"
              >
                <Braces className="size-3" />
                <span className="hidden sm:inline">Request</span>
              </TabsTrigger>
              <TabsTrigger
                value="response"
                className="gap-1 rounded-none py-1.5 font-mono text-[9px] data-[state=active]:bg-primary/10"
              >
                <Terminal className="size-3" />
                <span className="hidden sm:inline">Response</span>
              </TabsTrigger>
            </TabsList>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <TabsContent value="probabilities" className="m-0">
                <ProbabilityBars
                  probabilities={record.probabilities}
                  selectedActionId={record.selectedActionId}
                />
              </TabsContent>
              <TabsContent value="candidates" className="m-0">
                <CandidateExplorer
                  session={session}
                  records={records}
                  record={record}
                />
              </TabsContent>
              <TabsContent value="request" className="m-0">
                <RequestResponsePanel
                  sessionId={session.id}
                  step={record.step}
                  kind="request"
                />
              </TabsContent>
              <TabsContent value="response" className="m-0">
                <RequestResponsePanel
                  sessionId={session.id}
                  step={record.step}
                  kind="response"
                />
              </TabsContent>
            </div>
          </Tabs>
        </>
      )}
    </section>
  );
}
