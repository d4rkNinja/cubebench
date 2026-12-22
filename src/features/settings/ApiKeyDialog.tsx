import { useEffect, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { useApiKeyStore, type ApiKeySlot } from "@/stores/api-key-store";
import { useSettingsStore, withLlmDefaults } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import {
  llmApiKeySlot,
  llmBaseUrlOrDefault,
  llmModelOrDefault,
  llmProviderLabel,
  SUBQ_MODEL,
  type LlmEndpointConfig,
} from "@/types/subq";
import { cn } from "@/lib/utils";
import { LlmEndpointFields } from "./LlmEndpointFields";

type ApiMode = "snap" | "llm";

const MODE_CHOICES: { value: ApiMode; label: string }[] = [
  { value: "snap", label: "SubQ Snap" },
  { value: "llm", label: "LLM (OpenAI-compatible)" },
];

export function ApiKeyDialog() {
  const open = useUiStore((state) => state.apiKeyDialogOpen);
  const close = useUiStore((state) => state.closeApiKeyDialog);
  const apiKeys = useApiKeyStore((state) => state.apiKeys);
  const status = useApiKeyStore((state) => state.status);
  const error = useApiKeyStore((state) => state.error);
  const connection = useApiKeyStore((state) => state.connection);
  const setApiKey = useApiKeyStore((state) => state.setApiKey);
  const clearApiKey = useApiKeyStore((state) => state.clearApiKey);
  const testConnection = useApiKeyStore((state) => state.testConnection);

  const solverProvider = useSettingsStore((state) => state.solverProvider);
  const llmConfig = useSettingsStore((state) => state.llmConfig);
  const setLlmConfig = useSettingsStore((state) => state.setLlmConfig);
  const setSolverProvider = useSettingsStore(
    (state) => state.setSolverProvider,
  );

  const [draft, setDraft] = useState("");
  const [show, setShow] = useState(false);
  const [mode, setMode] = useState<ApiMode>("snap");
  const [configDraft, setConfigDraft] = useState<LlmEndpointConfig>(() =>
    withLlmDefaults(llmConfig),
  );

  // SubQ-hosted LLM endpoints share the SubQ key; any other OpenAI-compatible
  // endpoint gets its own key slot.
  const keySlot: ApiKeySlot =
    mode === "snap" ? "subq" : llmApiKeySlot(configDraft.baseUrl);
  const apiKey = apiKeys[keySlot];
  const testing = status === "testing";
  const effectiveModel = llmModelOrDefault(configDraft.model);
  const effectiveBaseUrl = llmBaseUrlOrDefault(configDraft.baseUrl);

  useEffect(() => {
    if (!open) return;
    const initialMode: ApiMode = solverProvider === "llm" ? "llm" : "snap";
    const initialConfig = withLlmDefaults(llmConfig);
    const initialSlot =
      initialMode === "snap" ? "subq" : llmApiKeySlot(initialConfig.baseUrl);
    setMode(initialMode);
    setConfigDraft(initialConfig);
    setDraft(useApiKeyStore.getState().apiKeys[initialSlot] ?? "");
    setShow(false);
    useApiKeyStore.getState().setActiveSlot(initialSlot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    useApiKeyStore.getState().setActiveSlot(keySlot);
    setDraft(useApiKeyStore.getState().apiKeys[keySlot] ?? "");
  }, [keySlot, open]);

  const applySettings = (): LlmEndpointConfig => {
    const normalized = withLlmDefaults(configDraft);
    if (mode === "snap") {
      setSolverProvider("decision");
      useApiKeyStore.getState().setActiveSlot("subq");
      return normalized;
    }
    setSolverProvider("llm");
    setLlmConfig(normalized);
    useApiKeyStore.getState().setActiveSlot(llmApiKeySlot(normalized.baseUrl));
    return normalized;
  };

  const handleTest = async () => {
    const cfg = applySettings();
    const targetSlot: ApiKeySlot =
      mode === "snap" ? "subq" : llmApiKeySlot(cfg.baseUrl);
    useApiKeyStore.getState().setActiveSlot(targetSlot);
    if (draft !== (useApiKeyStore.getState().apiKeys[targetSlot] ?? "")) {
      setApiKey(draft, targetSlot);
    }
    const ok = await testConnection(
      mode === "snap"
        ? undefined
        : {
            baseUrl: cfg.baseUrl,
            model: cfg.model,
            providerLabel: llmProviderLabel(cfg.baseUrl),
          },
    );
    if (ok) close();
  };

  const handleSave = () => {
    const cfg = applySettings();
    const targetSlot: ApiKeySlot =
      mode === "snap" ? "subq" : llmApiKeySlot(cfg.baseUrl);
    useApiKeyStore.getState().setActiveSlot(targetSlot);
    setApiKey(draft, targetSlot);
    close();
  };

  const handleClear = () => {
    clearApiKey(keySlot);
    setDraft("");
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary-ink" />
            {mode === "snap" ? "SubQ API key" : "LLM API key"}
          </DialogTitle>
          <DialogDescription>
            {mode === "snap"
              ? "CubeBench calls the SubQ Decisions API directly from this browser tab. The key is kept in memory only."
              : `CubeBench calls ${effectiveModel} at ${effectiveBaseUrl} directly from this browser tab. Configure any OpenAI-compatible endpoint below; the key is kept in memory only.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label className="text-[11px] text-muted-foreground">Mode</Label>
            <div
              role="group"
              aria-label="API mode"
              className="flex border border-border"
            >
              {MODE_CHOICES.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  aria-pressed={mode === entry.value}
                  onClick={() => setMode(entry.value)}
                  className={cn(
                    "flex min-h-8 flex-1 items-center justify-center px-2 py-1.5 text-center font-mono text-[9px] uppercase leading-tight tracking-wider transition-colors",
                    mode === entry.value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </div>

          {mode === "snap" ? (
            <div className="flex flex-col gap-1">
              <Label
                htmlFor="api-model"
                className="text-[11px] text-muted-foreground"
              >
                Model
              </Label>
              <Input
                id="api-model"
                value={SUBQ_MODEL}
                disabled
                readOnly
                className="h-9 font-mono text-xs"
                aria-describedby="api-model-note"
              />
              <p
                id="api-model-note"
                className="text-[11px] text-muted-foreground"
              >
                Snap always uses the SubQ Decisions API model. Your SubQ key is
                shared with SubQ-hosted LLM endpoints.
              </p>
            </div>
          ) : (
            <LlmEndpointFields
              value={configDraft}
              onChange={(patch) =>
                setConfigDraft((current) => ({ ...current, ...patch }))
              }
            />
          )}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={mode === "snap" ? "subq-api-key" : "llm-api-key"} className="text-xs font-medium">
            {mode === "snap"
              ? "SubQ API key"
              : keySlot === "subq"
                ? "API key (shared with SubQ)"
                : "API key (OpenAI-compatible endpoint)"}
          </label>
          <div className="relative">
            <Input
              id={mode === "snap" ? "subq-api-key" : "llm-api-key"}
              type={show ? "text" : "password"}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="sk-..."
              autoComplete="off"
              spellCheck={false}
              className="pr-9 font-mono text-xs"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="absolute right-1 top-1/2 -translate-y-1/2"
              onClick={() => setShow((value) => !value)}
              aria-label={show ? "Hide API key" : "Show API key"}
            >
              {show ? <EyeOff /> : <Eye />}
            </Button>
          </div>
          {mode === "llm" && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {keySlot === "subq"
                ? "This endpoint is hosted by SubQ, so it reuses the SubQ key."
                : "This key is stored separately from the SubQ key and stays in memory only."}
            </p>
          )}
        </div>

        <div
          className={cn(
            "flex items-start gap-2 border px-2.5 py-2 font-mono text-[11px]",
            status === "connected"
              ? "border-primary/40 bg-primary/5 text-foreground"
              : status === "error"
                ? "border-destructive/40 bg-destructive/5 text-foreground"
                : "border-border bg-muted/40 text-muted-foreground",
          )}
        >
          {status === "connected" ? (
            <Check className="mt-0.5 size-3.5 shrink-0 text-primary-ink" />
          ) : status === "error" ? (
            <X className="mt-0.5 size-3.5 shrink-0 text-destructive" />
          ) : testing ? (
            <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin" />
          ) : (
            <KeyRound className="mt-0.5 size-3.5 shrink-0" />
          )}
          <div className="min-w-0">
            {status === "connected" && connection ? (
              <>
                <p className="text-foreground">
                  Connected to {connection.model}
                </p>
                <p>
                  Round trip {Math.round(connection.latencyMs)} ms ·{" "}
                  {connection.inputTokens} input tokens
                </p>
              </>
            ) : status === "error" ? (
              <p className="break-words">{error}</p>
            ) : testing ? (
              <p>
                {mode === "snap"
                  ? "Testing the key with a minimal Decisions API call…"
                  : "Testing the key with a minimal provider call…"}
              </p>
            ) : status === "untested" ? (
              <p>Key set in memory. Test it to verify the connection.</p>
            ) : (
              <p>No API key connected.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={handleTest} disabled={testing || draft.length === 0}>
            {testing ? <Loader2 className="animate-spin" /> : <Check />}
            Test connection
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleSave}
            disabled={draft.length === 0}
          >
            Save in memory
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleClear}
            disabled={!apiKey && draft.length === 0}
          >
            <Trash2 />
            Clear
          </Button>
        </div>

        <Separator />

        <div className="flex items-start gap-2 text-[11px] leading-relaxed text-muted-foreground">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <p>
            Browser-side credentials cannot provide the isolation of a server
            secret. The key is never persisted, exported, logged or included in
            a request body, but anyone with access to this browser session could
            read it. If the provider API does not allow requests from this
            origin, the connection test will report an honest network/CORS
            error; CubeBench does not use an insecure public proxy as a
            workaround.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
