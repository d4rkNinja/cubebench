import { lazy, Suspense, useEffect } from "react";
import { AppHeader } from "@/components/layout/AppHeader";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useSessionStore } from "@/stores/session-store";
import { useSettingsStore } from "@/stores/settings-store";
import { PlaygroundPage } from "@/features/playground/PlaygroundPage";
import { ApiKeyDialog } from "@/features/settings/ApiKeyDialog";
import { SettingsDialog } from "@/features/settings/SettingsDialog";
import { useHashRoute } from "./routes";

const ResultsPage = lazy(() =>
  import("@/features/results/ResultsPage").then((module) => ({
    default: module.ResultsPage,
  })),
);
const MethodologyPage = lazy(() =>
  import("@/features/settings/MethodologyPage").then((module) => ({
    default: module.MethodologyPage,
  })),
);

export function App() {
  const theme = useSettingsStore((state) => state.theme);
  const initialize = useSessionStore((state) => state.initialize);
  const [route, navigate] = useHashRoute();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.classList.toggle("light", theme === "light");
    root.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-svh bg-background text-foreground">
        <AppHeader route={route} navigate={navigate} />
        <main className="mx-auto w-full max-w-[1600px] px-3 pb-16 pt-4 sm:px-5">
          <Suspense
            fallback={
              <p className="py-16 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                Loading…
              </p>
            }
          >
            {route === "playground" && <PlaygroundPage />}
            {route === "results" && <ResultsPage />}
            {route === "methodology" && <MethodologyPage />}
          </Suspense>
        </main>
        <footer className="border-t border-border px-3 py-3 sm:px-5">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[9px] tracking-[0.12em] text-muted-foreground">
            <span>made by d4rkninja</span>
            <a
              href="https://x.com/th3d4rkninja"
              target="_blank"
              rel="noreferrer noopener"
              className="text-primary-ink underline-offset-2 hover:underline"
            >
              @th3d4rkninja
            </a>
            <a
              href="https://d4rkninja.devprofile.info"
              target="_blank"
              rel="noreferrer noopener"
              className="underline-offset-2 hover:underline"
            >
              d4rkninja.devprofile.info
            </a>
          </div>
        </footer>
        <ApiKeyDialog />
        <SettingsDialog />
        <Toaster position="bottom-right" />
      </div>
    </TooltipProvider>
  );
}
