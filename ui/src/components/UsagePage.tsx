import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Clock3, RefreshCw, Server } from "@/components/ui/icons";
import { type ChatGPTUsage, type ChatGPTUsageWindow, type Provider } from "../api";

function planLabel(value?: string | null) {
  if (!value) return "ChatGPT plan";
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function windowLabel(seconds?: number | null) {
  if (!seconds || seconds <= 0) return "Usage window";
  const minutes = Math.round(seconds / 60);
  if (minutes % 1440 === 0) return `${minutes / 1440}-day window`;
  if (minutes % 60 === 0) return `${minutes / 60}-hour window`;
  return `${minutes}-minute window`;
}

function durationLabel(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${Math.max(1, minutes)}m`;
}

function resetLabel(window: ChatGPTUsageWindow) {
  if (typeof window.reset_after_seconds === "number") {
    return `Resets in ${durationLabel(window.reset_after_seconds)}`;
  }
  if (typeof window.reset_at === "number") {
    return `Resets at ${new Date(window.reset_at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  }
  return "Reset time unavailable";
}

function UsageRing({ label, value }: { label: string; value: ChatGPTUsageWindow }) {
  const used = typeof value.used_percent === "number"
    ? Math.max(0, Math.min(100, Math.round(value.used_percent)))
    : null;
  const remaining = used === null ? null : 100 - used;
  const circumference = 2 * Math.PI * 27;
  const offset = used === null ? circumference : circumference * (1 - used / 100);
  const ringColor = used !== null && used >= 90
    ? "text-destructive"
    : used !== null && used >= 70
      ? "text-amber-500"
      : "text-primary";

  return (
    <div className="flex min-w-0 items-center gap-4 rounded-xl border border-border bg-card p-4">
      <div className="relative size-16 shrink-0" role="img" aria-label={`${label}: ${used === null ? "usage unavailable" : `${used}% used, ${remaining}% remaining`}`}>
        <svg viewBox="0 0 64 64" className="size-full -rotate-90" aria-hidden="true">
          <circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeWidth="5" className="text-muted/70" />
          {used !== null && (
            <circle
              cx="32"
              cy="32"
              r="27"
              fill="none"
              stroke="currentColor"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              className={`${ringColor} transition-[stroke-dashoffset] duration-500`}
            />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums">
          {used === null ? "—" : `${used}%`}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{label}</div>
        <div className="mt-1 text-sm text-muted-foreground">
          {remaining === null ? "Remaining limit unavailable" : `${remaining}% remaining`}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock3 className="size-3.5 shrink-0" />
          <span>{resetLabel(value)}</span>
        </div>
      </div>
    </div>
  );
}

function UsageUnavailableCard({ provider }: { provider: Provider }) {
  return (
    <div className="flex min-w-0 items-center gap-4 rounded-xl border border-border bg-card p-4">
      <div
        className="relative size-16 shrink-0"
        role="img"
        aria-label={`${provider.name}: account usage not reported to CrewBot`}
      >
        <svg viewBox="0 0 64 64" className="size-full -rotate-90" aria-hidden="true">
          <circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeWidth="5" className="text-muted/70" />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-muted-foreground" aria-hidden="true">
          —
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 truncate text-sm font-medium">{provider.name}</h3>
          <Badge variant="secondary">Usage not reported</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          CrewBot does not receive usage limits for this provider.
        </p>
      </div>
    </div>
  );
}

function usageWindow(value: unknown): ChatGPTUsageWindow | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const usedPercent = typeof record.used_percent === "number"
    ? record.used_percent
    : typeof record.remaining_percent === "number"
      ? 100 - record.remaining_percent
      : null;
  if (usedPercent === null) return null;
  const seconds = typeof record.limit_window_seconds === "number"
    ? record.limit_window_seconds
    : typeof record.window_minutes === "number"
      ? record.window_minutes * 60
      : undefined;
  return {
    ...record,
    used_percent: usedPercent,
    ...(seconds === undefined ? {} : { limit_window_seconds: seconds }),
  } as ChatGPTUsageWindow;
}

function extraRateLimitWindow(value: Record<string, unknown>): ChatGPTUsageWindow | null {
  return usageWindow(value.rate_limit) || usageWindow(value.details) || usageWindow(value);
}

function formatAmount(value: unknown, unit: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "string" && value.toLowerCase() === "unlimited") return "Unlimited";
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount)) return typeof value === "string" ? value : null;
  const formatted = amount.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return unit === "usd" ? `$${formatted}` : `${formatted} credits`;
}

export default function UsagePage({
  providers,
  onOpenProviders,
  usage,
  loading,
  refreshing,
  error,
  onRefresh,
}: {
  providers: Provider[];
  onOpenProviders: () => void;
  usage: ChatGPTUsage | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const rateLimit = usage?.rate_limit;
  const windows = [
    rateLimit?.primary_window ? { label: windowLabel(rateLimit.primary_window.limit_window_seconds), value: rateLimit.primary_window } : null,
    rateLimit?.secondary_window ? { label: windowLabel(rateLimit.secondary_window.limit_window_seconds), value: rateLimit.secondary_window } : null,
  ].filter((item): item is { label: string; value: ChatGPTUsageWindow } => item !== null);
  const extras = (usage?.additional_rate_limits || []).flatMap((item, index) => {
    const window = extraRateLimitWindow(item);
    if (!window) return [];
    const label = [item.limit_name, item.metered_feature].find((part) => typeof part === "string" && part.length > 0);
    return [{ label: typeof label === "string" ? label.replace(/[_-]+/g, " ") : `Additional limit ${index + 1}`, value: window }];
  });
  const spendControl = usage?.spend_control || {};
  const individualLimit = spendControl.individual_limit && typeof spendControl.individual_limit === "object"
    ? spendControl.individual_limit as Record<string, unknown>
    : null;
  const hasIndividualLimitData = Boolean(individualLimit && (
    [individualLimit.used, individualLimit.limit, individualLimit.remaining]
      .some((value) => formatAmount(value, individualLimit.unit) !== null)
    || typeof individualLimit.reset_after_seconds === "number"
    || typeof individualLimit.reset_at === "number"
  ));
  const spendWindow = hasIndividualLimitData && individualLimit ? usageWindow(individualLimit) : null;
  const credits = usage?.credits || {};
  const resetCredits = usage?.rate_limit_reset_credits || {};
  const checkedAt = usage?.checked_at
    ? new Date(usage.checked_at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : null;
  const apiKeyProviders = providers.filter((provider) => provider.auth_mode !== "chatgpt" && provider.has_key);
  const visibleError = /codex|app server/i.test(error)
    ? "CrewBot could not read plan limits from the local account session. Check that the account is signed in for usage access, then try again."
    : error;

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-5 md:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Usage</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Check current plan limits, remaining usage, and reset times.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </header>

        {loading && !usage ? (
          <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground" role="status">
            Checking account usage…
          </div>
        ) : error && !usage ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5">
            <p className="text-sm font-medium">Usage check failed</p>
            <p className="mt-1 text-sm text-muted-foreground">{visibleError}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={onRefresh}>
                Try again
              </Button>
              <Button variant="ghost" size="sm" onClick={onOpenProviders}>
                Open Providers &amp; Agents
              </Button>
            </div>
          </div>
        ) : !usage?.connected ? (
          <div className="rounded-xl border border-border bg-card p-6">
            <div className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Server className="size-5" />
            </div>
            <h2 className="mt-4 text-base font-semibold">Connect a ChatGPT account</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              CrewBot shows the plan limits available from your linked ChatGPT account. This connection is separate from the API-key providers used by Agents.
            </p>
            <Button size="sm" className="mt-4" onClick={onOpenProviders}>Open Providers &amp; Agents</Button>
          </div>
        ) : (
          <>
            <section className="rounded-xl border border-border bg-card p-4 md:p-5" aria-label="Connected usage account">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Server className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">ChatGPT plan</h2>
                  <p className="text-sm text-muted-foreground">Live limits from your linked account</p>
                </div>
                <Badge variant="secondary">{planLabel(usage.plan_type)}</Badge>
                {checkedAt && <span className="text-xs text-muted-foreground">Checked {checkedAt}</span>}
              </div>
              {error && <p className="mt-3 text-sm text-destructive">Refresh failed: {visibleError}</p>}
            </section>

            {windows.length > 0 || extras.length > 0 || spendWindow ? (
              <section className="space-y-3" aria-label="Usage limits">
                <h2 className="text-sm font-semibold">Usage limits</h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {[
                    ...windows,
                    ...extras,
                    ...(spendWindow ? [{ label: "Usage budget", value: spendWindow }] : []),
                  ].map(({ label, value }, index) => (
                    <UsageRing key={`${label}-${index}`} label={label} value={value} />
                  ))}
                </div>
              </section>
            ) : (
              <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
                Your account did not return any usage windows.
              </div>
            )}

            {(hasIndividualLimitData || credits.has_credits === true || typeof resetCredits.available_count === "number") && (
              <section className="grid gap-3 md:grid-cols-2" aria-label="Usage details">
                {hasIndividualLimitData && individualLimit && (
                  <div className="rounded-xl border border-border bg-card p-4">
                    <h2 className="text-sm font-semibold">Usage budget</h2>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <div className="text-xs text-muted-foreground">Used</div>
                        <div className="mt-1 font-medium">{formatAmount(individualLimit.used, individualLimit.unit) || "Unavailable"}</div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">Limit</div>
                        <div className="mt-1 font-medium">{formatAmount(individualLimit.limit, individualLimit.unit) || "Unavailable"}</div>
                      </div>
                      {individualLimit.remaining !== undefined && (
                        <div>
                          <div className="text-xs text-muted-foreground">Remaining</div>
                          <div className="mt-1 font-medium">{formatAmount(individualLimit.remaining, individualLimit.unit) || "Unavailable"}</div>
                        </div>
                      )}
                      <div className="flex items-end text-xs text-muted-foreground">
                        {typeof individualLimit.reset_after_seconds === "number"
                          ? `Resets in ${durationLabel(individualLimit.reset_after_seconds)}`
                          : typeof individualLimit.reset_at === "number"
                            ? `Resets ${new Date(individualLimit.reset_at * 1000).toLocaleDateString()}`
                            : "Reset time unavailable"}
                      </div>
                    </div>
                  </div>
                )}
                {credits.has_credits === true && (
                  <div className="rounded-xl border border-border bg-card p-4">
                    <h2 className="text-sm font-semibold">Credits</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {credits.unlimited === true
                        ? "Unlimited credits"
                        : formatAmount(credits.balance, "credit")
                          ? `${formatAmount(credits.balance, "credit")} available`
                          : "Credit balance not reported"}
                    </p>
                  </div>
                )}
                {typeof resetCredits.available_count === "number" && (
                  <div className="rounded-xl border border-border bg-card p-4">
                    <h2 className="text-sm font-semibold">Available reset credits</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {resetCredits.available_count} available
                    </p>
                  </div>
                )}
              </section>
            )}

            {usage.ordinary_usage_allowed === false && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
                The account reports that ordinary usage is currently unavailable.
              </div>
            )}

            <section className="rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">About these numbers</p>
              <p className="mt-1">
                The linked ChatGPT plan reports quota windows. CrewBot does not receive comparable usage or billing data from the other API-key providers, so their usage is marked unavailable.
              </p>
            </section>
          </>
        )}

        <section className="space-y-3" aria-label="API-key provider usage">
          <div>
            <h2 className="text-sm font-semibold">Other providers</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Usage limits depend on each provider. CrewBot does not currently receive quota data for these connections.
            </p>
          </div>
          {apiKeyProviders.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {apiKeyProviders.map((provider) => (
                <UsageUnavailableCard key={provider.id} provider={provider} />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              No other providers are connected.
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
