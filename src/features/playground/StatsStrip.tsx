import { useNow } from "@/hooks/use-now";
import {
  formatDuration,
  formatMs,
  formatTokens,
  formatUsd,
  median,
  percentile,
} from "@/lib/format";
import type { DecisionRecord } from "@/types/decision";
import { isUnlimitedBudget, type SolverSession } from "@/types/session";

function budgetLabel(value: number, format: (value: number) => string): string {
  return isUnlimitedBudget(value) ? "∞" : format(value);
}

interface StatsStripProps {
  session: SolverSession;
  records: DecisionRecord[];
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </div>
      <div className="tabular truncate font-mono text-lg leading-tight text-foreground">
        {value}
      </div>
      <div className="truncate font-mono text-[9px] text-muted-foreground">
        {detail}
      </div>
    </div>
  );
}

export function StatsStrip({ session, records }: StatsStripProps) {
  const elapsedActive =
    session.startedAt !== null && session.finishedAt === null;
  const now = useNow(1000, elapsedActive);
  const elapsedMs =
    session.startedAt === null
      ? 0
      : Math.max(
          0,
          (session.finishedAt ?? now) - session.startedAt,
        );

  const latencies = records.map((record) => record.latencyMs);
  const medianLatency = median(latencies);
  const p95Latency = percentile(latencies, 95);
  const budgets = session.settings.budgets;

  return (
    <section
      aria-label="Run metrics"
      className="grid grid-cols-2 divide-x divide-y divide-border border border-border bg-card sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0"
    >
      <Stat
        label="Moves"
        value={String(records.length)}
        detail={`budget ${budgetLabel(budgets.maxMoves, String)}`}
      />
      <Stat
        label="Requests"
        value={String(session.requestCount)}
        detail={`${session.httpAttemptCount} HTTP attempts`}
      />
      <Stat
        label="Latency"
        value={formatMs(medianLatency)}
        detail={`p95 ${formatMs(p95Latency)} · median`}
      />
      <Stat
        label="Elapsed"
        value={formatDuration(elapsedMs)}
        detail={`time budget ${budgetLabel(budgets.maxTimeMs, formatDuration)}`}
      />
      <Stat
        label="Tokens"
        value={formatTokens(session.totalInputTokens)}
        detail={`out ${formatTokens(session.totalOutputTokens)}`}
      />
      <Stat
        label="Est. cost"
        value={formatUsd(session.estimatedCostUsd)}
        detail={`budget ${budgetLabel(budgets.maxCostUsd, formatUsd)}`}
      />
    </section>
  );
}
