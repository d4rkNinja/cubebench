import { useEffect, useState } from "react";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { DIFFICULTY_OPTIONS } from "@/engine/benchmark/fixtures";
import { useSessionStore } from "@/stores/session-store";
import { useApiKeyStore } from "@/stores/api-key-store";
import {
  useSettingsStore,
  withLlmDefaults,
  type LlmProviderId,
} from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import {
  LLM_PROVIDER_PRESETS,
  normalizeBaseUrl,
} from "@/types/subq";
import { DEFAULT_PRICING } from "@/lib/pricing";
import {
  budgetsAreLongRun,
  LONG_RUN_BUDGETS,
  STANDARD_BUDGETS,
  type ExecutionBudgets,
} from "@/types/session";
import { cn } from "@/lib/utils";

function NumberField({
  id,
  label,
  value,
  onChange,
  min,
  step = 1,
  disabled,
  suffix,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  step?: number;
  disabled?: boolean;
  suffix?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} className="text-[11px] text-muted-foreground">
        {label}
      </Label>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          type="number"
          value={Number.isFinite(value) ? value : 0}
          min={min}
          step={step}
          disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-8 font-mono text-xs"
        />
        {suffix && (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}

export function SettingsDialog() {
  const open = useUiStore((state) => state.settingsDialogOpen);
  const close = useUiStore((state) => state.closeSettingsDialog);
  const settings = useSettingsStore();
  const session = useSessionStore((state) => state.session);
  const busy = useSessionStore((state) => state.busy);
  const applyBudgets = useSessionStore((state) => state.applyBudgets);
  const applyRunnerSettings = useSessionStore(
    (state) => state.applyRunnerSettings,
  );

  const [budgets, setBudgets] = useState<ExecutionBudgets>(settings.budgets);
  const [longRun, setLongRun] = useState(false);
  const [finiteBudgets, setFiniteBudgets] = useState<ExecutionBudgets>({
    ...STANDARD_BUDGETS,
  });
  const [timeoutSeconds, setTimeoutSeconds] = useState(60);
  const [retries, setRetries] = useState(2);
  const [speed, setSpeed] = useState(settings.animationSpeed);
  const [labels, setLabels] = useState(settings.showStickerLabels);
  const [viewerMode, setViewerMode] = useState(settings.viewerMode);
  const [difficulty, setDifficulty] = useState(settings.defaultDifficulty);
  const [llmProvider, setLlmProvider] = useState<LlmProviderId>(
    settings.llmProvider,
  );
  const [llmConfigs, setLlmConfigs] = useState(() =>
    withLlmDefaults(settings.llmProviderConfigs),
  );

  useEffect(() => {
    if (!open) return;
    const currentBudgets = session?.settings.budgets ?? settings.budgets;
    const longRunNow = budgetsAreLongRun(currentBudgets);
    setBudgets(currentBudgets);
    setLongRun(longRunNow);
    setFiniteBudgets(
      longRunNow ? { ...STANDARD_BUDGETS } : currentBudgets,
    );
    setTimeoutSeconds(
      Math.round((session?.settings.requestTimeoutMs ?? settings.requestTimeoutMs) / 1000),
    );
    setRetries(session?.settings.maxRetries ?? settings.maxRetries);
    setSpeed(settings.animationSpeed);
    setLabels(settings.showStickerLabels);
    setViewerMode(settings.viewerMode);
    setDifficulty(settings.defaultDifficulty);
    setLlmProvider(settings.llmProvider);
    setLlmConfigs(withLlmDefaults(settings.llmProviderConfigs));
  }, [open, session, settings]);

  const running = busy || session?.status === "RUNNING";

  const apply = async () => {
    settings.setAnimationSpeed(speed);
    settings.setShowStickerLabels(labels);
    settings.setViewerMode(viewerMode);
    settings.setDefaultDifficulty(difficulty);
    settings.setLlmProvider(llmProvider);
    (Object.keys(llmConfigs) as LlmProviderId[]).forEach((id) => {
      const cfg = llmConfigs[id];
      settings.setLlmProviderConfig(id, {
        baseUrl: normalizeBaseUrl(cfg.baseUrl),
        model: cfg.model.trim(),
      });
    });
    useApiKeyStore.getState().setActiveSlot(
      settings.solverProvider === "llm" ? llmProvider : "subq",
    );
    await applyBudgets(budgets);
    await applyRunnerSettings({
      requestTimeoutMs: Math.max(5, timeoutSeconds) * 1000,
      maxRetries: retries,
    });
    toast.success(
      running
        ? "Saved. Budget changes apply to the next run while the solver is running."
        : "Settings applied.",
    );
    close();
  };

  const updateBudget = (patch: Partial<ExecutionBudgets>) =>
    setBudgets((current) => ({ ...current, ...patch }));

  const toggleLongRun = (next: boolean) => {
    if (next) {
      if (!longRun) setFiniteBudgets(budgets);
      setBudgets({ ...LONG_RUN_BUDGETS });
    } else {
      setBudgets(finiteBudgets);
    }
    setLongRun(next);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="size-4 text-primary-ink" />
            Settings
          </DialogTitle>
          <DialogDescription>
            Execution budgets, network behavior and viewer preferences.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-2">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Benchmark setup
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <Label className="text-[11px] text-muted-foreground">
                  Default difficulty
                </Label>
                <Select
                  value={String(difficulty)}
                  onValueChange={(value) => setDifficulty(Number(value))}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIFFICULTY_OPTIONS.map((option) => (
                      <SelectItem key={option} value={String(option)}>
                        {option} move{option === 1 ? "" : "s"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-[11px] text-muted-foreground">
                  Animation speed · {speed.toFixed(2)}×
                </Label>
                <Slider
                  value={[speed]}
                  min={0.25}
                  max={4}
                  step={0.25}
                  onValueChange={([value]) => setSpeed(value ?? 1)}
                  className="py-2"
                />
              </div>
            </div>
          </section>

          <Separator />

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                Execution budgets
              </h3>
              {running && (
                <span className="font-mono text-[10px] text-warning">
                  Solver running · changes apply next run
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 border border-border bg-muted/30 px-2.5 py-2">
              <div>
                <p className="text-xs">1,000 step allowance</p>
                <p className="text-[11px] text-muted-foreground">
                  Up to 1,000 moves and requests. Time, tokens and cost are
                  uncapped.
                </p>
              </div>
              <Switch
                checked={longRun}
                onCheckedChange={toggleLongRun}
                aria-label="1,000 step allowance"
              />
            </div>
            {longRun ? (
              <p className="border border-[#e8d06f]/40 bg-[#e8d06f]/5 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-warning">
                The run can make up to 1,000 decisions. Real API charges keep
                accumulating until you press Stop, and the request will
                eventually hit the model context window.
              </p>
            ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <NumberField
                id="budget-moves"
                label="Max executed moves"
                value={budgets.maxMoves}
                min={1}
                onChange={(value) => updateBudget({ maxMoves: Math.max(1, value) })}
              />
              <NumberField
                id="budget-requests"
                label="Max API requests"
                value={budgets.maxRequests}
                min={1}
                onChange={(value) => updateBudget({ maxRequests: Math.max(1, value) })}
              />
              <NumberField
                id="budget-time"
                label="Max elapsed time"
                value={Math.round(budgets.maxTimeMs / 60000)}
                min={1}
                suffix="min"
                onChange={(value) =>
                  updateBudget({ maxTimeMs: Math.max(1, value) * 60000 })
                }
              />
              <NumberField
                id="budget-tokens"
                label="Max input tokens"
                value={budgets.maxInputTokens}
                min={1000}
                step={1000}
                onChange={(value) =>
                  updateBudget({ maxInputTokens: Math.max(1000, value) })
                }
              />
              <NumberField
                id="budget-cost"
                label="Max estimated cost"
                value={budgets.maxCostUsd}
                min={0.01}
                step={0.01}
                suffix="USD"
                onChange={(value) =>
                  updateBudget({ maxCostUsd: Math.max(0.01, value) })
                }
              />
            </div>
            )}
          </section>

          <Separator />

          <section className="flex flex-col gap-3">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              LLM provider
            </h3>
            <p className="-mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Applies to the LLM (agent) solver only. Snap mode always uses
              the SubQ Decisions API. Base URL and model are editable and
              saved per provider; the API key stays in memory only.
            </p>
            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">
                Provider
              </Label>
              <Select
                value={llmProvider}
                onValueChange={(value) => {
                  const next = value as LlmProviderId;
                  setLlmProvider(next);
                  useApiKeyStore.getState().setActiveSlot(
                    settings.solverProvider === "llm" ? next : "subq",
                  );
                }}
                disabled={running}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.values(LLM_PROVIDER_PRESETS) as (typeof LLM_PROVIDER_PRESETS)[LlmProviderId][]).map(
                    (preset) => (
                      <SelectItem key={preset.id} value={preset.id}>
                        {preset.label}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                {LLM_PROVIDER_PRESETS[llmProvider].description}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor="llm-base-url"
                  className="text-[11px] text-muted-foreground"
                >
                  Base URL
                </Label>
                <Input
                  id="llm-base-url"
                  value={llmConfigs[llmProvider].baseUrl}
                  onChange={(event) =>
                    setLlmConfigs((current) => ({
                      ...current,
                      [llmProvider]: {
                        ...current[llmProvider],
                        baseUrl: event.target.value,
                      },
                    }))
                  }
                  disabled={running}
                  placeholder={LLM_PROVIDER_PRESETS[llmProvider].defaultBaseUrl}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor="llm-model"
                  className="text-[11px] text-muted-foreground"
                >
                  Model
                </Label>
                <Input
                  id="llm-model"
                  value={llmConfigs[llmProvider].model}
                  onChange={(event) =>
                    setLlmConfigs((current) => ({
                      ...current,
                      [llmProvider]: {
                        ...current[llmProvider],
                        model: event.target.value,
                      },
                    }))
                  }
                  disabled={running}
                  placeholder={LLM_PROVIDER_PRESETS[llmProvider].defaultModel}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>
          </section>

          <Separator />

          <section className="flex flex-col gap-2">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Network
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                id="request-timeout"
                label="Request timeout"
                value={timeoutSeconds}
                min={5}
                suffix="sec"
                onChange={setTimeoutSeconds}
              />
              <NumberField
                id="max-retries"
                label="Bounded retries"
                value={retries}
                min={0}
                onChange={setRetries}
              />
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Only transient failures (rate limits, overload, network errors)
              are retried with exponential backoff. Every HTTP attempt is
              counted. A model choice is never retried because it looks
              undesirable.
            </p>
          </section>

          <Separator />

          <section className="flex flex-col gap-3">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Viewer
            </h3>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs">Sticker labels</p>
                <p className="text-[11px] text-muted-foreground">
                  Show face letters on the 2D net.
                </p>
              </div>
              <Switch checked={labels} onCheckedChange={setLabels} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs">Default viewer</p>
                <p className="text-[11px] text-muted-foreground">
                  3D is lazy-loaded; 2D is a pure facelet net.
                </p>
              </div>
              <div className="flex border border-border">
                {(["3d", "2d"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setViewerMode(mode)}
                    className={cn(
                      "h-7 px-2.5 font-mono text-[10px] uppercase",
                      viewerMode === mode
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-accent",
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            <div className="border border-border bg-muted/30 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-muted-foreground">
              Pricing snapshot · ${DEFAULT_PRICING.inputPerMillionTokens.toFixed(2)} per 1M
              input tokens · output free · captured {DEFAULT_PRICING.capturedAt} ·{" "}
              <a
                href={DEFAULT_PRICING.source}
                target="_blank"
                rel="noreferrer"
                className="text-primary-ink underline-offset-2 hover:underline"
              >
                subq.ai/snap
              </a>
            </div>
          </section>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void apply()}>
            Apply settings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
