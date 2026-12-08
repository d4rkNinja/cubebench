import {
  Moon,
  Settings2,
  Sun,
  Wifi,
  WifiOff,
  Loader2,
  TriangleAlert,
  KeyRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useApiKeyStore } from "@/stores/api-key-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import { cn } from "@/lib/utils";
import type { Route } from "@/app/routes";

const NAV: { route: Route; label: string }[] = [
  { route: "playground", label: "Playground" },
  { route: "results", label: "Results" },
  { route: "methodology", label: "Methodology" },
];

function CubeMark() {
  const colors = ["bg-primary", "bg-[#e36d65]", "bg-[#7bd4a4]", "bg-[#e8d06f]", "bg-[#e39a65]", "bg-[#6fa8e8]"];
  return (
    <div className="grid size-6 grid-cols-3 gap-px border border-border bg-border p-px" aria-hidden>
      {Array.from({ length: 9 }, (_, index) => (
        <span
          key={index}
          className={cn("block", colors[index % colors.length])}
        />
      ))}
    </div>
  );
}

function ApiStatusButton() {
  const status = useApiKeyStore((state) => state.status);
  const open = useUiStore((state) => state.openApiKeyDialog);

  const config = {
    connected: { label: "API connected", icon: Wifi, className: "text-primary-ink" },
    testing: { label: "Testing API", icon: Loader2, className: "text-muted-foreground" },
    error: { label: "API error", icon: TriangleAlert, className: "text-destructive" },
    untested: { label: "API key set", icon: KeyRound, className: "text-foreground" },
    disconnected: { label: "Connect API", icon: WifiOff, className: "text-muted-foreground" },
  }[status];
  const Icon = config.icon;

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={open}
      aria-label={config.label}
      className="gap-1.5 font-mono text-[11px]"
    >
      <Icon
        className={cn(
          "size-3.5",
          config.className,
          status === "testing" && "animate-spin",
        )}
      />
      <span className="hidden sm:inline">{config.label}</span>
    </Button>
  );
}

export function AppHeader({
  route,
  navigate,
}: {
  route: Route;
  navigate: (route: Route) => void;
}) {
  const theme = useSettingsStore((state) => state.theme);
  const toggleTheme = useSettingsStore((state) => state.toggleTheme);
  const openSettings = useUiStore((state) => state.openSettingsDialog);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-2 px-3 py-2 sm:px-5">
        <button
          type="button"
          onClick={() => navigate("playground")}
          className="flex items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <CubeMark />
          <span className="font-pixel text-lg leading-none tracking-tight">
            CubeBench
          </span>
        </button>

        <nav className="order-3 flex w-full items-center gap-1 sm:order-none sm:ml-4 sm:w-auto">
          {NAV.map((item) => (
            <Button
              key={item.route}
              variant="ghost"
              size="sm"
              onClick={() => navigate(item.route)}
              aria-current={route === item.route ? "page" : undefined}
              className={cn(
                "font-mono text-[11px] uppercase tracking-wider",
                route === item.route
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground",
              )}
            >
              {item.label}
            </Button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1.5">
          <ApiStatusButton />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={toggleTheme}
                aria-label="Toggle theme"
              >
                {theme === "dark" ? <Sun /> : <Moon />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Switch to {theme === "dark" ? "light" : "dark"} theme</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={openSettings}
                aria-label="Open settings"
              >
                <Settings2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Settings</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
