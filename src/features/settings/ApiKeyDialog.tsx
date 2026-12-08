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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useApiKeyStore, type ApiKeySlot } from "@/stores/api-key-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import {
  LLM_PROVIDER_PRESETS,
  META_LLM_MODEL,
  SUBQ_LLM_MODEL,
  SUBQ_MODEL,
  type LlmProviderId,
} from "@/types/subq";
import { cn } from "@/lib/utils";

type ProviderChoice = "subq-snap" | "subq-llm" | "meta-llm";

const PROVIDER_CHOICES: { value: ProviderChoice; label: string; slot: ApiKeySlot }[] = [
  { value: "subq-snap", label: "SubQ Snap — decision model", slot: "subq" },
  { value: "subq-llm", label: "SubQ Savant — LLM agent", slot: "subq" },
  { value: "meta-llm", label: "Meta Muse Ember — LLM agent", slot: "meta" },
];

const MODEL_PRESETS: Record<LlmProviderId, { value: string; label: string }[]> = {
  subq: [{ value: SUBQ_LLM_MODEL, label: "subq-savant-1.4 — Savant LLM" }],
  meta: [
    { value: META_LLM_MODEL, label: "muse-ember-1.1 — Muse Ember 1.1" },
    { value: "muse-ember-1.0", label: "muse-ember-1.0 — Muse Ember 1.0" },
  ],
};

const CUSTOM_MODEL = "__custom_model__";

export function ApiKeyDialog() {
  const open = useUiStore((state) => state.apiKeyDialogOpen);
  const close = useUiStore((state) => state.closeApiKeyDialog);
  const apiKey = useApiKeyStore((state) => state.apiKeys[state.activeSlot]);
  const status = useApiKeyStore((state) => state.status);
  const error = useApiKeyStore((state) => state.error);
  const connection = useApiKeyStore((state) => state.connection);
  const setApiKey = useApiKeyStore((state) => state.setApiKey);
  const clearApiKey = useApiKeyStore((state) => state.clearApiKey);
  const testConnection = useApiKeyStore((state) => state.testConnection);

  const solverProvider = useSettingsStore((state) => state.solverProvider);
  const llmProvider = useSettingsStore((state) => state.llmProvider);
  const llmConfigs = useSettingsStore((state) => state.llmProviderConfigs);
  const setLlmProvider = useSettingsStore((state) => state.setLlmProvider);
  const setLlmProviderConfig = useSettingsStore(
    (state) => state.setLlmProviderConfig,
  );
  const setSolverProvider = useSettingsStore(
    (state) => state.setSolverProvider,
  );

  const [draft, setDraft] = useState("");
  const [show, setShow] = useState(false);
  const [choice, setChoice] = useState<ProviderChoice>("subq-snap");
  const [modelDraft, setModelDraft] = useState("");

  // The dropdown choice is the source of truth while the dialog is open:
  // it drives the key slot, the solver mode, the LLM provider and the model.
  const slot: ApiKeySlot =
    PROVIDER_CHOICES.find((entry) => entry.value === choice)?.slot ?? "subq";
  const isSnapChoice = choice === "subq-snap";
  const llmSlot: LlmProviderId = slot;
  const preset = LLM_PROVIDER_PRESETS[llmSlot];
  const cfg = llmConfigs[llmSlot];
  const isMetaSlot = slot === "meta";
  const modelPresets = MODEL_PRESETS[llmSlot];
  const knownModels = modelPresets.map((entry) => entry.value);
  const effectiveModel = isSnapChoice ? SUBQ_MODEL : cfg.model.trim() || preset.defaultModel;
  const modelSelectValue = knownModels.includes(effectiveModel)
    ? effectiveModel
    : CUSTOM_MODEL;

  useEffect(() => {
    if (!open) return;
    const initial: ProviderChoice =
      solverProvider === "llm"
        ? llmProvider === "meta"
          ? "meta-llm"
          : "subq-llm"
        : "subq-snap";
    setChoice(initial);
    setModelDraft(llmConfigs[llmProvider].model);
    setDraft(useApiKeyStore.getState().apiKeys[initial === "meta-llm" ? "meta" : "subq"] ?? "");
    setShow(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    useApiKeyStore.getState().setActiveSlot(slot);
    setDraft(useApiKeyStore.getState().apiKeys[slot] ?? "");
    if (!isSnapChoice) setModelDraft(cfg.model);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice]);

  const testing = status === "testing";

  const applyChoiceSettings = () => {
    if (isSnapChoice) {
      setSolverProvider("decision");
      setLlmProvider("subq");
      useApiKeyStore.getState().setActiveSlot("subq");
      return;
    }
    setSolverProvider("llm");
    setLlmProvider(llmSlot);
    const model = modelDraft.trim() || preset.defaultModel;
    setLlmProviderConfig(llmSlot, { model, baseUrl: cfg.baseUrl });
    useApiKeyStore.getState().setActiveSlot(llmSlot);
  };

  const handleTest = async () => {
    applyChoiceSettings();
    if (draft !== (apiKey ?? "")) setApiKey(draft, slot);
    const ok = await testConnection(
      isSnapChoice
        ? undefined
        : {
            baseUrl: cfg.baseUrl,
            model: modelDraft.trim() || preset.defaultModel,
          },
    );
    if (ok) close();
  };

  const handleSave = () => {
    applyChoiceSettings();
    setApiKey(draft, slot);
    close();
  };

  const handleClear = () => {
    clearApiKey(slot);
    setDraft("");
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary-ink" />
            {isMetaSlot ? "Meta API key" : "SubQ API key"}
          </DialogTitle>
          <DialogDescription>
            {isSnapChoice
              ? "CubeBench calls the SubQ Decisions API directly from this browser tab. Pick a provider and model below; the key is kept in memory only."
              : `CubeBench calls ${preset.label} (${effectiveModel}) directly from this browser tab via ${cfg.baseUrl.trim() || preset.defaultBaseUrl}. The key is kept in memory only.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="api-provider" className="text-[11px] text-muted-foreground">
              Provider
            </Label>
            <Select
              value={choice}
              onValueChange={(value) => setChoice(value as ProviderChoice)}
            >
              <SelectTrigger id="api-provider" className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROVIDER_CHOICES.map((entry) => (
                  <SelectItem key={entry.value} value={entry.value}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="api-model" className="text-[11px] text-muted-foreground">
              Model
            </Label>
            {isSnapChoice ? (
              <Input
                id="api-model"
                value={SUBQ_MODEL}
                disabled
                readOnly
                className="h-9 font-mono text-xs"
                aria-describedby="api-model-note"
              />
            ) : (
              <Select
                value={modelSelectValue}
                onValueChange={(value) => {
                  if (value !== CUSTOM_MODEL) setModelDraft(value);
                }}
              >
                <SelectTrigger id="api-model" className="h-9 font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {modelPresets.map((entry) => (
                    <SelectItem key={entry.value} value={entry.value}>
                      {entry.label}
                    </SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_MODEL}>Custom model…</SelectItem>
                </SelectContent>
              </Select>
            )}
            <p id="api-model-note" className="text-[11px] text-muted-foreground">
              {isSnapChoice
                ? "Snap always uses the SubQ Decisions API model. Your SubQ key is shared with Savant mode."
                : `${preset.label} · ${cfg.baseUrl.trim() || preset.defaultBaseUrl} · changes apply on Save/Test.`}
            </p>
          </div>

          {!isSnapChoice && modelSelectValue === CUSTOM_MODEL && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="api-model-custom" className="text-[11px] text-muted-foreground">
                Custom model ID
              </Label>
              <Input
                id="api-model-custom"
                value={modelDraft}
                onChange={(event) => setModelDraft(event.target.value)}
                placeholder={preset.defaultModel}
                autoComplete="off"
                spellCheck={false}
                className="h-9 font-mono text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="subq-api-key" className="text-xs font-medium">
            API key
          </label>
          <div className="relative">
            <Input
              id="subq-api-key"
              type={show ? "text" : "password"}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={isMetaSlot ? "Meta MODEL_API_KEY..." : "sk-..."}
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
                {isSnapChoice
                  ? "Testing the key with a minimal Decisions API call…"
                  : isMetaSlot
                    ? "Testing the key with a minimal Meta Model API call…"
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
