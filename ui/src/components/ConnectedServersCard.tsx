import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, Server } from "@/components/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConnectedCrewBotServer } from "../api";
import { listConnectedServers } from "../serverRegistry";

function relativeSeen(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "Last seen time unavailable";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 90) return "Seen just now";
  if (seconds < 3600) return `Seen ${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `Seen ${Math.floor(seconds / 3600)} hr ago`;
  return `Seen ${Math.floor(seconds / 86400)} days ago`;
}

export default function ConnectedServersCard({ accountId }: { accountId: string }) {
  const [servers, setServers] = useState<ConnectedCrewBotServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setError("");
    try {
      setServers(await listConnectedServers());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connected CrewBot servers could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const result = await listConnectedServers();
        if (!cancelled) {
          setServers(result);
          setError("");
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Connected CrewBot servers could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    const interval = window.setInterval(() => void load(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [accountId]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Server className="size-4 text-muted-foreground" />Connected CrewBot servers</CardTitle>
        <CardDescription>Headless CrewBot servers signed in to this account appear here automatically.</CardDescription>
        <CardAction>
          <Button variant="ghost" size="icon-sm" aria-label="Refresh connected servers" onClick={() => void refresh()} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}. Sign in again if this account was created by an older CrewBot version.
          </div>
        ) : loading ? (
          <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading servers…</div>
        ) : servers.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
            No servers yet. Sign in to a headless CrewBot server configured with its public URL to add it to this account.
          </p>
        ) : (
          <ul className="space-y-2">
            {servers.map((server) => (
              <li key={server.instance_id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium">{server.name}</span>
                    <Badge variant="outline" className="shrink-0 text-[10px]">{server.app_version}</Badge>
                  </div>
                  <a className="block truncate text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={server.public_url} target="_blank" rel="noreferrer">{server.public_url}</a>
                  <span className="block text-xs text-muted-foreground">{relativeSeen(server.last_seen_at)}</span>
                </div>
                <a
                  href={server.public_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 shrink-0 items-center gap-2 rounded-md border border-input bg-background px-3 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <ExternalLink className="size-3.5" />Open
                </a>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
