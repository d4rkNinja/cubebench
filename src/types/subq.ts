export const SUBQ_ENDPOINT = "https://api.subq.ai/v1/systemone";
export const SUBQ_MODEL = "subq-snap-1.3";
/** Base URL for the OpenAI-compatible API; the SDK appends the endpoint path. */
export const SUBQ_LLM_BASE_URL = "https://api.subq.ai/v1";
export const SUBQ_LLM_ENDPOINT = SUBQ_LLM_BASE_URL;
export const SUBQ_LLM_MODEL = "subq-savant-1.4";
export const SUBQ_CONTEXT_TOKENS = 393_216;
export const SUBQ_CONTEXT_FRACTION_WARN = 0.8;

/**
 * Reasoning effort forwarded to the LLM as `reasoning.effort`.
 * "default" leaves the field out so the provider decides.
 */
export type ReasoningEffort =
  | "default"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export const DEFAULT_REASONING_EFFORT: ReasoningEffort = "low";

export const REASONING_EFFORT_OPTIONS: {
  value: ReasoningEffort;
  label: string;
}[] = [
  { value: "default", label: "Default (provider)" },
  { value: "minimal", label: "Minimal" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "XHigh" },
  { value: "max", label: "Max" },
];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return (
    typeof value === "string" &&
    REASONING_EFFORT_OPTIONS.some((option) => option.value === value)
  );
}

/**
 * One OpenAI-compatible LLM endpoint. The user configures it directly in the
 * API dialog or Settings instead of choosing from a fixed provider list.
 */
export interface LlmEndpointConfig {
  baseUrl: string;
  model: string;
  /** Context window in tokens, used for the request size estimate. */
  maxTokenWindow: number;
  /** Per-response output token cap; 0 means the provider default. */
  maxOutputTokens: number;
  reasoningEffort: ReasoningEffort;
}

export const DEFAULT_LLM_ENDPOINT_CONFIG: LlmEndpointConfig = {
  baseUrl: SUBQ_LLM_BASE_URL,
  model: SUBQ_LLM_MODEL,
  maxTokenWindow: SUBQ_CONTEXT_TOKENS,
  maxOutputTokens: 0,
  reasoningEffort: DEFAULT_REASONING_EFFORT,
};

/** Trimmed model id, falling back to the default when blank. */
export function llmModelOrDefault(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 ? trimmed : SUBQ_LLM_MODEL;
}

/** Normalized base URL, falling back to the default when blank. */
export function llmBaseUrlOrDefault(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  return trimmed.length > 0 ? normalizeBaseUrl(trimmed) : SUBQ_LLM_BASE_URL;
}

/** True when the endpoint is hosted by SubQ (shares the SubQ key/preset). */
export function isSubqLlmBaseUrl(baseUrl: string | undefined): boolean {
  const normalized = llmBaseUrlOrDefault(baseUrl);
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    return host === "subq.ai" || host.endsWith(".subq.ai");
  } catch {
    return /subq\.ai/i.test(normalized);
  }
}

/** API key slot for an LLM endpoint: SubQ-hosted shares the SubQ key. */
export function llmApiKeySlot(baseUrl: string | undefined): "subq" | "llm" {
  return isSubqLlmBaseUrl(baseUrl) ? "subq" : "llm";
}

/** Human-readable provider label for errors and UI badges. */
export function llmProviderLabel(baseUrl: string | undefined): string {
  const normalized = llmBaseUrlOrDefault(baseUrl);
  if (isSubqLlmBaseUrl(normalized)) return "SubQ Savant";
  if (/meta\.ai/i.test(normalized)) return "Meta Muse Ember";
  try {
    const host = new URL(normalized).hostname;
    return host ? host : "OpenAI-compatible provider";
  } catch {
    return "OpenAI-compatible provider";
  }
}

/**
 * Legacy LLM provider presets, kept for settings migration and the default
 * endpoint. The UI now edits the endpoint directly rather than picking a
 * provider from this list.
 */
export type LlmProviderId = "subq" | "meta";

export interface LlmProviderPreset {
  id: LlmProviderId;
  label: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
}

export const META_LLM_BASE_URL = "https://api.meta.ai/v1";
export const META_LLM_MODEL = "muse-ember-1.1";

export const LLM_PROVIDER_PRESETS: Record<LlmProviderId, LlmProviderPreset> = {
  subq: {
    id: "subq",
    label: "SubQ Savant",
    description: "subq-savant via the SubQ OpenAI-compatible API",
    defaultBaseUrl: SUBQ_LLM_BASE_URL,
    defaultModel: SUBQ_LLM_MODEL,
  },
  meta: {
    id: "meta",
    label: "Meta Muse Ember",
    description: "Muse Ember via the Meta Model API (OpenAI-compatible)",
    defaultBaseUrl: META_LLM_BASE_URL,
    defaultModel: META_LLM_MODEL,
  },
};

/** Trim one trailing slash so SDK path joins are predictable. */
export function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : value.trim();
}

export interface SubQRequestOptions {
  apiKey: string;
  signal: AbortSignal;
  timeoutMs: number;
  maxRetries: number;
  onAttempt?: (attempt: number) => void;
}
