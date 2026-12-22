import { Tooltip } from "@base-ui/react/tooltip";
import type { ChatGPTUsage, ChatGPTUsageWindow, Provider } from "../api";

function usageWindowLabel(seconds?: number | null) {
  if (!seconds || seconds <= 0) return "Usage window";
  const minutes = Math.round(seconds / 60);
  if (minutes % 1440 === 0) return `${minutes / 1440}-day window`;
  if (minutes % 60 === 0) return `${minutes / 60}-hour window`;
  return `${minutes}-minute window`;
}

function resetLabel(window: ChatGPTUsageWindow) {
  if (typeof window.reset_after_seconds === "number") {
    const seconds = Math.max(0, Math.floor(window.reset_after_seconds));
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (days) return `Resets in ${days}d ${hours}h`;
    if (hours) return `Resets in ${hours}h ${minutes}m`;
    return `Resets in ${Math.max(1, minutes)}m`;
  }
  if (typeof window.reset_at === "number") {
    return `Resets at ${new Date(window.reset_at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  }
  return "Reset time unavailable";
}

export default function UsageIndicator({
  usage,
  providers,
  loading,
  error,
  onClick,
}: {
  usage: ChatGPTUsage | null;
  providers: Provider[];
  loading: boolean;
  error: string;
  onClick: () => void;
}) {
  const windows = [
    usage?.rate_limit?.primary_window ? { label: usageWindowLabel(usage.rate_limit.primary_window.limit_window_seconds), value: usage.rate_limit.primary_window } : null,
    usage?.rate_limit?.secondary_window ? { label: usageWindowLabel(usage.rate_limit.secondary_window.limit_window_seconds), value: usage.rate_limit.secondary_window } : null,
  ].filter((item): item is { label: string; value: ChatGPTUsageWindow } => item !== null);
  const primaryUsed = typeof windows[0]?.value.used_percent === "number"
    ? Math.max(0, Math.min(100, windows[0].value.used_percent))
    : null;
  const circumference = 2 * Math.PI * 8;
  const ringColor = primaryUsed !== null && primaryUsed >= 90
    ? "text-destructive"
    : primaryUsed !== null && primaryUsed >= 70
      ? "text-amber-500"
      : "text-primary";
  const apiKeyProviders = providers.filter((provider) => provider.auth_mode !== "chatgpt" && provider.has_key);
  const chatGPTStatus = loading && !usage
    ? "Checking…"
    : error && !usage
      ? "Unavailable"
      : !usage?.connected
        ? "Not connected"
        : windows.length === 0
          ? "No usage data"
          : error
            ? "Refresh failed"
            : "Available";

  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        type="button"
        onClick={onClick}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        aria-label="Open usage details"
      >
        <span className="size-5" aria-hidden="true">
          <svg viewBox="0 0 20 20" className="size-full -rotate-90">
            <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-muted-foreground/35" />
            {primaryUsed !== null && (
              <circle
                cx="10"
                cy="10"
                r="8"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - primaryUsed / 100)}
                className={`${ringColor} transition-[stroke-dashoffset] duration-500`}
              />
            )}
          </svg>
        </span>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom" align="end" sideOffset={8} className="z-[120]">
          <Tooltip.Popup className="w-64 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl outline-none">
            <div className="text-sm font-medium">Model usage</div>
            <div className="mt-2 max-h-[min(60vh,24rem)] space-y-2 overflow-y-auto">
              <section className="border-t border-border/70 pt-2">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium">ChatGPT</span>
                  <span className="text-muted-foreground">{chatGPTStatus}</span>
                </div>
                {windows.length > 0 && (
                  <div className="mt-2 space-y-1.5 pl-2">
                    {windows.map(({ label, value }, index) => {
                      const used = typeof value.used_percent === "number"
                        ? Math.max(0, Math.min(100, Math.round(value.used_percent)))
                        : null;
                      return (
                        <div key={`${label}-${index}`} className="text-xs">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-muted-foreground">{label}</span>
                            <span className="font-medium tabular-nums">{used === null ? "Unavailable" : `${used}% used · ${100 - used}% left`}</span>
                          </div>
                          <div className="mt-0.5 text-muted-foreground">{resetLabel(value)}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
              {apiKeyProviders.map((provider) => (
                <div key={provider.id} className="flex items-center justify-between gap-3 border-t border-border/70 pt-2 text-xs">
                  <span className="min-w-0 truncate font-medium">{provider.name}</span>
                  <span className="shrink-0 text-muted-foreground">Not available</span>
                </div>
              ))}
              {apiKeyProviders.length === 0 && (
                <p className="border-t border-border/70 pt-2 text-xs text-muted-foreground">
                  No other providers are connected.
                </p>
              )}
            </div>
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
