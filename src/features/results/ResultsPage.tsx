import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  ListTree,
  RefreshCw,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MoveNotation } from "@/components/cube/MoveNotation";
import {
  formatDateTime,
  formatMs,
  formatPercent,
  formatTokens,
  formatUsd,
  median,
} from "@/lib/format";
import {
  exportDecisionsJsonl,
  exportMetricsCsv,
  exportSessionJson,
  exportSummaryMarkdown,
} from "@/lib/exports";
import { loadSessionHistory } from "@/stores/session-store";
import { getRepository } from "@/storage";
import type { DecisionRecord } from "@/types/decision";
import type { SolverSession } from "@/types/session";
import { cn } from "@/lib/utils";

interface RunEntry {
  session: SolverSession;
  records: DecisionRecord[];
}

type History = Awaited<ReturnType<typeof loadSessionHistory>>;

function statusTone(status: string): string {
  if (status === "SOLVED") return "border-primary/50 text-primary-ink";
  if (status === "RUNNING") return "border-primary/30 text-primary-ink";
  if (status === "PAUSED" || status === "INTERRUPTED")
    return "border-[#e8d06f]/50 text-warning";
  if (status === "ERROR" || status === "UNSOLVED")
    return "border-destructive/50 text-destructive";
  return "text-muted-foreground";
}

function solved(entry: RunEntry): boolean {
  return entry.session.status === "SOLVED";
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function metricCard(label: string, value: string, detail: string) {
  return { label, value, detail };
}

export function ResultsPage() {
  const [runs, setRuns] = useState<RunEntry[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void (async () => {
      try {
        const repository = getRepository();
        const sessions = await repository.listSessions();
        const entries = await Promise.all(
          sessions.map(async (session) => ({
            session,
            records: await repository.getDecisions(session.id),
          })),
        );
        entries.sort((a, b) => b.session.createdAt - a.session.createdAt);
        if (cancelled) return;
        setRuns(entries);
        setSelectedId((current) => current ?? entries[0]?.session.id ?? null);
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Unable to load runs.",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  useEffect(() => {
    if (!selectedId) {
      setHistory(null);
      return;
    }
    let cancelled = false;
    setHistory(null);
    void loadSessionHistory(selectedId).then((value) => {
      if (!cancelled) setHistory(value);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const selected =
    runs?.find((entry) => entry.session.id === selectedId) ?? null;

  const summary = useMemo(() => {
    const entries = runs ?? [];
    const solvedEntries = entries.filter(solved);
    const latencies = entries.flatMap((entry) =>
      entry.records.map((record) => record.latencyMs),
    );
    return [
      metricCard("Runs", String(entries.length), "all persisted sessions"),
      metricCard(
        "Solved",
        String(solvedEntries.length),
        `of ${plural(entries.length, "run")}`,
      ),
      metricCard(
        "Solve rate",
        entries.length === 0
          ? "—"
          : formatPercent(solvedEntries.length / entries.length, 1),
        "solved ÷ runs",
      ),
      metricCard(
        "Median moves",
        String(median(solvedEntries.map((entry) => entry.records.length)) ?? "—"),
        "solved runs only",
      ),
      metricCard(
        "Median latency",
        formatMs(median(latencies)),
        "per decision",
      ),
    ];
  }, [runs]);

  const comparison = useMemo(() => {
    const groups = new Map<number, RunEntry[]>();
    for (const entry of runs ?? []) {
      const length = entry.session.fixture.scrambleLength;
      const list = groups.get(length) ?? [];
      list.push(entry);
      groups.set(length, list);
    }
    return [...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([length, entries]) => {
        const solvedEntries = entries.filter(solved);
        return {
          length,
          runs: entries.length,
          solved: solvedEntries.length,
          rate: solvedEntries.length / entries.length,
          medianMoves: median(
            solvedEntries.map((entry) => entry.records.length),
          ),
          medianLatency: median(
            entries.flatMap((entry) =>
              entry.records.map((record) => record.latencyMs),
            ),
          ),
          medianCost: median(
            entries.map((entry) => entry.session.estimatedCostUsd),
          ),
        };
      });
  }, [runs]);

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  return (
    <div className="mx-auto grid w-full max-w-[1600px] grid-cols-1 gap-3 px-2 py-2 sm:px-3 sm:py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-pixel text-lg leading-none text-foreground">
          RESULTS
        </h1>
        <Badge
          variant="outline"
          className="h-5 rounded-sm px-1.5 font-mono text-[9px]"
        >
          {plural(runs?.length ?? 0, "run")}
        </Badge>
        <span className="font-mono text-[9px] text-muted-foreground">
          persisted locally in IndexedDB
        </span>
        <Button
          size="xs"
          variant="outline"
          className="ml-auto"
          onClick={reload}
        >
          <RefreshCw />
          Refresh
        </Button>
      </div>

      {error && (
        <p className="border border-destructive/40 bg-destructive/5 px-2 py-1 font-mono text-[10px] text-destructive">
          {error}
        </p>
      )}

      {runs === null ? (
        <p className="border border-border bg-card px-3 py-6 font-mono text-[10px] text-muted-foreground">
          Loading run history…
        </p>
      ) : runs.length === 0 ? (
        <div className="flex flex-col items-center gap-2 border border-dashed border-border bg-card px-4 py-12 text-center">
          <Trophy className="size-5 text-muted-foreground" />
          <p className="font-mono text-[10px] text-foreground">No runs yet</p>
          <p className="max-w-64 font-mono text-[9px] leading-relaxed text-muted-foreground">
            Start a solver run in the playground. Results, exports, and
            comparison by scramble length appear here.
          </p>
          <Button size="sm" asChild>
            <a href="#/playground">Open playground</a>
          </Button>
        </div>
      ) : (
        <>
          <section
            aria-label="Result summary"
            className="grid grid-cols-2 divide-x divide-y divide-border border border-border bg-card sm:grid-cols-3 lg:grid-cols-5 lg:divide-y-0"
          >
            {summary.map((card) => (
              <div key={card.label} className="px-3 py-2.5">
                <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                  {card.label}
                </div>
                <div className="tabular font-mono text-lg text-foreground">
                  {card.value}
                </div>
                <div className="font-mono text-[9px] text-muted-foreground">
                  {card.detail}
                </div>
              </div>
            ))}
          </section>

          <section className="border border-border bg-card">
            <h2 className="border-b border-border px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Comparison by scramble length
            </h2>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="font-mono text-[9px]">
                      Scramble
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">Runs</TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Solved
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">Rate</TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Median moves
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Median latency
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Median cost
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {comparison.map((row) => (
                    <TableRow key={row.length}>
                      <TableCell className="font-mono text-[10px]">
                        {row.length}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {row.runs}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {row.solved}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {formatPercent(row.rate, 1)}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {row.medianMoves ?? "—"}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {formatMs(row.medianLatency)}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {formatUsd(row.medianCost)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="border-t border-border px-2.5 py-1 font-mono text-[9px] text-muted-foreground">
              Counts are exact for persisted runs. Medians use only the runs
              noted; a solved run means the cube reached the target state, not
              that the model is a general solver.
            </p>
          </section>

          <section className="border border-border bg-card">
            <h2 className="border-b border-border px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Run history
            </h2>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="font-mono text-[9px]">Run</TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Created
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Scramble
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Status
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">Moves</TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Requests
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">
                      Tokens
                    </TableHead>
                    <TableHead className="font-mono text-[9px]">Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((entry) => (
                    <TableRow
                      key={entry.session.id}
                      onClick={() => setSelectedId(entry.session.id)}
                      className={cn(
                        "cursor-pointer",
                        entry.session.id === selectedId && "bg-primary/5",
                      )}
                    >
                      <TableCell className="font-mono text-[10px]">
                        {entry.session.id.slice(0, 8)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">
                        {formatDateTime(entry.session.createdAt)}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {entry.session.fixture.scrambleLength}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-4 rounded-sm px-1 font-mono text-[8px]",
                            statusTone(entry.session.status),
                          )}
                        >
                          {entry.session.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {entry.records.length}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {entry.session.requestCount}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {formatTokens(entry.session.totalInputTokens)}
                      </TableCell>
                      <TableCell className="tabular font-mono text-[10px]">
                        {formatUsd(entry.session.estimatedCostUsd)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>

          {selected && (
            <section className="border border-border bg-card">
              <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2.5 py-1.5">
                <h2 className="font-mono text-[10px] uppercase tracking-[0.14em] text-foreground">
                  Run {selected.session.id.slice(0, 8)}
                </h2>
                <Badge
                  variant="outline"
                  className={cn(
                    "h-4 rounded-sm px-1 font-mono text-[8px]",
                    statusTone(selected.session.status),
                  )}
                >
                  {selected.session.status}
                </Badge>
                <span className="font-mono text-[9px] text-muted-foreground">
                  {selected.session.model} · seed{" "}
                  {selected.session.fixture.seed}
                </span>
                <div className="ml-auto flex flex-wrap gap-1">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      exportSessionJson({
                        session: selected.session,
                        records: selected.records,
                        visits: history?.visits,
                        transitions: history?.transitions,
                        cycles: history?.cycles,
                      })
                    }
                  >
                    <FileJson />
                    JSON
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      exportDecisionsJsonl(
                        selected.session,
                        selected.records,
                      )
                    }
                  >
                    <ListTree />
                    JSONL
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      exportMetricsCsv(selected.session, selected.records)
                    }
                  >
                    <FileSpreadsheet />
                    CSV
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      exportSummaryMarkdown(
                        selected.session,
                        selected.records,
                      )
                    }
                  >
                    <FileText />
                    MD
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 p-2 lg:grid-cols-[1fr_280px]">
                <div className="min-w-0 overflow-x-auto border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="font-mono text-[9px]">
                          Step
                        </TableHead>
                        <TableHead className="font-mono text-[9px]">
                          Move
                        </TableHead>
                        <TableHead className="font-mono text-[9px]">
                          Action
                        </TableHead>
                        <TableHead className="font-mono text-[9px]">
                          p(choice)
                        </TableHead>
                        <TableHead className="font-mono text-[9px]">
                          Confidence
                        </TableHead>
                        <TableHead className="font-mono text-[9px]">
                          Latency
                        </TableHead>
                        <TableHead className="font-mono text-[9px]">
                          Tokens
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selected.records.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={7}
                            className="font-mono text-[10px] text-muted-foreground"
                          >
                            No committed decisions.
                          </TableCell>
                        </TableRow>
                      ) : (
                        selected.records.map((record) => (
                          <TableRow key={record.step}>
                            <TableCell className="tabular font-mono text-[10px]">
                              {record.step}
                            </TableCell>
                            <TableCell>
                              <MoveNotation
                                move={record.selectedMove}
                                size="sm"
                                className="h-5 min-w-5 px-1 text-[10px]"
                              />
                            </TableCell>
                            <TableCell className="font-mono text-[9px] text-muted-foreground">
                              {record.selectedActionId}
                            </TableCell>
                            <TableCell className="tabular font-mono text-[10px]">
                              {formatPercent(record.selectedProbability, 2)}
                            </TableCell>
                            <TableCell className="tabular font-mono text-[10px]">
                              {formatPercent(record.confidence, 2)}
                            </TableCell>
                            <TableCell className="tabular font-mono text-[10px]">
                              {formatMs(record.latencyMs)}
                            </TableCell>
                            <TableCell className="tabular font-mono text-[10px]">
                              {formatTokens(record.inputTokens)}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>

                <div className="grid content-start gap-1.5">
                  <div className="border border-border bg-background px-2 py-1.5 font-mono text-[9px] leading-relaxed text-muted-foreground">
                    <div className="mb-1 flex items-center gap-1 text-foreground">
                      <Download className="size-3" />
                      Export contents
                    </div>
                    JSON report, JSONL decisions, CSV metrics, and a Markdown
                    summary. None include the API key, request headers, raw
                    provider payloads, or the original scramble sequence.
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="border border-border bg-background px-2 py-1.5">
                      <div className="font-mono text-[8px] uppercase tracking-wider text-muted-foreground">
                        Visits
                      </div>
                      <div className="tabular font-mono text-sm">
                        {history?.visits.length ?? "…"}
                      </div>
                    </div>
                    <div className="border border-border bg-background px-2 py-1.5">
                      <div className="font-mono text-[8px] uppercase tracking-wider text-muted-foreground">
                        Transitions
                      </div>
                      <div className="tabular font-mono text-sm">
                        {history?.transitions.length ?? "…"}
                      </div>
                    </div>
                    <div className="border border-border bg-background px-2 py-1.5">
                      <div className="font-mono text-[8px] uppercase tracking-wider text-muted-foreground">
                        Cycles
                      </div>
                      <div className="tabular font-mono text-sm">
                        {history?.cycles.length ?? "…"}
                      </div>
                    </div>
                    <div className="border border-border bg-background px-2 py-1.5">
                      <div className="font-mono text-[8px] uppercase tracking-wider text-muted-foreground">
                        Median latency
                      </div>
                      <div className="tabular font-mono text-sm">
                        {formatMs(
                          median(
                            selected.records.map(
                              (record) => record.latencyMs,
                            ),
                          ),
                        )}
                      </div>
                    </div>
                  </div>
                  {history && history.cycles.length > 0 && (
                    <div className="border border-border bg-background px-2 py-1.5">
                      <div className="mb-1 font-mono text-[8px] uppercase tracking-wider text-muted-foreground">
                        Detected cycles
                      </div>
                      <ul className="grid gap-1 font-mono text-[9px]">
                        {history.cycles.slice(0, 5).map((cycle, index) => (
                          <li
                            key={`${cycle.startStep}-${cycle.endStep}-${index}`}
                            className="flex items-center gap-1"
                          >
                            <span className="text-warning">
                              {cycle.startStep}–{cycle.endStep}
                            </span>
                            <span className="text-muted-foreground">
                              len {cycle.cycleLength} · ×{cycle.occurrences}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
