import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { LoaderCircle, MonitorUp, MousePointer2, Square, X } from "@/components/ui/icons";
import { Button } from "./ui/button";
import type { ScreenSessionController } from "../hooks/useScreenSession";

type AgentCursorPreview = {
  x: number | null;
  y: number | null;
  state: string;
  bounds: { x: number; y: number; width: number; height: number };
};

export default function ScreenSessionControl({
  controller,
  canShare,
  compact = false,
  disabled = false,
}: {
  controller: ScreenSessionController;
  canShare: boolean;
  compact?: boolean;
  disabled?: boolean;
}) {
  const { capabilities, targets, selectedTargetId, setSelectedTargetId, session, frame, busy, error, running, start, stop } = controller;
  const [desktopControlRequested, setDesktopControlRequested] = useState(false);
  const [agentCursor, setAgentCursor] = useState<AgentCursorPreview | null>(null);
  const unavailable = capabilities !== null && !capabilities.supported;
  const buttonDisabled = disabled || busy || !capabilities?.supported || (!running && !canShare);

  useEffect(() => {
    if (!running || session?.desktop_control_enabled !== true) {
      setAgentCursor(null);
      return;
    }
    let expiredTimer: number | undefined;
    let unlisten: (() => void) | undefined;
    let active = true;
    void listen<AgentCursorPreview>("loom-agent-cursor-preview", (event) => {
      if (!active) return;
      const update = event.payload;
      setAgentCursor((previous) => ({
        x: update.x ?? previous?.x ?? null,
        y: update.y ?? previous?.y ?? null,
        state: update.state,
        bounds: update.bounds,
      }));
      if (expiredTimer !== undefined) window.clearTimeout(expiredTimer);
      expiredTimer = window.setTimeout(() => setAgentCursor(null), 2400);
    }).then((stopListening) => {
      if (active) unlisten = stopListening;
      else stopListening();
    }).catch(() => {});
    return () => {
      active = false;
      if (expiredTimer !== undefined) window.clearTimeout(expiredTimer);
      unlisten?.();
    };
  }, [running, session?.desktop_control_enabled]);

  const cursorPosition = agentCursor && frame && agentCursor.x !== null && agentCursor.y !== null
    ? {
      left: `${Math.min(100, Math.max(0, ((agentCursor.x - agentCursor.bounds.x) / Math.max(1, agentCursor.bounds.width)) * 100))}%`,
      top: `${Math.min(100, Math.max(0, ((agentCursor.y - agentCursor.bounds.y) / Math.max(1, agentCursor.bounds.height)) * 100))}%`,
    }
    : null;

  return (
    <div className={`flex min-w-0 items-center gap-2 ${compact ? "text-[11px]" : "text-xs"}`}>
      <Button
        type="button"
        variant={running ? "secondary" : "outline"}
        size="sm"
        className="h-8 shrink-0 gap-1.5"
        disabled={buttonDisabled}
        onClick={() => void (running ? stop() : start(undefined, desktopControlRequested))}
        aria-pressed={running}
        title={running ? "Stop the active screen session" : "Start a user-approved local screen session"}
      >
        {busy ? <LoaderCircle className="animate-spin" /> : running ? <Square /> : <MonitorUp />}
        {session?.state === "stopping" ? "Retry stop" : running ? "Stop screen" : "Share screen"}
      </Button>

      {targets.length > 1 && !running && (
        <select
          aria-label="Choose a screen or window"
          className="h-8 min-w-24 max-w-40 rounded-md border border-input bg-background px-2 text-xs"
          value={selectedTargetId}
          onChange={(event) => setSelectedTargetId(event.target.value)}
          disabled={busy || disabled}
        >
          {targets.map((target) => (
            <option key={target.id} value={target.id}>{target.kind === "display" ? "Screen" : "Window"}: {target.title || target.id}</option>
          ))}
        </select>
      )}

      {capabilities?.desktop_control && (
        <label className="flex shrink-0 items-center gap-1.5 text-muted-foreground" title="The selected team lead can use desktop input for this session. Other Agents stay read-only.">
          <input
            type="checkbox"
            checked={running ? session?.desktop_control_enabled === true : desktopControlRequested}
            onChange={(event) => setDesktopControlRequested(event.target.checked)}
            disabled={disabled || busy || running}
            className="accent-primary"
          />
          <MousePointer2 className="size-3.5" />
          <span>{running ? (session?.desktop_control_enabled ? "Lead can control" : "Read-only") : "Allow lead control"}</span>
        </label>
      )}

      {running && (
        <span className="flex min-w-0 items-center gap-2 text-muted-foreground" role="status" aria-live="polite">
          {frame ? (
            <span className="loom-screen-frame-preview">
              <img className="h-[54px] w-24 shrink-0 rounded-[10px] border border-border object-cover" src={frame.data_url} alt="Latest local screen preview; the animated pointer marks the agent's target" />
              {cursorPosition && agentCursor && (
                <span
                  aria-hidden="true"
                  className={`loom-screen-agent-cursor loom-screen-agent-cursor--${agentCursor.state}`}
                  style={cursorPosition}
                >
                  <span />
                </span>
              )}
            </span>
          ) : null}
          <span className="min-w-0 truncate">
            {session?.error ? session.error : session?.state === "starting" ? frame ? "Frame ready; OS control is waiting for input permission." : "Waiting for the system capture or input permission… Text can be sent without a frame." : session?.state === "stopping" ? "The stop request is still running. You can retry it if GNOME keeps showing the sharing indicator." : frame ? "Sent only with your message. Each image-enabled Agent's provider processes its own copy." : "Waiting for the first frame…"}
          </span>
        </span>
      )}

      {unavailable && <span className="min-w-0 text-muted-foreground">Screen sharing is unavailable in this session.</span>}
      {!running && !canShare && !unavailable && <span className="min-w-0 text-muted-foreground">Enable image input for at least one selected Agent first.</span>}
      {capabilities?.system_picker && !running && <span className="min-w-0 text-muted-foreground">Linux asks you to choose a source in the system dialog.</span>}
      {error && (
        <span className="flex min-w-0 items-center gap-1 text-destructive" role="alert">
          <span className="truncate">{error}</span>
          {session && (session.state === "error" || session.state === "stopped") && (
            <button type="button" onClick={() => void stop()} aria-label="Dismiss screen session message" title="Dismiss">
              <X className="size-3.5" />
            </button>
          )}
        </span>
      )}
    </div>
  );
}
