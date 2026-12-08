import * as React from "react";
import { Legend, ResponsiveContainer, Tooltip } from "recharts";
import { cn } from "@/lib/utils";

export interface ChartConfigEntry {
  label?: React.ReactNode;
  color?: string;
}

export type ChartConfig = Record<string, ChartConfigEntry>;

const ChartContext = React.createContext<ChartConfig | null>(null);

export function useChartConfig(): ChartConfig {
  const context = React.useContext(ChartContext);
  if (!context) {
    throw new Error("useChartConfig must be used inside a ChartContainer");
  }
  return context;
}

function chartCss(id: string, config: ChartConfig): string {
  const entries = Object.entries(config)
    .filter(([, value]) => value.color)
    .map(([key, value]) => `  --color-${key}: ${value.color};`)
    .join("\n");
  return `[data-chart="${id}"] {\n${entries}\n}`;
}

export interface ChartContainerProps extends React.ComponentProps<"div"> {
  config: ChartConfig;
  children: React.ReactElement;
}

export function ChartContainer({
  config,
  className,
  children,
  ...props
}: ChartContainerProps) {
  const id = React.useId().replace(/:/g, "");
  return (
    <ChartContext.Provider value={config}>
      <div
        data-chart={id}
        className={cn(
          "flex w-full justify-center text-[10px] [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-layer]:outline-none [&_.recharts-surface]:outline-none",
          className,
        )}
        {...props}
      >
        <style>{chartCss(id, config)}</style>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

export function ChartTooltip(
  props: React.ComponentProps<typeof Tooltip>,
): React.ReactElement {
  return <Tooltip {...props} />;
}

interface TooltipPayloadItem {
  name?: string;
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

export interface ChartTooltipContentProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: unknown;
  className?: string;
  hideLabel?: boolean;
  hideIndicator?: boolean;
  labelFormatter?: (
    label: unknown,
    payload: TooltipPayloadItem[],
  ) => React.ReactNode;
  formatter?: (
    value: number | string | undefined,
    name: string,
    item: TooltipPayloadItem,
    index: number,
  ) => React.ReactNode;
  valueSuffix?: string;
}

export function ChartTooltipContent({
  active,
  payload,
  label,
  className,
  hideLabel,
  hideIndicator,
  labelFormatter,
  formatter,
  valueSuffix,
}: ChartTooltipContentProps) {
  const config = useChartConfig();
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div
      className={cn(
        "grid min-w-32 gap-1.5 border border-border bg-popover px-2.5 py-2 font-mono text-[10px] text-popover-foreground shadow-md",
        className,
      )}
    >
      {!hideLabel && (
        <div className="font-medium text-foreground">
          {labelFormatter ? labelFormatter(label, payload) : String(label ?? "")}
        </div>
      )}
      <div className="grid gap-1">
        {payload.map((item, index) => {
          const key = String(item.dataKey ?? item.name ?? "");
          const entry = config[key];
          return (
            <div key={`${key}-${index}`} className="flex items-center gap-1.5">
              {!hideIndicator && (
                <span
                  className="size-2 shrink-0"
                  style={{ backgroundColor: item.color }}
                />
              )}
              <span className="text-muted-foreground">
                {entry?.label ?? item.name ?? key}
              </span>
              <span className="ml-auto tabular-nums text-foreground">
                {formatter
                  ? formatter(item.value, key, item, index)
                  : `${item.value ?? "—"}${valueSuffix ?? ""}`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ChartLegend(
  props: React.ComponentProps<typeof Legend>,
): React.ReactElement {
  return <Legend {...props} />;
}

export interface ChartLegendContentProps {
  payload?: { value?: string; dataKey?: string; color?: string }[];
  className?: string;
}

export function ChartLegendContent({
  payload,
  className,
}: ChartLegendContentProps) {
  const config = useChartConfig();
  if (!payload || payload.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      {payload.map((item, index) => {
        const key = String(item.dataKey ?? item.value ?? "");
        return (
          <div
            key={`${key}-${index}`}
            className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground"
          >
            <span className="size-2" style={{ backgroundColor: item.color }} />
            {config[key]?.label ?? item.value ?? key}
          </div>
        );
      })}
    </div>
  );
}
