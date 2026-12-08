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
import { useApiKeyStore, type ApiKeySlot } from "@/stores/api-key-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import { LLM_PROVIDER_PRESETS } from "@/types/subq";
import { cn } from "@/lib/utils";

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

  const [draft, setDraft] = useState("");
  const [show, setShow] = useState(false);

  // The dialog edits the slot the solver will actually use: Snap always
  // talks to SubQ; LLM mode follows the Settings provider switch.
  const slot: ApiKeySlot = solverProvider === "llm" ? llmProvider : "subq";
  const preset = LLM_PROVIDER_PRESETS[slot];
  const cfg = llmConfigs[slot];
  const isMetaSlot = slot === "meta";

  useEffect(() => {
    // Keep the store's active slot in sync with what the dialog edits.
    useApiKeyStore.getState().setActiveSlot(slot);
    if (open) {
      setDraft(useApiKeyStore.getState().apiKeys[slot] ?? "");
      setShow(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, slot]);

  const testing = status === "testing";

  const handleTest = async () => {
    if (draft !== (apiKey ?? "")) setApiKey(draft, slot);
    const ok = await testConnection(
      isMetaSlot
        ? { baseUrl: cfg.baseUrl, model: cfg.model }
        : undefined,
    );
    if (ok) close();
  };

  const handleSave = () => {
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
            {isMetaSlot
              ? `CubeBench calls the Meta Model API (${cfg.model.trim() || preset.defaultModel}) directly from this browser tab via ${cfg.baseUrl.trim() || preset.defaultBaseUrl}. The key is kept in memory only.`
              : "CubeBench calls the SubQ Decisions API directly from this browser tab. The key is kept in memory only."}
          </DialogDescription>
        </DialogHeader>

        {isMetaSlot && (
          <p className="border border-border bg-muted/40 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
            {preset.label} · {cfg.baseUrl.trim() || preset.defaultBaseUrl} ·{" "}
            {cfg.model.trim() || preset.defaultModel}
            <span className="block">
              Change provider, base URL or model in Settings → LLM provider.
            </span>
          </p>
        )}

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
                {isMetaSlot
                  ? "Testing the key with a minimal Meta Model API call…"
                  : "Testing the key with a minimal Decisions API call…"}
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
