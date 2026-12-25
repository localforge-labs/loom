import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import {
  BookOpen,
  Check,
  FolderOpen,
  Link2,
  Loader2,
  Pencil,
  Palette,
  Plug,
  Server,
  ShieldCheck,
  Sparkles,
  RefreshCw,
  Save,
  Trash2,
  X,
  type LucideIcon,
} from "@/components/ui/icons";
import { Agent, api, AppInfo, AppState, LinkOpenMode, McpApprovalMode, MemoryEntry, UpdateStatus } from "../api";
import AgentAvatar from "./AgentAvatar";
import AgentIdentity from "./AgentIdentity";
import FilePicker from "./FilePicker";
import ToolbarActions from "./ToolbarActions";

function memoryKey(memory: Pick<MemoryEntry, "id" | "scope" | "conversation_id">) {
  return memory.id || `${memory.scope}:${memory.conversation_id}`;
}

function MemoryManager() {
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const refresh = async () => {
    setBusy(true);
    setError("");
    try { setMemories((await api.listMemories()).memories); }
    catch (e: any) { setError(e.message || "Could not load memories."); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, []);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = document.getElementById("settings-memory-dialog");
      const focusable = dialog?.querySelectorAll<HTMLElement>("button:not([disabled]), textarea:not([disabled])");
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      (openButtonRef.current || previousFocus)?.focus();
    };
  }, [open]);

  const save = async (memory: MemoryEntry) => {
    setBusy(true); setError("");
    try {
      await api.updateMemory({ id: memory.id, scope: memory.scope, conversation_id: memory.conversation_id, content: draft });
      setEditing(null);
      await refresh();
    } catch (e: any) { setError(e.message || "Could not save this memory."); }
    finally { setBusy(false); }
  };
  const remove = async (memory: MemoryEntry) => {
    setBusy(true); setError("");
    try {
      await api.deleteMemory(memory);
      setDeleting(null);
      await refresh();
    } catch (e: any) { setError(e.message || "Could not delete this memory."); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 border-t border-border/50 pt-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Saved memories</p>
          <p className="text-xs text-muted-foreground">Review and manage notes CrewBot keeps on this computer.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="outline">{memories.length} {memories.length === 1 ? "note" : "notes"}</Badge>
          <Button ref={openButtonRef} variant="outline" size="sm" onClick={() => setOpen(true)}>
            View memories
          </Button>
        </div>
      </div>
      {error && <Alert variant="destructive">{error}</Alert>}
      {open && (
        <div
          className="crewbot-dialog-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <section
            id="settings-memory-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-memory-title"
            className="crewbot-dialog-panel flex max-h-[min(86vh,900px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none"
          >
            <header className="flex items-start justify-between gap-4 border-b border-border/60 px-5 py-4">
              <div className="min-w-0">
                <h2 id="settings-memory-title" className="text-base font-semibold">Saved memories</h2>
                <p className="mt-1 text-sm text-muted-foreground">Full notes stored on this computer.</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant="outline">{memories.length} {memories.length === 1 ? "note" : "notes"}</Badge>
                <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={busy}>
                  <RefreshCw className={busy ? "animate-spin" : ""} /> Refresh
                </Button>
                <Button ref={closeButtonRef} variant="ghost" size="icon-sm" onClick={() => setOpen(false)} aria-label="Close saved memories">
                  <X />
                </Button>
              </div>
            </header>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              {error && <Alert variant="destructive">{error}</Alert>}
              {busy && memories.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Loading memories…</p>
              ) : memories.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border/70 px-3 py-8 text-center text-sm text-muted-foreground">No saved memories yet.</p>
              ) : memories.map((memory) => {
                const key = memoryKey(memory);
                const isEditing = editing === key;
                const label = memory.scope === "global" ? "Shared across chats" : memory.conversation_title || "Team chat";
                return <div key={key} className="rounded-xl border border-border/60 bg-background/35 p-3">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{label}</p>
                      <p className="text-[11px] text-muted-foreground">Updated {new Date(memory.updated_at * 1000).toLocaleString()}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {isEditing ? <>
                        <Button size="sm" onClick={() => void save(memory)} disabled={busy || draft.length > 6000}><Save /> Save</Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
                      </> : <>
                        <Button size="icon-sm" variant="ghost" aria-label="Edit memory" onClick={() => { setDraft(memory.content); setEditing(key); setDeleting(null); }}><Pencil /></Button>
                        {deleting === key ? <>
                          <Button size="sm" variant="destructive" onClick={() => void remove(memory)} disabled={busy}>Delete</Button>
                          <Button size="sm" variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Button>
                        </> : <Button size="icon-sm" variant="ghost" aria-label="Delete memory" onClick={() => { setDeleting(key); setEditing(null); }}><Trash2 /></Button>}
                      </>}
                    </div>
                  </div>
                  {isEditing ? <>
                    <Textarea value={draft} maxLength={6000} onChange={(event) => setDraft(event.target.value)} className="min-h-28 rounded-xl" aria-label="Edit saved memory" />
                    <p className="mt-1 text-right text-[11px] text-muted-foreground">{draft.length}/6000</p>
                  </> : <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{memory.content}</p>}
                </div>;
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default function SettingsPage({
  state,
  onSaved,
  onProviders,
  onIntegrations,
  onOpenAgent,
}: {
  state: AppState | null;
  onSaved: (s: AppState) => void;
  onProviders?: () => void;
  onIntegrations?: () => void;
  onOpenAgent: (agent: Agent) => void;
}) {
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(4096);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [defaultAgentId, setDefaultAgentId] = useState("");
  const [launcherSpecialAgentId, setLauncherSpecialAgentId] = useState("");
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [enterToSend, setEnterToSend] = useState(true);
  const [mcpApprovalMode, setMcpApprovalMode] = useState<McpApprovalMode>("balanced");
  const [linkOpenMode, setLinkOpenMode] = useState<LinkOpenMode>("external");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [picker, setPicker] = useState(false);
  const [home, setHome] = useState("~");
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateActionError, setUpdateActionError] = useState("");
  const [restarting, setRestarting] = useState(false);
  const [activeSection, setActiveSection] = useState("settings-overview");
  const scrollRef = useRef<HTMLDivElement>(null);
  const regularAgents = state?.agents.filter((agent) => !agent.is_special) || [];
  const specialAgents = state?.agents.filter((agent) => agent.is_special) || [];
  const sections: { id: string; label: string; icon: LucideIcon }[] = [
    { id: "settings-overview", label: "Overview", icon: Sparkles },
    { id: "settings-connections", label: "Connections", icon: Plug },
    { id: "settings-agents", label: "Agents", icon: BookOpen },
    { id: "settings-response", label: "Responses", icon: Palette },
    { id: "settings-workspace", label: "Workspace", icon: FolderOpen },
    { id: "settings-links", label: "Links", icon: Link2 },
    { id: "settings-tools", label: "Tool access", icon: ShieldCheck },
    { id: "settings-memory", label: "Memory", icon: Sparkles },
    { id: "settings-storage", label: "Storage", icon: Server },
  ];
  const sectionGroups = [
    { label: "General", sections: sections.slice(0, 2) },
    { label: "Agent behavior", sections: sections.slice(2, 4).concat(sections.slice(6, 7)) },
    { label: "Workspace & privacy", sections: sections.slice(4, 6).concat(sections.slice(7)) },
  ];

  const jumpToSection = (id: string) => {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) setActiveSection((visible[0].target as HTMLElement).id);
    }, { root, rootMargin: "-8% 0px -78% 0px", threshold: 0 });
    sections.forEach(({ id }) => {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const next = await api.updateStatus();
        if (!active) return;
        setUpdateStatus(next);
        const busy = ["checking", "downloading", "installing", "restarting"].includes(next.phase);
        timer = window.setTimeout(refresh, busy ? 1200 : 15000);
      } catch {
        if (active) timer = window.setTimeout(refresh, 15000);
      }
    };
    void refresh();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  const checkForUpdates = async () => {
    setUpdateActionError("");
    try {
      setUpdateStatus(await api.checkForUpdates());
    } catch (cause) {
      setUpdateActionError(cause instanceof Error ? cause.message : "Could not check for updates.");
    }
  };

  const restartWithUpdate = async () => {
    setUpdateActionError("");
    setRestarting(true);
    try {
      setUpdateStatus(await api.restartForUpdate());
    } catch (cause) {
      setRestarting(false);
      setUpdateActionError(cause instanceof Error ? cause.message : "Could not restart CrewBot.");
    }
  };

  useEffect(() => {
    let active = true;
    api.appInfo()
      .then((info) => {
        if (typeof info?.version !== "string" || typeof info?.build_number !== "string") {
          throw new Error("App version is unavailable");
        }
        if (active) setAppInfo(info);
      })
      .catch(() => {
        if (active) setAppInfo(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    setTemperature(state.settings.temperature);
    setMaxTokens(state.settings.max_tokens);
    setSystemPrompt(state.settings.system_prompt);
    setWorkspace(state.settings.workspace || "");
    setDefaultAgentId(state.settings.default_agent_id || regularAgents[0]?.id || "");
    let savedLauncherId = "";
    try { savedLauncherId = localStorage.getItem("crewbot.special-yarn-launcher") || ""; } catch { /* optional preference */ }
    const selectedLauncher = specialAgents.find((agent) => agent.id === savedLauncherId)
      || specialAgents.find((agent) => agent.id === "crewbot-megathread")
      || specialAgents[0];
    setLauncherSpecialAgentId(selectedLauncher?.id || "");
    setMemoryEnabled(state.settings.memory_enabled);
    setEnterToSend(state.settings.enter_to_send ?? true);
    setMcpApprovalMode(state.settings.mcp_approval_mode || "balanced");
    setLinkOpenMode(state.settings.link_open_mode || "external");
    setHome(state.home || "~");
    setError("");
  }, [state]);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.saveSettings({ temperature, max_tokens: maxTokens, system_prompt: systemPrompt, workspace, default_agent_id: defaultAgentId, memory_enabled: memoryEnabled, enter_to_send: enterToSend, mcp_approval_mode: mcpApprovalMode, link_open_mode: linkOpenMode });
      const fresh = await api.state();
      onSaved(fresh);
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ToolbarActions>
        <div className="flex items-center gap-2">
          {saved && (
            <Badge variant="secondary">
              <Check /> saved
            </Badge>
          )}
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />} Save changes
          </Button>
        </div>
      </ToolbarActions>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1240px] space-y-6 px-6 py-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">Settings</h2>
              <p className="text-sm text-muted-foreground">
                Choose how CrewBot responds, uses tools, and stores your work on this computer.
              </p>
            </div>
          </div>
          {error && <Alert variant="destructive">{error}</Alert>}

          <div className="grid gap-6 xl:grid-cols-[220px_minmax(0,1fr)]">
            <aside className="order-1 xl:sticky xl:top-6 xl:self-start">
              <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto rounded-2xl border border-border/60 bg-card/70 p-1.5 shadow-sm backdrop-blur-xl xl:flex-col xl:gap-3 xl:p-3">
                {sectionGroups.map((group) => (
                  <div key={group.label} className="contents xl:block xl:space-y-1">
                    <p className="hidden px-3 pb-0.5 pt-1 text-xs font-medium text-muted-foreground xl:block">{group.label}</p>
                    <div className="contents xl:flex xl:flex-col xl:gap-1">
                      {group.sections.map((section) => (
                        <button
                          key={section.id}
                          type="button"
                          onClick={() => jumpToSection(section.id)}
                          aria-current={activeSection === section.id ? "location" : undefined}
                          className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeSection === section.id ? "bg-accent font-medium text-accent-foreground shadow-sm" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"}`}
                        >
                          <section.icon className="size-4 shrink-0 opacity-75" aria-hidden="true" />
                          {section.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </nav>
            </aside>
            <div className="order-2 min-w-0 space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <Card id="settings-overview" className="scroll-mt-6">
              <CardHeader>
                <CardTitle>About CrewBot</CardTitle>
                <CardDescription>Check the installed release and keep CrewBot up to date.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2">
                    <span className="text-muted-foreground">Version</span>
                    <code>{appInfo ? `v${appInfo.version}` : "Unavailable"}</code>
                  </div>
                  <div className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2">
                    <span className="text-muted-foreground">Build number</span>
                    <code>{appInfo?.build_number ?? "Unavailable"}</code>
                  </div>
                </div>
                {updateStatus && <p className="text-muted-foreground" role="status">{updateStatus.message}</p>}
                {updateActionError && <Alert variant="destructive">{updateActionError}</Alert>}
                {updateStatus?.phase === "error" && <Alert variant="destructive">{updateStatus.message}</Alert>}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void checkForUpdates()}
                    disabled={restarting || ["checking", "downloading", "installing", "restarting", "ready"].includes(updateStatus?.phase || "")}
                  >
                    {updateStatus && ["checking", "downloading", "installing"].includes(updateStatus.phase)
                      ? <Loader2 className="animate-spin" />
                      : <RefreshCw />}
                    {updateStatus?.phase === "downloading" || updateStatus?.phase === "installing"
                      ? "Downloading update…"
                      : updateStatus?.phase === "checking"
                        ? "Checking…"
                        : "Check for updates"}
                  </Button>
                  {updateStatus?.restart_available && (
                    <Button size="sm" onClick={() => void restartWithUpdate()} disabled={restarting}>
                      {restarting ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                      {restarting ? "Restarting…" : "Restart CrewBot now"}
                    </Button>
                  )}
                  {updateStatus?.phase === "available" && updateStatus.release_url && (
                    <a
                      className="text-xs text-primary underline-offset-4 hover:underline"
                      href={updateStatus.release_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View release and install manually
                    </a>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card id="settings-connections" className="scroll-mt-6">
              <CardHeader>
                <CardTitle>Connections</CardTitle>
                <CardDescription>
                  Manage the services CrewBot uses and the Agents configured for them.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={onProviders}>
                  <Server />
                  Manage providers
                  <span className="text-muted-foreground">
                    {state ? `(${state.providers.length})` : ""}
                  </span>
                </Button>
                {onIntegrations && (
                  <Button variant="outline" onClick={onIntegrations}>
                    <Plug />
                    Manage integrations
                  </Button>
                )}
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <AgentAvatar name="Agent" size={20} />
                  {state ? `${state.agents.length} ${state.agents.length === 1 ? "Agent" : "Agents"}` : "no Agents"}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card id="settings-agents" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Agent defaults</CardTitle>
              <CardDescription>
                Choose which Agents start new chats and which one appears in the quick launch menu.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="default-agent">Default one-to-one Agent</Label>
                {regularAgents.length ? (
                  <Select value={defaultAgentId} onValueChange={(value) => value && setDefaultAgentId(value)}>
                    <SelectTrigger id="default-agent" className="w-full max-w-[360px]">
                      <SelectValue>
                        {regularAgents.find((agent) => agent.id === defaultAgentId)?.name || "Select Agent"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {regularAgents.map((agent) => (
                        <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-sm text-muted-foreground">Add an Agent in Providers and Agents to choose a default.</p>
                )}
                {regularAgents.find((agent) => agent.id === defaultAgentId) && (
                  <AgentIdentity
                    agent={regularAgents.find((agent) => agent.id === defaultAgentId)}
                    onOpenAgent={onOpenAgent}
                    variant="chip"
                  />
                )}
                <p className="text-sm text-muted-foreground">New one-to-one chats start with this Agent. You can choose a different Agent in each chat.</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="special-yarn-launcher">Quick launch Agent</Label>
                {specialAgents.length ? (
                  <Select
                    value={launcherSpecialAgentId}
                    onValueChange={(value) => {
                      if (!value) return;
                      setLauncherSpecialAgentId(value);
                      try { localStorage.setItem("crewbot.special-yarn-launcher", value); } catch { /* optional preference */ }
                      window.dispatchEvent(new CustomEvent("crewbot:special-yarn-launcher", { detail: value }));
                    }}
                  >
                    <SelectTrigger id="special-yarn-launcher" className="w-full max-w-[360px]">
                      <SelectValue>{specialAgents.find((agent) => agent.id === launcherSpecialAgentId)?.name || "Select special Agent"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {specialAgents.map((agent) => (
                        <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-sm text-muted-foreground">No special Agent is available yet.</p>
                )}
                <p className="text-sm text-muted-foreground">This selects the special Agent opened by the top bar shortcut. New special Agents will appear here automatically.</p>
              </div>

            </CardContent>
          </Card>

          <Card id="settings-response" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Response defaults</CardTitle>
              <CardDescription>Set shared generation preferences for Agents without their own custom instructions.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="temperature">
                    Temperature <span className="text-muted-foreground">{temperature.toFixed(2)}</span>
                  </Label>
                  <Slider
                    id="temperature"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={[temperature]}
                    onValueChange={(value) =>
                      setTemperature(Array.isArray(value) ? value[0] : value)
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="max-tokens">Max reply tokens</Label>
                  <Input
                    id="max-tokens"
                    type="number"
                    min={64}
                    max={65536}
                    step={256}
                    value={maxTokens}
                    onChange={(e) => setMaxTokens(parseInt(e.target.value || "0", 10))}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="system-prompt">System prompt</Label>
                <Textarea
                  id="system-prompt"
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  rows={3}
                  placeholder="Optional. A shared instruction added to every Agent that has no prompt of its own."
                />
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-border/50 pt-4">
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="enter-to-send">Enter sends message</Label>
                  <p className="text-sm text-muted-foreground">
                    When off, Enter inserts a new line. Shift+Enter inserts a new line when this is on.
                  </p>
                </div>
                <Switch
                  id="enter-to-send"
                  checked={enterToSend}
                  onCheckedChange={setEnterToSend}
                  aria-label="Enter sends message"
                />
              </div>
            </CardContent>
          </Card>

          <Card id="settings-workspace" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Workspace</CardTitle>
              <CardDescription>Set the starting folder for new chats and local file work.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label htmlFor="workspace">Default project folder</Label>
                <div className="flex gap-2">
                  <Input
                    id="workspace"
                    value={workspace}
                    onChange={(e) => setWorkspace(e.target.value)}
                    placeholder={`${home}/projects`}
                    spellCheck={false}
                  />
                  <Button variant="outline" size="icon" onClick={() => setPicker(true)} title="Browse" aria-label="Browse">
                    <FolderOpen />
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  New chats start here when you attach local files. Local Access also starts here, but it can reach the rest of the disk.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card id="settings-links" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Links</CardTitle>
              <CardDescription>
                Choose where web links in Agent replies open. This applies to citations, source lists, and other links in chat.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Label htmlFor="link-open-mode">Open web links in</Label>
              <Select
                value={linkOpenMode}
                onValueChange={(value) => value && setLinkOpenMode(value as LinkOpenMode)}
              >
                <SelectTrigger id="link-open-mode" className="w-full max-w-[360px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="external">Default browser</SelectItem>
                  <SelectItem value="in_app">CrewBot Browser tab</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground">
                {linkOpenMode === "external"
                  ? "Links open in your usual browser. The chat stays exactly where it is."
                  : "Links open in CrewBot Browser, a separate tab in this window with Back, Forward, Reload, and Open in browser controls."}
              </p>
            </CardContent>
          </Card>

          <div className="space-y-4">
          <Card id="settings-tools" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Agent tool access</CardTitle>
              <CardDescription>
                Internet access, Browser Control, and Local Access are controlled by each Agent’s skill availability. Local Access is off by default. When enabled, an Agent can use files and commands anywhere your user account can reach, starting from the conversation’s project folder. Manual asks once per reply for ordinary local work; Balanced and Full access run ordinary local actions automatically. Destructive or sensitive actions always ask, including in Full access. Local Access does not provide desktop control or access to the camera or microphone.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="mcp-approval-mode">Approval behavior</Label>
                <Select
                  value={mcpApprovalMode}
                  onValueChange={(value) => value && setMcpApprovalMode(value as McpApprovalMode)}
                >
                  <SelectTrigger id="mcp-approval-mode" className="w-full max-w-[360px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="balanced">Balanced approval</SelectItem>
                    <SelectItem value="manual">Manual approval</SelectItem>
                    <SelectItem value="full_access">Full access</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-sm text-muted-foreground">
                  {mcpApprovalMode === "balanced"
                    ? "Known read-only CrewBot tools run automatically. Local Access runs ordinary file and command actions automatically; destructive or sensitive actions ask. Internet and Browser Control ask for approval, and you can grant an eligible capability for this reply only."
                    : mcpApprovalMode === "manual"
                      ? "Every tool call asks first. For Local Access, one approval covers ordinary file and command actions for that Agent’s reply. Destructive or sensitive actions still ask each time. Sensitive browser steps return to you in chat."
                      : "Every eligible tool exposed to an enabled Agent runs automatically, including Internet requests and Browser Control. Local Access runs ordinary file and command actions automatically, but destructive or sensitive actions still ask."}
                </p>
              </div>
              {mcpApprovalMode === "full_access" && (
                <Alert variant="destructive">
                  Full access skips approval for eligible tools exposed to enabled Agents, including Internet access and Browser Control. Local Access runs ordinary file and command actions automatically, but destructive or sensitive actions still ask. Disable skills for any Agent you do not want operating those tools.
                </Alert>
              )}
              <p className="text-xs text-muted-foreground">
                CrewBot’s MCP server exposes read-only app summaries and skills. Internet tools use public GET requests only. Task grants are temporary, limited to the current Agent reply, and do not change this setting.
              </p>
            </CardContent>
          </Card>

          <Card id="settings-memory" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Memory</CardTitle>
              <CardDescription>
                Keep useful preferences and project details available in future conversations.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="memory-enabled">Enable memory</Label>
                  <p className="text-sm text-muted-foreground">
                    When enabled, Agents can read and update short notes after replies. Global notes are shared across chats; team chats can use chat-only notes from their settings.
                  </p>
                </div>
                <Switch
                  id="memory-enabled"
                  checked={memoryEnabled}
                  onCheckedChange={setMemoryEnabled}
                  aria-label="Enable memory"
                />
              </div>
              <p className="text-sm text-muted-foreground">
                Turning memory off pauses reading and saving. Existing notes stay on this computer and are available again if you turn memory back on.
              </p>
              <MemoryManager />
            </CardContent>
          </Card>
          </div>

          <Card id="settings-storage" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Storage</CardTitle>
              <CardDescription>Chats and settings are stored on this computer. Requests are sent to the selected provider for replies.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Chat database</span>
                <code className="truncate rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                  {state?.data_dir || "~/.local/share/crewbot"}
                </code>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Settings file</span>
                <code className="truncate rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                  ~/.config/crewbot/config.json
                </code>
              </div>
            </CardContent>
          </Card>
            </div>
          </div>
        </div>
      </div>

      <FilePicker
        open={picker}
        mode="workspace"
        initialPath={workspace || home}
        onClose={() => setPicker(false)}
        onAttach={() => {}}
        onUseFolder={(path) => {
          setWorkspace(path);
          setPicker(false);
        }}
      />
    </div>
  );
}
