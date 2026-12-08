import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_BUDGETS, type ExecutionBudgets } from "@/types/session";
import {
  LLM_PROVIDER_PRESETS,
  normalizeBaseUrl,
  type LlmProviderId,
} from "@/types/subq";

export type Theme = "dark" | "light";
export type ViewerMode = "3d" | "2d";
export type SolverProvider = "decision" | "llm";
export type { LlmProviderId };

/**
 * Per-provider LLM endpoint overrides. Base URL and model stay editable (the
 * preset is only the default), and are persisted per provider so switching
 * back restores each one's values.
 */
export interface LlmProviderConfig {
  baseUrl: string;
  model: string;
}

export type LlmProviderConfigs = Record<LlmProviderId, LlmProviderConfig>;

export const DEFAULT_LLM_PROVIDER_CONFIGS: LlmProviderConfigs = {
  subq: {
    baseUrl: LLM_PROVIDER_PRESETS.subq.defaultBaseUrl,
    model: LLM_PROVIDER_PRESETS.subq.defaultModel,
  },
  meta: {
    baseUrl: LLM_PROVIDER_PRESETS.meta.defaultBaseUrl,
    model: LLM_PROVIDER_PRESETS.meta.defaultModel,
  },
};

/** Fill any missing provider config with its preset defaults. */
export function withLlmDefaults(info: Partial<LlmProviderConfigs> | undefined): LlmProviderConfigs {
  const pick = (id: LlmProviderId): LlmProviderConfig => {
    const saved = info?.[id];
    const preset = LLM_PROVIDER_PRESETS[id];
    return {
      baseUrl:
        typeof saved?.baseUrl === "string" && saved.baseUrl.trim() !== ""
          ? normalizeBaseUrl(saved.baseUrl)
          : preset.defaultBaseUrl,
      model:
        typeof saved?.model === "string" && saved.model.trim() !== ""
          ? saved.model.trim()
          : preset.defaultModel,
    };
  };
  return { subq: pick("subq"), meta: pick("meta") };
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
  /** Which LLM agent provider the LLM solver path talks to. */
  llmProvider: LlmProviderId;
  /** Editable base URL + model per LLM provider (persisted). */
  llmProviderConfigs: LlmProviderConfigs;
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
  setLlmProvider: (provider: LlmProviderId) => void;
  setLlmProviderConfig: (
    provider: LlmProviderId,
    patch: Partial<LlmProviderConfig>,
  ) => void;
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
      llmProvider: "subq",
      llmProviderConfigs: { ...DEFAULT_LLM_PROVIDER_CONFIGS },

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
      setLlmProvider: (llmProvider) => set({ llmProvider }),
      setLlmProviderConfig: (provider, patch) =>
        set({
          llmProviderConfigs: {
            ...get().llmProviderConfigs,
            [provider]: { ...get().llmProviderConfigs[provider], ...patch },
          },
        }),
    }),
    {
      name: "cubebench-settings",
      version: 5,
      migrate: (persisted, version) => {
        const state = persisted as Partial<SettingsState>;
        if (version < 5) {
          // v5 added the LLM provider switch (SubQ Savant / Meta Muse
          // Ember) with editable per-provider base URL + model. Existing
          // providers keep the preset defaults.
          return {
            ...state,
            llmProvider: state.llmProvider ?? "subq",
            llmProviderConfigs: withLlmDefaults(state.llmProviderConfigs),
          };
        }
        if (version < 2) {
          // v2 opened the long-run allowance: no time, token or cost
          // ceiling.
          return { ...state, budgets: { ...DEFAULT_BUDGETS } };
        }
        if (version < 3 && state.budgets?.maxMoves === 10_000) {
          // v3 lowered the step allowance from 10,000 to 1,000. Keep custom
          // budgets the user set themselves.
          return { ...state, budgets: { ...DEFAULT_BUDGETS } };
        }
        if (version < 4 && state.requestTimeoutMs === 60_000) {
          // v4 raised the default request timeout so Savant reasoning
          // rounds are not aborted at 60s. Keep custom timeouts.
          return { ...state, requestTimeoutMs: 300_000 };
        }
        return state as SettingsState;
      },
    },
  ),
);
