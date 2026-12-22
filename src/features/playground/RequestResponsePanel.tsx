import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { CodeBlock } from "@/components/common/CodeBlock";
import { formatPercent, formatTokens } from "@/lib/format";
import { getRepository } from "@/storage";
import { useSettingsStore } from "@/stores/settings-store";
import type { StoredRequest } from "@/storage/repositories/types";
import { SUBQ_CONTEXT_FRACTION_WARN, SUBQ_CONTEXT_TOKENS } from "@/types/subq";

export interface RequestResponsePanelProps {
  sessionId: string;
  step: number;
  kind: "request" | "response";
}

interface ParsedResponse {
  model?: string;
  choice?: string;
  confidence?: number;
  inputTokens?: number;
  outputTokens?: number;
}

function readMaxTokenWindow(requestJson: string): number | null {
  try {
    const parsed = JSON.parse(requestJson) as { maxTokenWindow?: unknown };
    return typeof parsed.maxTokenWindow === "number" &&
      Number.isFinite(parsed.maxTokenWindow) &&
      parsed.maxTokenWindow > 0
      ? parsed.maxTokenWindow
      : null;
  } catch {
    return null;
  }
}

function parseResponse(raw: string): ParsedResponse {
  try {
    const parsed = JSON.parse(raw) as {
      model?: string;
      usage?: { input_tokens?: number; output_tokens?: number };
      answers?: Record<
        string,
        { choice?: string; confidence?: number } | undefined
      >;
    };
    const answer = parsed.answers?.next_move;
    return {
      model: parsed.model,
      choice: answer?.choice,
      confidence: answer?.confidence,
      inputTokens: parsed.usage?.input_tokens,
      outputTokens: parsed.usage?.output_tokens,
    };
  } catch {
    return {};
  }
}

export function RequestResponsePanel({
  sessionId,
  step,
  kind,
}: RequestResponsePanelProps) {
  const [stored, setStored] = useState<StoredRequest | null | undefined>(
    undefined,
  );
  const [error, setError] = useState<string | null>(null);
  const solverProvider = useSettingsStore((state) => state.solverProvider);
  const llmMaxTokenWindow = useSettingsStore(
    (state) => state.llmConfig.maxTokenWindow,
  );
  const contextTokens =
    (stored ? readMaxTokenWindow(stored.requestJson) : null) ??
    (solverProvider === "llm" ? llmMaxTokenWindow : SUBQ_CONTEXT_TOKENS);

  useEffect(() => {
    let cancelled = false;
    setStored(undefined);
    setError(null);
    getRepository()
      .getRequest(sessionId, step)
      .then((value) => {
        if (!cancelled) setStored(value ?? null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load the stored request.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, step]);

  if (error) {
    return (
      <p className="px-3 py-4 font-mono text-[10px] text-destructive">
        {error}
      </p>
    );
  }

  if (stored === undefined) {
    return (
      <p className="px-3 py-4 font-mono text-[10px] text-muted-foreground">
        Loading stored payload…
      </p>
    );
  }

  if (stored === null) {
    return (
      <p className="px-3 py-4 font-mono text-[10px] text-muted-foreground">
        No stored request for step {step}. Requests are persisted only when a
        decision is committed.
      </p>
    );
  }

  if (kind === "request") {
    const estimate = Math.ceil(stored.requestJson.length / 4);
    const fraction = estimate / contextTokens;
    return (
      <div className="grid gap-2 p-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[9px] text-muted-foreground">
          <span className="uppercase tracking-[0.12em]">context estimate</span>
          <span className="tabular text-foreground">
            ~{formatTokens(estimate)} / {formatTokens(contextTokens)}
          </span>
          <span className="tabular">{formatPercent(fraction, 1)}</span>
          <Badge
            variant="outline"
            className="h-4 rounded-sm px-1 font-mono text-[8px]"
          >
            request {stored.requestId}
          </Badge>
        </div>
        <Progress
          value={Math.min(100, fraction * 100)}
          className={
            fraction >= SUBQ_CONTEXT_FRACTION_WARN ? "[&>div]:bg-destructive" : ""
          }
        />
        {fraction >= SUBQ_CONTEXT_FRACTION_WARN && (
          <p className="font-mono text-[9px] text-destructive">
            Estimate is above {formatPercent(SUBQ_CONTEXT_FRACTION_WARN, 0)} of
            the documented context window. The estimate is characters ÷ 4, not
            tokenizer output.
          </p>
        )}
        <CodeBlock
          value={stored.requestJson}
          label="Exact transmitted request"
          prettyToggle
          maxHeightClassName="max-h-[480px]"
        />
        <p className="font-mono text-[9px] text-muted-foreground">
          Stored at commit time. The API key is sent only in the authorization
          header and is never part of this body.
        </p>
      </div>
    );
  }

  const summary = parseResponse(stored.responseJson);
  return (
    <div className="grid gap-2 p-2">
      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9px]">
        <Badge
          variant="outline"
          className="h-4 rounded-sm px-1 text-[8px]"
        >
          {summary.model ?? "unknown model"}
        </Badge>
        {summary.choice && (
          <Badge className="h-4 rounded-sm px-1 text-[8px]">
            choice {summary.choice}
          </Badge>
        )}
        <span className="text-muted-foreground">
          confidence {formatPercent(summary.confidence ?? null, 2)}
        </span>
        <span className="ml-auto text-muted-foreground">
          in {formatTokens(summary.inputTokens ?? null)} · out{" "}
          {formatTokens(summary.outputTokens ?? null)}
        </span>
      </div>
      <CodeBlock
        value={stored.responseJson}
        label="Raw provider response"
        prettyToggle
        maxHeightClassName="max-h-[480px]"
      />
    </div>
  );
}
