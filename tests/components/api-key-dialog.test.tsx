import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiKeyDialog } from "@/features/settings/ApiKeyDialog";
import { useApiKeyStore } from "@/stores/api-key-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import { DEFAULT_LLM_ENDPOINT_CONFIG } from "@/types/subq";

beforeEach(() => {
  act(() => {
    useSettingsStore.setState({
      solverProvider: "decision",
      llmConfig: { ...DEFAULT_LLM_ENDPOINT_CONFIG },
    });
    useApiKeyStore.setState({
      apiKeys: { subq: null, llm: null },
      activeSlot: "subq",
      status: "disconnected",
      error: null,
      connection: null,
    });
    useUiStore.setState({ apiKeyDialogOpen: true });
  });
});

afterEach(() => {
  act(() => {
    useUiStore.setState({ apiKeyDialogOpen: false });
  });
});

describe("ApiKeyDialog", () => {
  it("offers direct OpenAI-compatible fields instead of a provider list", async () => {
    const user = userEvent.setup();
    render(<ApiKeyDialog />);

    expect(
      screen.getByRole("heading", { name: "SubQ API key" }),
    ).toBeVisible();
    expect(screen.queryByText(/Meta Muse Ember/)).toBeNull();

    await user.click(
      screen.getByRole("button", { name: "LLM (OpenAI-compatible)" }),
    );

    expect(screen.getByLabelText("OpenAI-compatible base URL")).toBeVisible();
    expect(screen.getByLabelText("Model name")).toBeVisible();
    expect(screen.getByLabelText("Max token window")).toBeVisible();
    expect(screen.getByLabelText("Max output tokens")).toBeVisible();
    expect(screen.getByLabelText("Reasoning effort")).toBeVisible();
    expect(screen.queryByText("Provider")).toBeNull();
  });

  it("saves a custom endpoint, model, token limits and key", async () => {
    const user = userEvent.setup();
    render(<ApiKeyDialog />);

    await user.click(
      screen.getByRole("button", { name: "LLM (OpenAI-compatible)" }),
    );
    const baseUrl = screen.getByLabelText("OpenAI-compatible base URL");
    await user.clear(baseUrl);
    await user.type(baseUrl, "https://openrouter.ai/api/v1");
    const model = screen.getByLabelText("Model name");
    await user.clear(model);
    await user.type(model, "anthropic/claude-sonnet-4");
    const maxWindow = screen.getByLabelText("Max token window");
    await user.clear(maxWindow);
    await user.type(maxWindow, "200000");
    const maxOutput = screen.getByLabelText("Max output tokens");
    await user.clear(maxOutput);
    await user.type(maxOutput, "8192");
    await user.type(
      screen.getByLabelText("API key (OpenAI-compatible endpoint)"),
      "sk-test-custom",
    );

    await user.click(screen.getByRole("button", { name: "Save in memory" }));

    await waitFor(() => {
      expect(useUiStore.getState().apiKeyDialogOpen).toBe(false);
    });
    expect(useSettingsStore.getState().solverProvider).toBe("llm");
    expect(useSettingsStore.getState().llmConfig).toMatchObject({
      baseUrl: "https://openrouter.ai/api/v1",
      model: "anthropic/claude-sonnet-4",
      maxTokenWindow: 200_000,
      maxOutputTokens: 8192,
      reasoningEffort: "low",
    });
    expect(useApiKeyStore.getState().apiKeys.llm).toBe("sk-test-custom");
    expect(useApiKeyStore.getState().apiKeys.subq).toBeNull();
  });
});
