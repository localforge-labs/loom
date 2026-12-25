import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTermTerminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Circle, CircleCheck, CircleX, Code2, Globe2, Loader2, Play, RotateCw, Send, Square, Terminal, X } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../api";
import type { Agent, LocalProcess, LocalProcessOutput } from "../api";

type LocalProcessesDrawerProps = {
  open: boolean;
  agents: Agent[];
  workspace?: string;
  defaultAgentId?: string;
  onOpenPreview: (url: string) => Promise<void>;
  onClose: () => void;
};

const LOOPBACK_URL_PATTERN = /(?:https?:\/\/)?(?:localhost(?:\.[a-z0-9-]+)*|127(?:\.\d{1,3}){3}|\[::1\]|::1)(?::\d{1,5})?(?:\/[^\s<>"']*)?/gi;

function findLoopbackPreview(output: string): string {
  const matches = [...output.matchAll(LOOPBACK_URL_PATTERN)];
  for (const match of matches.reverse()) {
    const candidate = match[0].replace(/[),.!?]+$/, "");
    try {
      const url = new URL(/^https?:\/\//i.test(candidate) ? candidate : `http://${candidate}`);
      const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
      const ipv4 = host.split(".").map(Number);
      const isLoopbackIpv4 = ipv4.length === 4
        && ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
        && ipv4[0] === 127;
      if (url.protocol.startsWith("http")
        && (host === "localhost" || host.endsWith(".localhost") || host === "::1" || isLoopbackIpv4)) {
        return url.toString();
      }
    } catch {
      // Ignore partial URLs in compiler output and keep looking.
    }
  }
  return "";
}

const STATUS_LABEL: Record<LocalProcess["status"]["state"], string> = {
  running: "Running",
  exited: "Finished",
  stopped: "Stopped",
  failed: "Failed",
};

function StatusIcon({ status }: { status: LocalProcess["status"] }) {
  if (status.state === "running") return <Circle className="size-3 fill-emerald-500 text-emerald-500" />;
  if (status.state === "failed" || (status.state === "exited" && !status.success)) {
    return <CircleX className="size-3 text-destructive" />;
  }
  if (status.state === "exited") return <CircleCheck className="size-3 text-muted-foreground" />;
  return <Square className="size-2.5 fill-muted-foreground text-muted-foreground" />;
}

function elapsedLabel(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export default function LocalProcessesDrawer({
  open,
  agents,
  workspace,
  defaultAgentId,
  onOpenPreview,
  onClose,
}: LocalProcessesDrawerProps) {
  const [processes, setProcesses] = useState<LocalProcess[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selectedProcess, setSelectedProcess] = useState<LocalProcessOutput | null>(null);
  const [output, setOutput] = useState("");
  const [processInput, setProcessInput] = useState("");
  const [command, setCommand] = useState("");
  const [cwd, setCwd] = useState(workspace || "");
  const [ownerAgentId, setOwnerAgentId] = useState("");
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [sendingInput, setSendingInput] = useState(false);
  const [openingPreview, setOpeningPreview] = useState(false);
  const [stoppingId, setStoppingId] = useState("");
  const [error, setError] = useState("");
  const outputRef = useRef<HTMLPreElement>(null);
  const terminalMountRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<XTermTerminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const terminalSocketRef = useRef<WebSocket | null>(null);
  const [rightMode, setRightMode] = useState<"terminal" | "process">("terminal");

  const refreshProcesses = useCallback(async () => {
    try {
      const result = await api.localProcesses();
      setProcesses(result.processes);
      setSelectedId((current) => {
        if (current && result.processes.some((process) => process.id === current)) return current;
        return result.processes.find((process) => process.status.state === "running")?.id
          || result.processes[0]?.id
          || "";
      });
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setCwd(workspace || "");
    setOwnerAgentId(defaultAgentId && agents.some((agent) => agent.id === defaultAgentId)
      ? defaultAgentId
      : "");
    setLoading(true);
    void refreshProcesses().finally(() => setLoading(false));
    const timer = window.setInterval(() => void refreshProcesses(), 1_800);
    return () => window.clearInterval(timer);
  }, [agents, defaultAgentId, open, refreshProcesses, workspace]);

  useEffect(() => {
    if (!open || !selectedId) {
      setSelectedProcess(null);
      setOutput("");
      return;
    }

    let current = true;
    let offset = 0;
    setSelectedProcess(null);
    setOutput("");
    const readOutput = async () => {
      try {
        const result = await api.localProcessOutput(selectedId, offset);
        if (!current) return;
        setSelectedProcess(result);
        if (result.dropped) setOutput(result.output);
        else if (result.output) setOutput((text) => (text + result.output).slice(-64_000));
        offset = result.next_offset;
      } catch (cause) {
        if (current) setError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    void readOutput();
    const timer = window.setInterval(() => void readOutput(), 900);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [open, selectedId]);

  useEffect(() => {
    if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [output]);

  useEffect(() => {
    if (!open || !terminalMountRef.current) return;
    const terminal = new XTermTerminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: 5_000,
      theme: {
        background: "#09090b",
        foreground: "#e4e4e7",
        cursor: "#f0abfc",
        selectionBackground: "#86198f80",
        black: "#18181b",
        red: "#f87171",
        green: "#4ade80",
        yellow: "#facc15",
        blue: "#60a5fa",
        magenta: "#e879f9",
        cyan: "#22d3ee",
        white: "#e4e4e7",
        brightBlack: "#71717a",
        brightRed: "#fca5a5",
        brightGreen: "#86efac",
        brightYellow: "#fde047",
        brightBlue: "#93c5fd",
        brightMagenta: "#f0abfc",
        brightCyan: "#67e8f9",
        brightWhite: "#fafafa",
      },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(terminalMountRef.current);
    terminalRef.current = terminal;
    fitAddonRef.current = fit;

    const url = new URL("/api/local-access/terminal", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    if (workspace?.trim()) url.searchParams.set("cwd", workspace.trim());
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    terminalSocketRef.current = socket;
    socket.onopen = () => {
      fit.fit();
      terminal.focus();
      terminal.write("\x1b[90mCrewBot Terminal · interactive shell\x1b[0m\r\n");
    };
    socket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) terminal.write(new Uint8Array(event.data));
      else if (typeof event.data === "string") terminal.write(event.data);
    };
    socket.onerror = () => terminal.write("\r\n\x1b[31mThe terminal connection failed. Close and reopen CrewBot Terminal.\x1b[0m\r\n");
    socket.onclose = () => terminal.write("\r\n\x1b[90mTerminal session closed.\x1b[0m\r\n");
    const dataSubscription = terminal.onData((data) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "input", data }));
    });
    const resizeSubscription = terminal.onResize(({ cols, rows }) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "resize", cols, rows }));
    });
    const resizeObserver = new ResizeObserver(() => {
      if (terminalMountRef.current?.clientWidth && terminalMountRef.current.clientHeight) fit.fit();
    });
    resizeObserver.observe(terminalMountRef.current);
    const handleWindowResize = () => fit.fit();
    window.addEventListener("resize", handleWindowResize);
    requestAnimationFrame(handleWindowResize);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", handleWindowResize);
      dataSubscription.dispose();
      resizeSubscription.dispose();
      socket.close(1000, "Terminal closed");
      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;
      terminalSocketRef.current = null;
    };
  }, [open, workspace]);

  useEffect(() => {
    if (rightMode !== "terminal") return;
    const frame = requestAnimationFrame(() => fitAddonRef.current?.fit());
    return () => cancelAnimationFrame(frame);
  }, [rightMode]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !terminalMountRef.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  const previewUrl = useMemo(() => findLoopbackPreview(output), [output]);

  if (!open) return null;

  const startProcess = async (event: FormEvent) => {
    event.preventDefault();
    const commandText = command.trim();
    if (!commandText || starting) return;
    setStarting(true);
    setError("");
    try {
      const owner = agents.find((agent) => agent.id === ownerAgentId);
      const process = await api.startLocalProcess({
        command: commandText,
        cwd: cwd.trim() || undefined,
        owner_agent_id: owner?.id,
      });
      setProcesses((current) => [process, ...current.filter((item) => item.id !== process.id)]);
      setSelectedId(process.id);
      setCommand("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStarting(false);
    }
  };

  const stopProcess = async (process: LocalProcess) => {
    if (process.status.state !== "running" || stoppingId) return;
    setStoppingId(process.id);
    setError("");
    try {
      const stopped = await api.stopLocalProcess(process.id);
      setProcesses((current) => current.map((item) => item.id === stopped.id ? stopped : item));
      setSelectedProcess((current) => current?.id === stopped.id ? { ...current, ...stopped } : current);
      await refreshProcesses();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStoppingId("");
    }
  };

  const sendProcessInput = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || selected.status.state !== "running" || !processInput || sendingInput) return;
    setSendingInput(true);
    setError("");
    try {
      const text = processInput.endsWith("\n") ? processInput : `${processInput}\n`;
      await api.sendLocalProcessInput(selected.id, text);
      setProcessInput("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSendingInput(false);
    }
  };

  const runningCount = processes.filter((process) => process.status.state === "running").length;
  const selected = processes.find((process) => process.id === selectedId) || selectedProcess;

  const openPreview = async () => {
    if (!previewUrl || openingPreview) return;
    setOpeningPreview(true);
    setError("");
    try {
      await onOpenPreview(previewUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setOpeningPreview(false);
    }
  };

  return (
    <div
      className="crewbot-dialog-backdrop fixed inset-0 z-[80] flex bg-background"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="terminal-title"
        className="flex h-full w-full flex-col overflow-hidden bg-background"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-border bg-card/80 px-4 py-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
            <Terminal className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="terminal-title" className="text-sm font-semibold">Terminal</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {runningCount ? `${runningCount} running · ` : ""}Interactive shell and managed processes
            </p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={() => void refreshProcesses()} title="Refresh processes" aria-label="Refresh processes">
            {loading ? <Loader2 className="animate-spin" /> : <RotateCw />}
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={onClose} title="Close Terminal" aria-label="Close Terminal">
            <X />
          </Button>
        </header>

        {error && <div role="alert" className="shrink-0 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-xs text-destructive">{error}</div>}

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-b border-border bg-muted/20 md:border-b-0 md:border-r">
            <div className="flex items-center gap-2 border-b border-border px-3 py-3">
              <span className="flex-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Processes</span>
              <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] tabular-nums text-muted-foreground">{processes.length}</span>
            </div>
            <details className="shrink-0 border-b border-border p-3">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium">
                <Play className="size-3.5 text-primary" /> Start background process
              </summary>
              <form onSubmit={(event) => void startProcess(event)} className="mt-3 space-y-2">
                <Textarea
                  value={command}
                  onChange={(event) => setCommand(event.target.value)}
                  placeholder="npm run dev"
                  aria-label="Command to start"
                  rows={2}
                  className="min-h-[3.7rem] resize-y font-mono text-xs"
                />
                <Input
                  value={cwd}
                  onChange={(event) => setCwd(event.target.value)}
                  placeholder="Working folder (defaults to home)"
                  aria-label="Process working folder"
                  className="h-8 text-xs"
                />
                <select
                  value={ownerAgentId}
                  onChange={(event) => setOwnerAgentId(event.target.value)}
                  aria-label="Process owner"
                  className="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">For me</option>
                  {agents.map((agent) => <option key={agent.id} value={agent.id}>For {agent.name}</option>)}
                </select>
                <p className="text-[10px] leading-relaxed text-muted-foreground">Background jobs keep bounded output logs and stop when CrewBot closes.</p>
                <Button type="submit" size="sm" disabled={!command.trim() || starting} className="w-full">
                  {starting ? <Loader2 className="animate-spin" /> : <Play />} Start
                </Button>
              </form>
            </details>
            <div className="min-h-24 flex-1 space-y-1 overflow-y-auto p-2">
              {processes.map((process) => (
                <div key={process.id} className={`rounded-lg border ${selectedId === process.id ? "border-primary/30 bg-primary/8 shadow-sm" : "border-transparent hover:border-border hover:bg-background/80"}`}>
                  <button
                    type="button"
                    onClick={() => { setSelectedId(process.id); setRightMode("process"); }}
                    aria-pressed={selectedId === process.id}
                    className="w-full rounded-lg px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <StatusIcon status={process.status} />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium">{process.label}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">{STATUS_LABEL[process.status.state]}</span>
                    </span>
                    <span className="mt-1 block truncate pl-5 font-mono text-[10px] text-muted-foreground">{process.command}</span>
                    <span className="mt-1 block truncate pl-5 text-[10px] text-muted-foreground">{process.owner_agent_name || "You"} · {elapsedLabel(process.elapsed_ms)}</span>
                  </button>
                </div>
              ))}
              {!loading && processes.length === 0 && (
                <div className="px-2 py-5 text-center">
                  <p className="text-xs font-medium">No managed processes yet</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">Start a command here, or ask an Agent with Local Access enabled to run a dev server.</p>
                </div>
              )}
            </div>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-col bg-zinc-950 text-zinc-100">
            <div className="flex min-h-11 shrink-0 items-center gap-1 border-b border-white/10 bg-zinc-900/80 px-3">
              <Button
                type="button"
                size="sm"
                variant={rightMode === "terminal" ? "secondary" : "ghost"}
                onClick={() => setRightMode("terminal")}
                aria-pressed={rightMode === "terminal"}
                className="h-7 gap-1.5 text-xs"
              >
                <Terminal /> Shell
              </Button>
              <Button
                type="button"
                size="sm"
                variant={rightMode === "process" ? "secondary" : "ghost"}
                onClick={() => setRightMode("process")}
                aria-pressed={rightMode === "process"}
                className="h-7 gap-1.5 text-xs"
                disabled={!selected}
              >
                <Code2 /> Process output
              </Button>
              <span className="ml-auto min-w-0 truncate font-mono text-[10px] text-zinc-500">{rightMode === "terminal" ? cwd || "Home folder" : selected?.cwd || "Select a managed process"}</span>
              {rightMode === "process" && previewUrl && selected?.status.state === "running" && (
                <Button type="button" variant="ghost" size="xs" onClick={() => void openPreview()} disabled={openingPreview} className="h-6 shrink-0 px-2 text-zinc-300 hover:bg-white/10 hover:text-white" aria-label={`Open local preview ${previewUrl}`}>
                  {openingPreview ? <Loader2 className="animate-spin" /> : <Globe2 />} Preview
                </Button>
              )}
              {rightMode === "process" && selected?.status.state === "running" && (
                <Button type="button" variant="ghost" size="xs" onClick={() => void stopProcess(selected)} disabled={!!stoppingId} className="h-6 shrink-0 px-2 text-zinc-300 hover:bg-white/10 hover:text-white" aria-label={`Stop ${selected.label}`}>
                  {stoppingId === selected.id ? <Loader2 className="animate-spin" /> : <Square />} Stop
                </Button>
              )}
            </div>
            <div ref={terminalMountRef} aria-label="Interactive terminal" className={`min-h-0 flex-1 overflow-hidden px-4 py-3 ${rightMode === "terminal" ? "block" : "hidden"}`} />
            <div className={`min-h-0 flex-1 flex-col overflow-hidden ${rightMode === "process" ? "flex" : "hidden"}`}>
              {selected ? (
                <>
                  <div className="flex shrink-0 items-center gap-2 border-b border-white/5 px-4 py-2">
                    <StatusIcon status={selected.status} />
                    <span className="text-xs font-medium">{selected.label}</span>
                    <span className="text-[10px] text-zinc-500">· {selected.owner_agent_name || "You"}</span>
                    <span className="ml-auto font-mono text-[10px] text-zinc-500">{elapsedLabel(selected.elapsed_ms)}</span>
                  </div>
                  <pre ref={outputRef} aria-label="Process output" className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-zinc-200 selection:bg-primary/40">
                    {output || <span className="text-zinc-500">Waiting for process output…</span>}
                  </pre>
                  <form onSubmit={(event) => void sendProcessInput(event)} className="flex shrink-0 items-end gap-2 border-t border-white/10 bg-zinc-900 p-3">
                    <Textarea
                      value={processInput}
                      onChange={(event) => setProcessInput(event.target.value)}
                      placeholder={selected.status.state === "running" ? "Send a line to this process…" : "Process is not running"}
                      aria-label="Input for selected process"
                      rows={1}
                      maxLength={4_000}
                      disabled={selected.status.state !== "running" || sendingInput}
                      className="min-h-9 max-h-24 resize-y border-white/10 bg-black font-mono text-xs text-zinc-100 placeholder:text-zinc-500"
                    />
                    <Button type="submit" size="sm" disabled={selected.status.state !== "running" || !processInput || sendingInput} className="h-9 shrink-0">
                      {sendingInput ? <Loader2 className="animate-spin" /> : <Send />} Send
                    </Button>
                  </form>
                  <p className="shrink-0 border-t border-white/5 px-4 py-2 text-[10px] text-zinc-500">Managed process output remains separate from the interactive shell.</p>
                </>
              ) : (
                <div className="flex min-h-36 flex-1 items-center justify-center px-6 text-center text-xs text-zinc-500">Select a managed process to inspect its logs.</div>
              )}
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}
