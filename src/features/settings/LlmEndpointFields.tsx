import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  REASONING_EFFORT_OPTIONS,
  SUBQ_LLM_BASE_URL,
  SUBQ_LLM_MODEL,
  type LlmEndpointConfig,
  type ReasoningEffort,
} from "@/types/subq";

function TokenField({
  id,
  label,
  value,
  onChange,
  min,
  step,
  hint,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  step: number;
  hint: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-[11px] text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        step={step}
        value={text}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = Number(next);
          if (next.trim() !== "" && Number.isFinite(parsed) && parsed >= min) {
            onChange(Math.floor(parsed));
          }
        }}
        onBlur={() => {
          const parsed = Number(text);
          const normalized =
            text.trim() === "" || !Number.isFinite(parsed)
              ? min
              : Math.max(min, Math.floor(parsed));
          setText(String(normalized));
          onChange(normalized);
        }}
        className="h-9 font-mono text-xs"
      />
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

export interface LlmEndpointFieldsProps {
  value: LlmEndpointConfig;
  onChange: (patch: Partial<LlmEndpointConfig>) => void;
  disabled?: boolean;
  idPrefix?: string;
}

/**
 * Direct configuration for any OpenAI-compatible LLM endpoint: base URL,
 * model name, token limits and reasoning effort.
 */
export function LlmEndpointFields({
  value,
  onChange,
  disabled = false,
  idPrefix = "",
}: LlmEndpointFieldsProps) {
  const ids = {
    baseUrl: `${idPrefix}llm-base-url`,
    model: `${idPrefix}llm-model`,
    maxTokenWindow: `${idPrefix}llm-max-token-window`,
    maxOutputTokens: `${idPrefix}llm-max-output-tokens`,
    reasoningEffort: `${idPrefix}llm-reasoning-effort`,
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids.baseUrl} className="text-[11px] text-muted-foreground">
          OpenAI-compatible base URL
        </Label>
        <Input
          id={ids.baseUrl}
          value={value.baseUrl}
          onChange={(event) => onChange({ baseUrl: event.target.value })}
          disabled={disabled}
          placeholder={SUBQ_LLM_BASE_URL}
          autoComplete="off"
          spellCheck={false}
          className="h-9 font-mono text-xs"
        />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Any OpenAI-compatible endpoint. The API path is appended automatically.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={ids.model} className="text-[11px] text-muted-foreground">
          Model name
        </Label>
        <Input
          id={ids.model}
          value={value.model}
          onChange={(event) => onChange({ model: event.target.value })}
          disabled={disabled}
          placeholder={SUBQ_LLM_MODEL}
          autoComplete="off"
          spellCheck={false}
          className="h-9 font-mono text-xs"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TokenField
          id={ids.maxTokenWindow}
          label="Max token window"
          value={value.maxTokenWindow}
          onChange={(maxTokenWindow) => onChange({ maxTokenWindow })}
          min={1024}
          step={1024}
          hint="Context window used for the request size estimate."
          disabled={disabled}
        />
        <TokenField
          id={ids.maxOutputTokens}
          label="Max output tokens"
          value={value.maxOutputTokens}
          onChange={(maxOutputTokens) => onChange({ maxOutputTokens })}
          min={0}
          step={1024}
          hint="0 uses the provider default (no cap)."
          disabled={disabled}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={ids.reasoningEffort} className="text-[11px] text-muted-foreground">
          Reasoning effort
        </Label>
        <Select
          value={value.reasoningEffort}
          onValueChange={(next) =>
            onChange({ reasoningEffort: next as ReasoningEffort })
          }
          disabled={disabled}
        >
          <SelectTrigger id={ids.reasoningEffort} className="h-9 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REASONING_EFFORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Sent as reasoning.effort. Default leaves the choice to the provider.
        </p>
      </div>
    </div>
  );
}
