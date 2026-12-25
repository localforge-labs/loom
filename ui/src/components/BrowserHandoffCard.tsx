import { useState } from "react";
import { Check, ExternalLink, Loader2, RefreshCw, ShieldAlert } from "@/components/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { BrowserHandoffAction, BrowserHandoffRequest, BrowserPreview } from "../api";

type BrowserHandoffCardProps = {
  handoff: BrowserHandoffRequest;
  busy: boolean;
  onResolve: (action: BrowserHandoffAction, note: string) => Promise<void>;
  onOpenBrowser: () => void;
  onRefreshPreview: () => Promise<BrowserPreview>;
};

const actionLabel: Record<BrowserHandoffAction | "expired", string> = {
  done: "Done",
  completed: "Completed",
  skip: "Skipped",
  deny: "Denied",
  expired: "Timed out",
};

export default function BrowserHandoffCard({
  handoff,
  busy,
  onResolve,
  onOpenBrowser,
  onRefreshPreview,
}: BrowserHandoffCardProps) {
  const [note, setNote] = useState(handoff.note || "");
  const [preview, setPreview] = useState(handoff.preview);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const resolved = !!handoff.action;

  const refresh = async () => {
    setRefreshing(true);
    setError("");
    try {
      setPreview(await onRefreshPreview());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const decide = async (action: BrowserHandoffAction) => {
    setError("");
    try {
      await onResolve(action, note);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <Card size="sm" className="my-4 border-primary/25 bg-card/95 shadow-sm" data-interaction-component="browser-user-handoff">
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={resolved ? "outline" : "secondary"}>
            {resolved ? actionLabel[handoff.action!] : "Your turn in CrewBot Browser"}
          </Badge>
          <span className="text-sm font-medium">{handoff.agent_name} needs your help</span>
          <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground" title={preview.url}>{preview.title || preview.url}</span>
        </div>

        <p className="text-sm leading-relaxed">{handoff.message}</p>

        <section className="rounded-lg border border-border/80 bg-muted/30 p-3" aria-label="Page preview">
          <div className="mb-2 flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate text-xs font-medium" title={preview.url}>{preview.url || "Current browser page"}</div>
            {!resolved && (
              <>
                <Button type="button" variant="ghost" size="icon-xs" onClick={() => void refresh()} disabled={refreshing} title="Refresh page preview" aria-label="Refresh page preview">
                  {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                </Button>
                <Button type="button" variant="outline" size="xs" onClick={onOpenBrowser}>
                  <ExternalLink /> Open tab
                </Button>
              </>
            )}
          </div>
          {preview.description && <p className="mb-2 text-xs text-muted-foreground">{preview.description}</p>}
          <div className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
            {preview.text || "The page has no readable text preview. Open the browser tab to continue."}
          </div>
        </section>

        {!resolved ? (
          <>
            <label className="block space-y-1.5 text-xs font-medium">
              Note for {handoff.agent_name} <span className="font-normal text-muted-foreground">(optional)</span>
              <Textarea
                value={note}
                onChange={(event) => setNote(event.target.value.slice(0, 1500))}
                maxLength={1500}
                placeholder="Tell the Agent what you finished or what it should do next."
                rows={2}
                disabled={busy}
                className="resize-y bg-background text-sm font-normal"
              />
            </label>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldAlert className="size-3.5" />
                Enter private details directly in the browser, never in this note.
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void decide("deny")}>Deny</Button>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void decide("skip")}>Skip</Button>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void decide("completed")}>Completed</Button>
                <Button type="button" size="sm" disabled={busy} onClick={() => void decide("done")}>
                  {busy ? <Loader2 className="animate-spin" /> : <Check />}
                  Done
                </Button>
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            {handoff.action === "done" ? "The Agent will continue with the remaining step." :
              handoff.action === "completed" ? "The Agent will treat the task as complete." :
                handoff.action === "skip" ? "The Agent will continue without this step." :
                  handoff.action === "deny" ? "The Agent will stop this step and will not retry it." :
                    "This handoff expired. Ask the Agent again if you still need help."}
            {handoff.note?.trim() && <span className="mt-1 block">Your note: {handoff.note}</span>}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
