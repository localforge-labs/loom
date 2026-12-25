import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, Globe2, Laptop, Loader2, RotateCw, X } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BrowserTabState } from "../api";

type BrowserTabProps = {
  state: BrowserTabState;
  desktop: boolean;
  onNavigate: (url: string) => Promise<void>;
  onHistory: (action: "back" | "forward" | "reload") => Promise<void>;
  onOpenExternal: (url: string) => Promise<void>;
  onClose: () => Promise<void>;
  onLayout: (bounds: { visible: boolean; x: number; y: number; width: number; height: number; focus?: boolean }) => Promise<void>;
  onHide: () => Promise<void>;
  onLeave: () => void;
};

export default function BrowserTab({
  state,
  desktop,
  onNavigate,
  onHistory,
  onOpenExternal,
  onClose,
  onLayout,
  onHide,
  onLeave,
}: BrowserTabProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const firstFocusRef = useRef(true);
  const [address, setAddress] = useState(state.url);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setAddress(state.url);
    if (state.error) setError(state.error);
  }, [state.url, state.error]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !desktop) return;

    const measure = () => {
      if (!state.open) {
        void onHide();
        return;
      }
      const bounds = viewport.getBoundingClientRect();
      void onLayout({
        visible: true,
        x: bounds.left,
        y: bounds.top,
        width: bounds.width,
        height: bounds.height,
        focus: firstFocusRef.current,
      }).catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)));
      firstFocusRef.current = false;
    };

    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(viewport);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      void onHide();
      firstFocusRef.current = true;
    };
  }, [desktop, onHide, onLayout, state.open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = address.trim();
    if (!value) {
      setError("Enter a website address.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onNavigate(value);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <main className="crewbot-page-transition relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background">
      <div className="flex min-h-12 shrink-0 items-center gap-1.5 border-b border-border px-2">
        <Button variant="ghost" size="icon-sm" disabled={!state.open} onClick={() => void run(() => onHistory("back"))} title="Back" aria-label="Back">
          <ArrowLeft />
        </Button>
        <Button variant="ghost" size="icon-sm" disabled={!state.open} onClick={() => void run(() => onHistory("forward"))} title="Forward" aria-label="Forward">
          <ArrowRight />
        </Button>
        <Button variant="ghost" size="icon-sm" disabled={!state.open} onClick={() => void run(() => onHistory("reload"))} title="Reload" aria-label="Reload">
          {state.loading ? <Loader2 className="animate-spin" /> : <RotateCw />}
        </Button>
        <form onSubmit={(event) => void submit(event)} className="flex min-w-0 flex-1 items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Globe2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Enter a website or localhost address"
              aria-label="Browser address"
              autoComplete="url"
              className="h-9 pl-9"
            />
          </div>
          <Button size="sm" type="submit" disabled={busy || !desktop}>
            {busy ? <Loader2 className="animate-spin" /> : state.open ? "Go" : "Open"}
          </Button>
        </form>
        {state.open && state.local_preview && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
            title="This page is served from this computer"
          >
            <Laptop className="size-3" /> Local preview
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!state.open || !state.url}
          onClick={() => void run(() => onOpenExternal(state.url))}
          title="Open in default browser"
          aria-label="Open in default browser"
        >
          <ExternalLink />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onLeave} title="Return to CrewBot" aria-label="Return to CrewBot">
          <X />
        </Button>
      </div>
      {error && <div role="alert" className="shrink-0 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">{error}</div>}
      {!desktop && (
        <div className="shrink-0 border-b border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
          CrewBot Browser is available in the CrewBot desktop app.
        </div>
      )}
      <div ref={viewportRef} className="relative min-h-0 flex-1 bg-background">
        {!state.open && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
            <div className="grid size-12 place-items-center rounded-2xl border border-border bg-muted/50 text-muted-foreground">
              <Globe2 className="size-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-medium">CrewBot Browser</h2>
              <p className="max-w-sm text-sm text-muted-foreground">Open a public website here. Your chat stays in its own tab.</p>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
