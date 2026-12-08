import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { cubeEngine } from "@/engine/cube/cube-engine";
import { formatMs, formatPercent, formatTokens } from "@/lib/format";
import type { DecisionRecord } from "@/types/decision";

export interface PerformancePanelProps {
  records: DecisionRecord[];
}

const probabilityConfig = {
  probability: { label: "p(choice)", color: "var(--chart-1)" },
  confidence: { label: "confidence", color: "var(--chart-2)" },
} satisfies ChartConfig;

const latencyConfig = {
  latency: { label: "latency", color: "var(--chart-3)" },
} satisfies ChartConfig;

const stateConfig = {
  unique: { label: "unique states", color: "var(--chart-1)" },
  repeated: { label: "repeated states", color: "var(--chart-4)" },
} satisfies ChartConfig;

const tokenConfig = {
  tokens: { label: "cumulative input tokens", color: "var(--chart-2)" },
} satisfies ChartConfig;

const placementConfig = {
  positioned: { label: "pieces positioned", color: "var(--chart-1)" },
  oriented: { label: "pieces oriented", color: "var(--chart-5)" },
} satisfies ChartConfig;

function axisProps() {
  return {
    tick: { fontSize: 9, fontFamily: "var(--font-mono)" },
    axisLine: false,
    tickLine: false,
  } as const;
}

export function PerformancePanel({ records }: PerformancePanelProps) {
  const data = useMemo(() => {
    let unique = 1;
    let repeated = 0;
    let cumulativeTokens = 0;
    const seen = new Set<string>();
    return records.map((record) => {
      seen.add(record.stateAfter);
      unique = seen.size;
      repeated += 1;
      cumulativeTokens += record.inputTokens ?? 0;
      const cubies = cubeEngine.getCubies(
        cubeEngine.deserialize(record.stateAfter),
      );
      const pieces = [...cubies.corners, ...cubies.edges];
      return {
        step: record.step,
        probability: record.selectedProbability,
        confidence: record.confidence,
        latency: record.latencyMs,
        unique,
        repeated,
        tokens: cumulativeTokens,
        positioned: pieces.filter((piece) => piece.position === piece.targetPosition)
          .length,
        oriented: pieces.filter((piece) => piece.orientation === 0).length,
      };
    });
  }, [records]);

  if (records.length === 0) {
    return (
      <p className="px-3 py-6 font-mono text-[10px] text-muted-foreground">
        No decisions yet. Charts populate as SubQ Snap commits moves.
      </p>
    );
  }

  return (
    <div className="grid gap-2 p-2 lg:grid-cols-2">
      <figure className="border border-border bg-background p-2">
        <figcaption className="mb-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          Chosen probability vs confidence
        </figcaption>
        <ChartContainer config={probabilityConfig} className="h-36 w-full">
          <LineChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="2 2" />
            <XAxis dataKey="step" {...axisProps()} />
            <YAxis
              domain={[0, 1]}
              tickFormatter={(value: number) => formatPercent(value, 0)}
              {...axisProps()}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(label) => `step ${String(label)}`}
                  formatter={(value) => formatPercent(Number(value), 2)}
                />
              }
            />
            <Line
              dataKey="probability"
              type="monotone"
              stroke="var(--color-probability)"
              strokeWidth={1.5}
              dot={{ r: 1.5 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="confidence"
              type="monotone"
              stroke="var(--color-confidence)"
              strokeWidth={1.5}
              strokeDasharray="3 2"
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ChartContainer>
      </figure>

      <figure className="border border-border bg-background p-2">
        <figcaption className="mb-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          Provider latency per decision
        </figcaption>
        <ChartContainer config={latencyConfig} className="h-36 w-full">
          <BarChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="2 2" />
            <XAxis dataKey="step" {...axisProps()} />
            <YAxis
              tickFormatter={(value: number) => `${Math.round(value / 1000)}s`}
              {...axisProps()}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(label) => `step ${String(label)}`}
                  formatter={(value) => formatMs(Number(value))}
                />
              }
            />
            <Bar
              dataKey="latency"
              fill="var(--color-latency)"
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </figure>

      <figure className="border border-border bg-background p-2">
        <figcaption className="mb-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          State space growth
        </figcaption>
        <ChartContainer config={stateConfig} className="h-36 w-full">
          <AreaChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="2 2" />
            <XAxis dataKey="step" {...axisProps()} />
            <YAxis {...axisProps()} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(label) => `step ${String(label)}`}
                />
              }
            />
            <Area
              dataKey="unique"
              type="step"
              fill="var(--color-unique)"
              fillOpacity={0.15}
              stroke="var(--color-unique)"
              strokeWidth={1.5}
              isAnimationActive={false}
            />
            <Area
              dataKey="repeated"
              type="step"
              fill="var(--color-repeated)"
              fillOpacity={0.1}
              stroke="var(--color-repeated)"
              strokeWidth={1.5}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
      </figure>

      <figure className="border border-border bg-background p-2">
        <figcaption className="mb-1 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          Cumulative input tokens
        </figcaption>
        <ChartContainer config={tokenConfig} className="h-36 w-full">
          <AreaChart data={data} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="2 2" />
            <XAxis dataKey="step" {...axisProps()} />
            <YAxis
              tickFormatter={(value: number) => formatTokens(value)}
              {...axisProps()}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(label) => `step ${String(label)}`}
                  formatter={(value) => formatTokens(Number(value))}
                />
              }
            />
            <Area
              dataKey="tokens"
              type="monotone"
              fill="var(--color-tokens)"
              fillOpacity={0.15}
              stroke="var(--color-tokens)"
              strokeWidth={1.5}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
      </figure>

      <figure className="border border-border bg-background p-2 lg:col-span-2">
        <figcaption className="mb-1 flex flex-wrap items-center gap-2 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          Physical piece placement
          <span className="normal-case tracking-normal text-muted-foreground/70">
            descriptive only · never used to choose actions
          </span>
        </figcaption>
        <ChartContainer config={placementConfig} className="h-36 w-full">
          <LineChart data={data} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="2 2" />
            <XAxis dataKey="step" {...axisProps()} />
            <YAxis domain={[0, 20]} {...axisProps()} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(label) => `step ${String(label)}`}
                  valueSuffix=" / 20"
                />
              }
            />
            <Line
              dataKey="positioned"
              type="monotone"
              stroke="var(--color-positioned)"
              strokeWidth={1.5}
              dot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="oriented"
              type="monotone"
              stroke="var(--color-oriented)"
              strokeWidth={1.5}
              strokeDasharray="3 2"
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ChartContainer>
      </figure>
    </div>
  );
}
