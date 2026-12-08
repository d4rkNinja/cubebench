export const SUBQ_ENDPOINT = "https://api.subq.ai/v1/systemone";
export const SUBQ_MODEL = "subq-snap-1.3";
/** Base URL for the OpenAI-compatible API; the SDK appends /chat/completions. */
export const SUBQ_LLM_BASE_URL = "https://api.subq.ai/v1";
export const SUBQ_LLM_ENDPOINT = SUBQ_LLM_BASE_URL;
export const SUBQ_LLM_MODEL = "subq-savant-1.4";
export const SUBQ_CONTEXT_TOKENS = 393_216;
export const SUBQ_CONTEXT_FRACTION_WARN = 0.8;

/**
 * LLM agent providers. The user picks one in Settings; each carries its own
 * OpenAI-compatible base URL, model id and (memory-only) API key. Snap mode
 * (the Decisions API) is SubQ-only and unaffected by this switch.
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
