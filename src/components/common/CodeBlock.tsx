import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export interface CodeBlockProps {
  value: string;
  label?: string;
  className?: string;
  prettyToggle?: boolean;
  maxHeightClassName?: string;
}

function prettyPrint(value: string): string | null {
  try {
    return JSON.stringify(JSON.parse(value) as unknown, null, 2);
  } catch {
    return null;
  }
}

export function CodeBlock({
  value,
  label,
  className,
  prettyToggle = false,
  maxHeightClassName = "max-h-[420px]",
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [pretty, setPretty] = useState(false);
  const formatted = pretty ? (prettyPrint(value) ?? value) : value;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={cn("border border-border bg-background", className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1.5">
        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
          {label ?? "JSON"}
        </span>
        <span className="font-mono text-[9px] text-muted-foreground">
          {value.length.toLocaleString()} chars
        </span>
        {prettyToggle && prettyPrint(value) !== null && (
          <label className="ml-auto flex items-center gap-1.5 font-mono text-[9px] text-muted-foreground">
            Pretty
            <Switch
              checked={pretty}
              onCheckedChange={setPretty}
              aria-label="Pretty-print JSON"
            />
          </label>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() => void copy()}
          aria-label="Copy JSON"
          title="Copy"
          className={prettyToggle ? "" : "ml-auto"}
        >
          {copied ? <Check className="text-primary-ink" /> : <Copy />}
        </Button>
      </div>
      <pre
        className={cn(
          "overflow-auto whitespace-pre-wrap break-all p-2.5 font-mono text-[10px] leading-relaxed text-foreground",
          maxHeightClassName,
        )}
      >
        {formatted}
      </pre>
    </div>
  );
}
