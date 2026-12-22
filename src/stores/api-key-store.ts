import { create } from "zustand";
import {
  testSubQConnection,
  type ConnectionTestResult,
} from "@/providers/subq/subq-client";
import { testLlmConnection } from "@/providers/subq/subq-llm";
import { describeSubQError } from "@/providers/subq/subq-errors";
import {
  llmBaseUrlOrDefault,
  llmModelOrDefault,
} from "@/types/subq";

export type ConnectionStatus =
  | "disconnected"
  | "untested"
  | "testing"
  | "connected"
  | "error";

/**
 * One key for the SubQ Decisions API (Snap, and SubQ-hosted LLM endpoints),
 * plus one key for any other OpenAI-compatible LLM endpoint.
 */
export type ApiKeySlot = "subq" | "llm";

export interface LlmEndpoint {
  baseUrl: string;
  model: string;
  providerLabel?: string;
}

interface ApiKeyState {
  /** Key for each provider slot. Memory-only; never persisted. */
  apiKeys: Record<ApiKeySlot, string | null>;
  /** Connection status of the currently selected provider slot. */
  status: ConnectionStatus;
  error: string | null;
  connection: ConnectionTestResult | null;
  /** Provider slot the dialog edits and the solver runs against. */
  activeSlot: ApiKeySlot;
  /** Which slot the UI is currently showing (drives status). */
  setActiveSlot: (slot: ApiKeySlot) => void;
  setApiKey: (apiKey: string, slot?: ApiKeySlot) => void;
  clearApiKey: (slot?: ApiKeySlot) => void;
  testConnection: (endpoint?: LlmEndpoint) => Promise<boolean>;
  getApiKey: (slot?: ApiKeySlot) => string | null;
}

let testController: AbortController | null = null;

const DISCONNECTED: Record<ApiKeySlot, null> = { subq: null, llm: null };

function statusFor(key: string | null): ConnectionStatus {
  return key ? "untested" : "disconnected";
}

/**
 * API keys live only in memory. They are never persisted, exported, logged or
 * placed in a request body. SubQ-hosted endpoints share the SubQ slot;
 * any other OpenAI-compatible endpoint gets its own slot.
 */
export const useApiKeyStore = create<ApiKeyState>()((set, get) => ({
  apiKeys: { ...DISCONNECTED },
  status: "disconnected",
  error: null,
  connection: null,
  activeSlot: "subq",

  getApiKey: (slot) => {
    const stateSlot = slot ?? get().activeSlot;
    return get().apiKeys[stateSlot];
  },

  setActiveSlot: (slot) =>
    set((state) => {
      if (state.activeSlot === slot) return {};
      return {
        activeSlot: slot,
        status: statusFor(state.apiKeys[slot]),
        error: null,
        connection: null,
      };
    }),

  setApiKey: (apiKey, slot) => {
    const target = slot ?? get().activeSlot;
    const trimmed = apiKey.trim();
    set((state) => ({
      apiKeys: {
        ...state.apiKeys,
        [target]: trimmed.length > 0 ? trimmed : null,
      },
      ...(target === state.activeSlot
        ? {
            status: statusFor(trimmed.length > 0 ? trimmed : null),
            error: null,
            connection: null,
          }
        : {}),
    }));
  },

  clearApiKey: (slot) => {
    const target = slot ?? get().activeSlot;
    testController?.abort();
    testController = null;
    set((state) => ({
      apiKeys: { ...state.apiKeys, [target]: null },
      ...(target === state.activeSlot
        ? { status: "disconnected" as ConnectionStatus, error: null, connection: null }
        : {}),
    }));
  },

  testConnection: async (endpoint) => {
    const slot = get().activeSlot;
    const apiKey = get().apiKeys[slot];
    if (!apiKey) {
      set({ status: "disconnected", error: "Enter an API key first." });
      return false;
    }
    testController?.abort();
    const controller = new AbortController();
    testController = controller;
    set({ status: "testing", error: null, connection: null });
    try {
      const connection = endpoint
        ? await testLlmConnection({
            apiKey,
            baseUrl: llmBaseUrlOrDefault(endpoint.baseUrl),
            model: llmModelOrDefault(endpoint.model),
            providerLabel: endpoint.providerLabel,
            signal: controller.signal,
          })
        : await testSubQConnection(apiKey, controller.signal);
      if (controller.signal.aborted) return false;
      // Only apply if the user has not switched slots mid-test.
      if (get().activeSlot !== slot) return false;
      set({ status: "connected", connection, error: null });
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      if (get().activeSlot !== slot) return false;
      set({
        status: "error",
        error: describeSubQError(error),
        connection: null,
      });
      return false;
    } finally {
      if (testController === controller) testController = null;
    }
  },
}));
