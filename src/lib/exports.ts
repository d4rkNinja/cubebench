import { DecisionMemory } from "@/engine/decision/decision-memory";
import { APP_VERSION, PROMPT_VERSION } from "@/lib/version";
import type {
  DecisionRecord,
  DetectedCycle,
  StateVisit,
  TransitionMemory,
} from "@/types/decision";
import type { SolverSession } from "@/types/session";

export interface SessionExportInput {
  session: SolverSession;
  records: DecisionRecord[];
  visits?: StateVisit[];
  transitions?: TransitionMemory[];
  cycles?: DetectedCycle[];
}

function iso(timestamp: number | null): string | null {
  return timestamp === null ? null : new Date(timestamp).toISOString();
}

function durationMs(session: SolverSession): number | null {
  if (session.startedAt === null) return null;
  return (session.finishedAt ?? Date.now()) - session.startedAt;
}

/**
 * Sanitized machine-readable report. It never includes the API key, request
 * headers, raw provider payloads, or the original scramble sequence.
 */
export function buildSessionReport({
  session,
  records,
  visits,
  transitions,
  cycles,
}: SessionExportInput): Record<string, unknown> {
  const memory = new DecisionMemory(
    session.id,
    session.fixture.initialFacelets,
    records,
  );
  return {
    schema: "cubebench.session-report.v1",
    exportedAt: new Date().toISOString(),
    application: {
      name: "CubeBench",
      version: APP_VERSION,
      promptVersion: PROMPT_VERSION,
      decisionWorkflow: "memory-aware-ai-successor-decision",
    },
    model: session.model,
    pricing: session.pricing,
    run: {
      id: session.id,
      createdAt: iso(session.createdAt),
      startedAt: iso(session.startedAt),
      finishedAt: iso(session.finishedAt),
      status: session.status,
      terminationReason: session.terminationReason,
      fixture: {
        scrambleLength: session.fixture.scrambleLength,
        seed: session.fixture.seed,
      },
      settings: session.settings,
      finalFacelets: session.currentFacelets,
      solved: session.status === "SOLVED",
      metrics: {
        moves: records.length,
        requests: session.requestCount,
        httpAttempts: session.httpAttemptCount,
        inputTokens: session.totalInputTokens,
        outputTokens: session.totalOutputTokens,
        totalLatencyMs: session.totalLatencyMs,
        estimatedCostUsd: session.estimatedCostUsd,
        durationMs: durationMs(session),
      },
    },
    decisions: records.map((record) => ({
      step: record.step,
      stateBefore: record.stateBefore,
      selectedActionId: record.selectedActionId,
      selectedMove: record.selectedMove,
      stateAfter: record.stateAfter,
      selectedProbability: record.selectedProbability,
      confidence: record.confidence,
      latencyMs: record.latencyMs,
      inputTokens: record.inputTokens,
      outputTokens: record.outputTokens,
      timestamp: iso(record.timestamp),
      model: record.model,
      probabilities: record.probabilities,
    })),
    memory: {
      uniqueStates: memory.uniqueStateCount,
      repeatedStates: memory.repeatedStateCount,
      repeatedTransitions: memory.repeatedTransitionCount,
      longestIdenticalActionStreak: memory.longestIdenticalActionStreak,
      immediateInverseCount: memory.immediateInverseCount,
      visits: visits ?? memory.toVisitRecords(),
      transitions: transitions ?? memory.toTransitionRecords(),
      cycles: cycles ?? memory.toCycleRecords(),
    },
    sanitization: {
      apiKeyIncluded: false,
      requestHeadersIncluded: false,
      rawProviderPayloadsIncluded: false,
      originalScrambleIncluded: false,
      note: "The API key lives only in browser memory and is never exported.",
    },
  };
}

export function buildDecisionsJsonl(records: DecisionRecord[]): string {
  return records
    .map((record) =>
      JSON.stringify({
        step: record.step,
        stateBefore: record.stateBefore,
        selectedActionId: record.selectedActionId,
        selectedMove: record.selectedMove,
        stateAfter: record.stateAfter,
        selectedProbability: record.selectedProbability,
        confidence: record.confidence,
        latencyMs: record.latencyMs,
        inputTokens: record.inputTokens,
        outputTokens: record.outputTokens,
        timestamp: new Date(record.timestamp).toISOString(),
        model: record.model,
      }),
    )
    .join("\n");
}

function csvField(value: string | number | null): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildMetricsCsv(
  session: SolverSession,
  records: DecisionRecord[],
): string {
  const header = [
    "step",
    "action_id",
    "move",
    "selected_probability",
    "confidence",
    "latency_ms",
    "input_tokens",
    "output_tokens",
    "state_before",
    "state_after",
  ];
  const rows = records.map((record) =>
    [
      record.step,
      record.selectedActionId,
      record.selectedMove,
      record.selectedProbability,
      record.confidence,
      record.latencyMs,
      record.inputTokens,
      record.outputTokens,
      record.stateBefore,
      record.stateAfter,
    ]
      .map(csvField)
      .join(","),
  );
  return [
    `# session ${session.id} · scramble ${session.fixture.scrambleLength} · seed ${session.fixture.seed} · status ${session.status}`,
    header.join(","),
    ...rows,
  ].join("\n");
}

export function buildSummaryMarkdown(
  session: SolverSession,
  records: DecisionRecord[],
): string {
  const memory = new DecisionMemory(
    session.id,
    session.fixture.initialFacelets,
    records,
  );
  const latencies = records
    .map((record) => record.latencyMs)
    .sort((a, b) => a - b);
  const medianLatency =
    latencies.length === 0
      ? null
      : (latencies[Math.floor(latencies.length / 2)] ?? null);

  const lines = [
    `# CubeBench run ${session.id.slice(0, 8)}`,
    "",
    "Memory-Aware AI Successor Decision. Every solving move came from a SubQ Snap response; CubeBench contains no solver of its own.",
    "",
    "| field | value |",
    "| --- | --- |",
    `| status | ${session.status} |`,
    `| termination | ${session.terminationReason ?? "—"} |`,
    `| model | ${session.model} |`,
    `| scramble length | ${session.fixture.scrambleLength} |`,
    `| seed | ${session.fixture.seed} |`,
    `| moves | ${records.length} |`,
    `| requests | ${session.requestCount} |`,
    `| HTTP attempts | ${session.httpAttemptCount} |`,
    `| input tokens | ${session.totalInputTokens} |`,
    `| output tokens | ${session.totalOutputTokens} |`,
    `| median latency | ${medianLatency === null ? "—" : `${Math.round(medianLatency)} ms`} |`,
    `| est. cost | $${session.estimatedCostUsd.toFixed(4)} |`,
    `| unique states | ${memory.uniqueStateCount} |`,
    `| repeated states | ${memory.repeatedStateCount} |`,
    `| cycles | ${memory.cycles.length} |`,
    "",
    "## Decisions",
    "",
    "| step | move | action | p(choice) | confidence | latency | input tokens |",
    "| ---: | :---: | --- | ---: | ---: | ---: | ---: |",
    ...records.map(
      (record) =>
        `| ${record.step} | ${record.selectedMove.replace("'", "′")} | ${record.selectedActionId} | ${record.selectedProbability === null ? "—" : `${(record.selectedProbability * 100).toFixed(2)}%`} | ${record.confidence === null ? "—" : `${(record.confidence * 100).toFixed(2)}%`} | ${Math.round(record.latencyMs)} ms | ${record.inputTokens ?? "—"} |`,
    ),
    "",
    "> A solved cube demonstrates benchmark success. It does not by itself prove the model is a general solver. Exports omit the API key, request headers, raw provider payloads, and the original scramble.",
    "",
  ];
  return lines.join("\n");
}

export function downloadTextFile(
  filename: string,
  content: string,
  mime = "text/plain",
): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function exportSessionJson(input: SessionExportInput): void {
  downloadTextFile(
    `cubebench-${input.session.id.slice(0, 8)}.json`,
    JSON.stringify(buildSessionReport(input), null, 2),
    "application/json",
  );
}

export function exportDecisionsJsonl(
  session: SolverSession,
  records: DecisionRecord[],
): void {
  downloadTextFile(
    `cubebench-${session.id.slice(0, 8)}-decisions.jsonl`,
    buildDecisionsJsonl(records),
    "application/x-ndjson",
  );
}

export function exportMetricsCsv(
  session: SolverSession,
  records: DecisionRecord[],
): void {
  downloadTextFile(
    `cubebench-${session.id.slice(0, 8)}-metrics.csv`,
    buildMetricsCsv(session, records),
    "text/csv",
  );
}

export function exportSummaryMarkdown(
  session: SolverSession,
  records: DecisionRecord[],
): void {
  downloadTextFile(
    `cubebench-${session.id.slice(0, 8)}-summary.md`,
    buildSummaryMarkdown(session, records),
    "text/markdown",
  );
}
