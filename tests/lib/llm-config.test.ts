import { describe, expect, it } from "vitest";
import {
  useSettingsStore,
  withLlmDefaults,
} from "@/stores/settings-store";
import {
  DEFAULT_LLM_ENDPOINT_CONFIG,
  llmApiKeySlot,
  llmBaseUrlOrDefault,
  llmModelOrDefault,
  llmProviderLabel,
  REASONING_EFFORT_OPTIONS,
  SUBQ_LLM_BASE_URL,
  SUBQ_LLM_MODEL,
} from "@/types/subq";

describe("LLM endpoint config", () => {
  it("fills defaults for missing or invalid fields", () => {
    expect(withLlmDefaults(undefined)).toEqual(DEFAULT_LLM_ENDPOINT_CONFIG);
    expect(
      withLlmDefaults({
        baseUrl: " https://example.com/v1/ ",
        model: "  gpt-x ",
        maxTokenWindow: 128_000,
        maxOutputTokens: 4096,
        reasoningEffort: "xhigh",
      }),
    ).toEqual({
      baseUrl: "https://example.com/v1",
      model: "gpt-x",
      maxTokenWindow: 128_000,
      maxOutputTokens: 4096,
      reasoningEffort: "xhigh",
    });
    expect(
      withLlmDefaults({
        maxTokenWindow: 0,
        maxOutputTokens: -1,
        reasoningEffort: "bogus" as never,
      }),
    ).toMatchObject({
      maxTokenWindow: DEFAULT_LLM_ENDPOINT_CONFIG.maxTokenWindow,
      maxOutputTokens: DEFAULT_LLM_ENDPOINT_CONFIG.maxOutputTokens,
      reasoningEffort: DEFAULT_LLM_ENDPOINT_CONFIG.reasoningEffort,
    });
  });

  it("shares the SubQ key only for SubQ-hosted endpoints", () => {
    expect(llmApiKeySlot(SUBQ_LLM_BASE_URL)).toBe("subq");
    expect(llmApiKeySlot("https://api.subq.ai/v1/")).toBe("subq");
    expect(llmApiKeySlot("https://openrouter.ai/api/v1")).toBe("llm");
    expect(llmApiKeySlot("")).toBe("subq");
  });

  it("labels endpoints for errors and UI badges", () => {
    expect(llmProviderLabel(SUBQ_LLM_BASE_URL)).toBe("SubQ Savant");
    expect(llmProviderLabel("https://api.meta.ai/v1")).toBe("Meta Muse Ember");
    expect(llmProviderLabel("https://openrouter.ai/api/v1")).toBe(
      "openrouter.ai",
    );
  });

  it("normalizes model and base URL fallbacks", () => {
    expect(llmModelOrDefault("   ")).toBe(SUBQ_LLM_MODEL);
    expect(llmBaseUrlOrDefault("https://example.com/v1/")).toBe(
      "https://example.com/v1",
    );
  });

  it("offers default through max reasoning effort", () => {
    expect(REASONING_EFFORT_OPTIONS.map((option) => option.value)).toEqual([
      "default",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
  });

  it("stores an editable LLM endpoint config in the settings store", () => {
    const previous = useSettingsStore.getState().llmConfig;
    useSettingsStore.getState().setLlmConfig({
      baseUrl: "https://example.com/v1/",
      model: " custom-model ",
      maxTokenWindow: 128_000,
      maxOutputTokens: 8192,
      reasoningEffort: "high",
    });
    expect(useSettingsStore.getState().llmConfig).toEqual({
      baseUrl: "https://example.com/v1",
      model: "custom-model",
      maxTokenWindow: 128_000,
      maxOutputTokens: 8192,
      reasoningEffort: "high",
    });
    useSettingsStore.getState().setLlmConfig(previous);
  });
});
