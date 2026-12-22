import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_BUDGETS, type ExecutionBudgets } from "@/types/session";
import {
  DEFAULT_LLM_ENDPOINT_CONFIG,
  isReasoningEffort,
  normalizeBaseUrl,
  type LlmEndpointConfig,
  type LlmProviderId,
} from "@/types/subq";

export type Theme = "dark" | "light";
export type ViewerMode = "3d" | "2d";
export type SolverProvider = "decision" | "llm";
export type { LlmProviderId, LlmEndpointConfig };

/** Fill any missing LLM endpoint field with its default. */
export function withLlmDefaults(
  info: Partial<LlmEndpointConfig> | undefined,
): LlmEndpointConfig {
  const maxTokenWindow =
    typeof info?.maxTokenWindow === "number" &&
    Number.isFinite(info.maxTokenWindow) &&
    info.maxTokenWindow > 0
      ? Math.floor(info.maxTokenWindow)
      : DEFAULT_LLM_ENDPOINT_CONFIG.maxTokenWindow;
  const maxOutputTokens =
    typeof info?.maxOutputTokens === "number" &&
    Number.isFinite(info.maxOutputTokens) &&
    info.maxOutputTokens >= 0
      ? Math.floor(info.maxOutputTokens)
      : DEFAULT_LLM_ENDPOINT_CONFIG.maxOutputTokens;
  return {
    baseUrl:
      typeof info?.baseUrl === "string" && info.baseUrl.trim() !== ""
        ? normalizeBaseUrl(info.baseUrl)
        : DEFAULT_LLM_ENDPOINT_CONFIG.baseUrl,
    model:
      typeof info?.model === "string" && info.model.trim() !== ""
        ? info.model.trim()
        : DEFAULT_LLM_ENDPOINT_CONFIG.model,
    maxTokenWindow,
    maxOutputTokens,
    reasoningEffort: isReasoningEffort(info?.reasoningEffort)
      ? info.reasoningEffort
      : DEFAULT_LLM_ENDPOINT_CONFIG.reasoningEffort,
  };
}

interface SettingsState {
  theme: Theme;
  animationSpeed: number;
  defaultDifficulty: number;
  budgets: ExecutionBudgets;
  requestTimeoutMs: number;
  maxRetries: number;
  showStickerLabels: boolean;
  viewerMode: ViewerMode;
  solverProvider: SolverProvider;
  /** OpenAI-compatible endpoint the LLM agent runs against (persisted). */
  llmConfig: LlmEndpointConfig;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setAnimationSpeed: (speed: number) => void;
  setDefaultDifficulty: (difficulty: number) => void;
  setBudgets: (patch: Partial<ExecutionBudgets>) => void;
  setRequestTimeoutMs: (value: number) => void;
  setMaxRetries: (value: number) => void;
  setShowStickerLabels: (value: boolean) => void;
  setViewerMode: (mode: ViewerMode) => void;
  setSolverProvider: (provider: SolverProvider) => void;
  setLlmConfig: (patch: Partial<LlmEndpointConfig>) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      animationSpeed: 1,
      defaultDifficulty: 1,
      budgets: { ...DEFAULT_BUDGETS },
      // Savant reasoning rounds on a scrambled cube exceed 60s; 300s keeps
      // the LLM path usable. Snap answers are normally far faster.
      requestTimeoutMs: 300_000,
      maxRetries: 2,
      showStickerLabels: false,
      viewerMode: "3d",
      solverProvider: "decision",
      llmConfig: { ...DEFAULT_LLM_ENDPOINT_CONFIG },

      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === "dark" ? "light" : "dark" }),
      setAnimationSpeed: (animationSpeed) =>
        set({ animationSpeed: Math.min(4, Math.max(0.25, animationSpeed)) }),
      setDefaultDifficulty: (defaultDifficulty) => set({ defaultDifficulty }),
      setBudgets: (patch) =>
        set({ budgets: { ...get().budgets, ...patch } }),
      setRequestTimeoutMs: (requestTimeoutMs) =>
        set({ requestTimeoutMs: Math.max(5_000, requestTimeoutMs) }),
      setMaxRetries: (maxRetries) =>
        set({ maxRetries: Math.min(5, Math.max(0, maxRetries)) }),
      setShowStickerLabels: (showStickerLabels) => set({ showStickerLabels }),
      setViewerMode: (viewerMode) => set({ viewerMode }),
      setSolverProvider: (solverProvider) => set({ solverProvider }),
      setLlmConfig: (patch) =>
        set({ llmConfig: withLlmDefaults({ ...get().llmConfig, ...patch }) }),
    }),
    {
      name: "cubebench-settings",
      version: 6,
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Record<string, unknown>;
        if (version < 2) {
          // v2 opened the long-run allowance: no time, token or cost
          // ceiling.
          state.budgets = { ...DEFAULT_BUDGETS };
        }
        if (
          version < 3 &&
          (state.budgets as ExecutionBudgets | undefined)?.maxMoves === 10_000
        ) {
          // v3 lowered the step allowance from 10,000 to 1,000. Keep custom
          // budgets the user set themselves.
          state.budgets = { ...DEFAULT_BUDGETS };
        }
        if (version < 4 && state.requestTimeoutMs === 60_000) {
          // v4 raised the default request timeout so Savant reasoning
          // rounds are not aborted at 60s. Keep custom timeouts.
          state.requestTimeoutMs = 300_000;
        }
        if (version < 6) {
          // v6 replaced the fixed provider list with one editable
          // OpenAI-compatible endpoint config.
          const legacyProvider = state.llmProvider === "meta" ? "meta" : "subq";
          const legacyConfigs = state.llmProviderConfigs as
            | Partial<
                Record<"subq" | "meta", Partial<LlmEndpointConfig>>
              >
            | undefined;
          const legacyConfig = legacyConfigs?.[legacyProvider];
          delete state.llmProvider;
          delete state.llmProviderConfigs;
          state.llmConfig = withLlmDefaults(legacyConfig);
        } else {
          state.llmConfig = withLlmDefaults(
            state.llmConfig as Partial<LlmEndpointConfig> | undefined,
          );
        }
        return state as unknown as SettingsState;
      },
    },
  ),
);
