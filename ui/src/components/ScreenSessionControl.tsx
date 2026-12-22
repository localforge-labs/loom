import { LoaderCircle, MonitorUp, MousePointer2, Square, X } from "@/components/ui/icons";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";
import type { ScreenSessionController } from "../hooks/useScreenSession";

export default function ScreenSessionControl({
  controller,
  canShare,
  compact = false,
  disabled = false,
  showSessionButton = true,
  teamMode = false,
  desktopControlRequested = false,
  onDesktopControlRequestedChange,
  toggleOnly = false,
  controlId,
}: {
  controller: ScreenSessionController;
  canShare: boolean;
  compact?: boolean;
  disabled?: boolean;
  showSessionButton?: boolean;
  teamMode?: boolean;
  desktopControlRequested?: boolean;
  onDesktopControlRequestedChange?: (enabled: boolean) => void;
  toggleOnly?: boolean;
  controlId?: string;
}) {
  const { capabilities, targets, selectedTargetId, setSelectedTargetId, session, frame, busy, error, running, start, stop } = controller;
  const unavailable = capabilities !== null && !capabilities.supported;
  const buttonDisabled = disabled || busy || !capabilities?.supported || (!running && !canShare);
  if (toggleOnly) {
    if (!capabilities?.desktop_control) return null;
    const toggleTitle = running
      ? "Screen input permission is chosen when the session starts. Stop and restart to change it."
      : capabilities.system_picker
        ? "Linux will ask you to choose a screen or window when sharing."
        : `Let the ${teamMode ? "team lead" : "selected Agent"} use the system pointer and keyboard during this screen session.`;
    return (
      <Switch
        id={controlId}
        checked={running ? session?.desktop_control_enabled === true : desktopControlRequested}
        onCheckedChange={onDesktopControlRequestedChange}
        disabled={disabled || busy || running}
        title={error || session?.error || toggleTitle}
        aria-label="Allow mouse and keyboard"
      />
    );
  }

  return (
    <div className={`flex min-w-0 items-center gap-2 ${compact ? "text-[11px]" : "text-xs"}`}>
      {showSessionButton && <Button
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
      </Button>}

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
        <label className="flex shrink-0 items-center gap-1.5 text-muted-foreground" title={running ? "Screen input permission is chosen when the session starts. Stop and restart to change it." : `Let the ${teamMode ? "team lead" : "selected Agent"} use the system pointer and keyboard during this screen session.`}>
          <input
            type="checkbox"
            checked={running ? session?.desktop_control_enabled === true : desktopControlRequested}
            onChange={(event) => onDesktopControlRequestedChange?.(event.target.checked)}
            disabled={disabled || busy || running}
            className="accent-primary"
          />
          <MousePointer2 className="size-3.5" />
          <span>{running ? (session?.desktop_control_enabled ? (teamMode ? "Lead can control" : "Control enabled") : "Read-only · restart to allow control") : teamMode ? "Allow lead control" : "Allow mouse and keyboard"}</span>
        </label>
      )}

      {running && (
        <span className="flex min-w-0 items-center gap-2 text-muted-foreground" role="status" aria-live="polite">
          {frame ? (
            <img className="h-[54px] w-24 shrink-0 rounded-[10px] border border-border object-cover" src={frame.data_url} alt="Latest local screen preview" />
          ) : null}
          <span className="min-w-0 truncate">
            {session?.error ? session.error : session?.state === "starting" ? frame ? session.desktop_control_enabled ? "Frame ready; desktop input is starting." : "Frame ready; OS control is waiting for input permission." : "Waiting for the system capture or input permission… Text can be sent without a frame." : session?.state === "stopping" ? "The stop request is still running. You can retry it if GNOME keeps showing the sharing indicator." : frame ? "Sent only with your message. Each image-enabled Agent's provider processes its own copy." : "Waiting for the first frame…"}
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
