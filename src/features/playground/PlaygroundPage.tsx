import { lazy, Suspense } from "react";
import { ChartLine, Database, Repeat2, TriangleAlert, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CubeStage } from "@/components/cube/CubeStage";
import { DIFFICULTY_OPTIONS } from "@/engine/benchmark/fixtures";
import { useSessionStore } from "@/stores/session-store";
import { useSettingsStore } from "@/stores/settings-store";
import { llmModelOrDefault } from "@/types/subq";
import { ControlsBar } from "./ControlsBar";
import { DecisionInspector } from "./DecisionInspector";
import { MemoryPanel } from "./MemoryPanel";
import { MoveTimeline } from "./MoveTimeline";
import { StatsStrip } from "./StatsStrip";

const PerformancePanel = lazy(() =>
  import("./PerformancePanel").then((module) => ({
    default: module.PerformancePanel,
  })),
);

export function PlaygroundPage() {
  const ready = useSessionStore((state) => state.ready);
  const session = useSessionStore((state) => state.session);
  const records = useSessionStore((state) => state.records);
  const memory = useSessionStore((state) => state.memory);
  const selectedStep = useSessionStore((state) => state.selectedStep);
  const busy = useSessionStore((state) => state.busy);
  const externalRunning = useSessionStore((state) => state.externalRunning);
  const error = useSessionStore((state) => state.error);
  const clearError = useSessionStore((state) => state.clearError);
  const changeDifficulty = useSessionStore(
    (state) => state.changeDifficulty,
  );
  const selectStep = useSessionStore((state) => state.selectStep);
  const solverProvider = useSettingsStore((state) => state.solverProvider);
  const llmConfig = useSettingsStore((state) => state.llmConfig);

  if (!ready || !session) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
        <div className="size-10 animate-pulse border border-border bg-primary/10" />
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
          Preparing benchmark…
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-[1600px] grid-cols-1 gap-2 px-2 py-2 sm:px-3 sm:py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <h1 className="font-pixel text-lg leading-none text-foreground">
          PLAYGROUND
        </h1>
        <Badge
          variant="outline"
          className="h-5 rounded-sm px-1.5 font-mono text-[9px] uppercase"
        >
          {session.status}
        </Badge>
        <span className="truncate font-mono text-[9px] text-muted-foreground">
          run {session.id.slice(0, 8)} · seed {session.fixture.seed} ·{" "}
          {records[records.length - 1]?.model ??
            (solverProvider === "llm"
              ? llmModelOrDefault(llmConfig.model)
              : session.model)}
        </span>
        <label className="ml-auto flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
          Difficulty
          <Select
            value={String(session.fixture.scrambleLength)}
            onValueChange={(value) => void changeDifficulty(Number(value))}
            disabled={busy || session.status === "RUNNING"}
          >
            <SelectTrigger
              size="sm"
              className="h-7 w-16 font-mono text-[10px]"
              aria-label="Scramble length"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DIFFICULTY_OPTIONS.map((option) => (
                <SelectItem
                  key={option}
                  value={String(option)}
                  className="font-mono text-[10px]"
                >
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      {externalRunning && (
        <div className="flex items-center gap-1.5 border border-[#e8d06f]/40 bg-[#e8d06f]/5 px-2 py-1 font-mono text-[10px] text-warning">
          <TriangleAlert className="size-3" />
          This run is active in another tab. Exclusive session locking prevents
          duplicate inference here.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-1.5 border border-destructive/40 bg-destructive/5 px-2 py-1.5 font-mono text-[10px] text-destructive"
        >
          <TriangleAlert className="mt-0.5 size-3 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={clearError}
            aria-label="Dismiss error"
          >
            <X />
          </Button>
        </div>
      )}

      <ControlsBar />

      {session.status === "RUNNING" && memory && memory.cycles.length > 0 && (
        <div className="flex items-start gap-1.5 border border-[#e8d06f]/40 bg-[#e8d06f]/5 px-2 py-1.5 font-mono text-[10px] text-warning">
          <Repeat2 className="mt-0.5 size-3 shrink-0" />
          <span className="min-w-0 flex-1">
            No progress detected: {memory.cycles.length} state cycle
            {memory.cycles.length === 1 ? "" : "s"} in decision memory. The
            model is revisiting states. Stop the run if you want to keep the
            budget.
          </span>
        </div>
      )}

      <div className="grid min-h-0 gap-2 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-2">
          <CubeStage
            session={session}
            records={records}
            selectedStep={selectedStep}
            locked={busy || session.status === "RUNNING"}
            onReturnToLive={() => selectStep(null)}
          />
          <StatsStrip session={session} records={records} />
          <MoveTimeline />
        </div>

        <div className="min-h-0 lg:sticky lg:top-2 lg:max-h-[calc(100svh-1rem)]">
          <DecisionInspector
            session={session}
            records={records}
            selectedStep={selectedStep}
          />
        </div>
      </div>

      <Tabs defaultValue="memory" className="gap-1">
        <TabsList className="h-auto w-full justify-start gap-0 rounded-none border border-border bg-card p-0 sm:w-auto">
          <TabsTrigger
            value="memory"
            className="gap-1 rounded-none px-3 py-1.5 font-mono text-[9px] uppercase tracking-wider data-[state=active]:bg-primary/10"
          >
            <Database className="size-3" />
            Decision memory
          </TabsTrigger>
          <TabsTrigger
            value="performance"
            className="gap-1 rounded-none px-3 py-1.5 font-mono text-[9px] uppercase tracking-wider data-[state=active]:bg-primary/10"
          >
            <ChartLine className="size-3" />
            Performance
          </TabsTrigger>
        </TabsList>
        <TabsContent value="memory" className="m-0 border border-border bg-card">
          <MemoryPanel memory={memory} session={session} />
        </TabsContent>
        <TabsContent
          value="performance"
          className="m-0 border border-border bg-card"
        >
          <Suspense
            fallback={
              <p className="px-3 py-6 font-mono text-[10px] text-muted-foreground">
                Loading charts…
              </p>
            }
          >
            <PerformancePanel records={records} />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  );
}
