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
import { Check, FolderOpen, Loader2, Server } from "lucide-react";
import { Agent, api, AppInfo, AppState, LinkOpenMode, McpApprovalMode } from "../api";
import AgentAvatar from "./AgentAvatar";
import AgentIdentity from "./AgentIdentity";
import FilePicker from "./FilePicker";
import ToolbarActions from "./ToolbarActions";

export default function SettingsPage({
  state,
  onSaved,
  onProviders,
  onOpenAgent,
}: {
  state: AppState | null;
  onSaved: (s: AppState) => void;
  onProviders?: () => void;
  onOpenAgent: (agent: Agent) => void;
}) {
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(4096);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [defaultAgentId, setDefaultAgentId] = useState("");
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [mcpApprovalMode, setMcpApprovalMode] = useState<McpApprovalMode>("balanced");
  const [linkOpenMode, setLinkOpenMode] = useState<LinkOpenMode>("external");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [picker, setPicker] = useState(false);
  const [home, setHome] = useState("~");
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [activeSection, setActiveSection] = useState("settings-overview");
  const scrollRef = useRef<HTMLDivElement>(null);
  const regularAgents = state?.agents.filter((agent) => !agent.is_special) || [];
  const sections = [
    { id: "settings-overview", label: "Overview" },
    { id: "settings-defaults", label: "Defaults" },
    { id: "settings-links", label: "Links" },
    { id: "settings-tools", label: "Tool access" },
    { id: "settings-memory", label: "Memory" },
    { id: "settings-storage", label: "Storage" },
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
    setMemoryEnabled(state.settings.memory_enabled);
    setMcpApprovalMode(state.settings.mcp_approval_mode || "balanced");
    setLinkOpenMode(state.settings.link_open_mode || "external");
    setHome(state.home || "~");
    setError("");
  }, [state]);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.saveSettings({ temperature, max_tokens: maxTokens, system_prompt: systemPrompt, workspace, default_agent_id: defaultAgentId, memory_enabled: memoryEnabled, mcp_approval_mode: mcpApprovalMode, link_open_mode: linkOpenMode });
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
              <h2 className="text-lg font-medium tracking-tight">Tune your workspace</h2>
              <p className="text-sm text-muted-foreground">
                Choose how Loom responds, uses tools, and stores your work on this computer.
              </p>
            </div>
          </div>
          {error && <Alert variant="destructive">{error}</Alert>}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_190px]">
            <aside className="order-1 xl:order-2 xl:sticky xl:top-6 xl:self-start">
              <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-card/70 p-1.5 xl:flex-col">
                {sections.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => jumpToSection(section.id)}
                    aria-current={activeSection === section.id ? "location" : undefined}
                    className={`whitespace-nowrap rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeSection === section.id ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"}`}
                  >
                    {section.label}
                  </button>
                ))}
              </nav>
            </aside>
            <div className="order-2 min-w-0 space-y-6 xl:order-1">
          <div className="grid gap-4 md:grid-cols-2">
            <Card id="settings-overview" className="scroll-mt-6">
              <CardHeader>
                <CardTitle>About Loom</CardTitle>
                <CardDescription>Check which installed release is running.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2">
                  <span className="text-muted-foreground">Version</span>
                  <code>{appInfo ? `v${appInfo.version}` : "Unavailable"}</code>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-md border border-border px-3 py-2">
                  <span className="text-muted-foreground">Build number</span>
                  <code>{appInfo?.build_number ?? "Unavailable"}</code>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Providers and Yarns</CardTitle>
                <CardDescription>
                  Endpoints, keys, and the Yarns built on top of them live on their own page.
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
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <AgentAvatar name="Yarn" size={20} animated={false} />
                  {state ? `${state.agents.length} ${state.agents.length === 1 ? "Yarn" : "Yarns"}` : "no Yarns"}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card id="settings-defaults" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Defaults</CardTitle>
              <CardDescription>
                Set the default Yarn for new one-to-one chats and shared reply defaults.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="default-agent">Default one-to-one Yarn</Label>
                {regularAgents.length ? (
                  <Select value={defaultAgentId} onValueChange={(value) => value && setDefaultAgentId(value)}>
                    <SelectTrigger id="default-agent" className="w-full max-w-[360px]">
                      <SelectValue>
                        {regularAgents.find((agent) => agent.id === defaultAgentId)?.name || "Select Yarn"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {regularAgents.map((agent) => (
                        <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-sm text-muted-foreground">Add a Yarn in Providers and Yarns to choose a default.</p>
                )}
                {regularAgents.find((agent) => agent.id === defaultAgentId) && (
                  <AgentIdentity
                    agent={regularAgents.find((agent) => agent.id === defaultAgentId)}
                    onOpenAgent={onOpenAgent}
                    showModel
                    variant="chip"
                  />
                )}
                <p className="text-sm text-muted-foreground">New one-to-one chats start with this Yarn. You can choose a different Yarn in each chat.</p>
              </div>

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
                  placeholder="Optional. A shared instruction added to every Yarn that has no prompt of its own."
                />
              </div>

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
                Choose where web links in Yarn replies open. This applies to citations, source lists, and other links in chat.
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
                  <SelectItem value="in_app">Loom Browser tab</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground">
                {linkOpenMode === "external"
                  ? "Links open in your usual browser. The chat stays exactly where it is."
                  : "Links open in Loom Browser, a separate tab in this window with Back, Forward, Reload, and Open in browser controls."}
              </p>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
          <Card id="settings-tools" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Yarn tool access</CardTitle>
              <CardDescription>
                Internet access, Browser Control, and Local Access are controlled by each Yarn’s skill availability. Local Access is off by default. When enabled, a Yarn can use files and commands anywhere your user account can reach, starting from the conversation’s project folder. Manual asks once per reply for ordinary local work; Balanced and Full access run ordinary local actions automatically. Destructive or sensitive actions always ask, including in Full access. Local Access does not provide desktop control or access to the camera or microphone.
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
                    ? "Known read-only Loom tools run automatically. Local Access runs ordinary file and command actions automatically; destructive or sensitive actions ask. Internet and Browser Control ask for approval, and you can grant an eligible capability for this reply only."
                    : mcpApprovalMode === "manual"
                      ? "Every tool call asks first. For Local Access, one approval covers ordinary file and command actions for that Yarn’s reply. Destructive or sensitive actions still ask each time. Sensitive browser steps return to you in chat."
                      : "Every eligible tool exposed to an enabled Yarn runs automatically, including Internet requests and Browser Control. Local Access runs ordinary file and command actions automatically, but destructive or sensitive actions still ask."}
                </p>
              </div>
              {mcpApprovalMode === "full_access" && (
                <Alert variant="destructive">
                  Full access skips approval for eligible tools exposed to enabled Yarns, including Internet access and Browser Control. Local Access runs ordinary file and command actions automatically, but destructive or sensitive actions still ask. Disable skills for any Yarn you do not want operating those tools.
                </Alert>
              )}
              <p className="text-xs text-muted-foreground">
                Loom’s MCP server exposes read-only app summaries and skills. Internet tools use public GET requests only. Task grants are temporary, limited to the current Yarn reply, and do not change this setting.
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
                    When enabled, Yarns can read and update short notes after replies. Global notes are shared across chats; team chats can use chat-only notes from their settings.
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
                  {state?.data_dir || "~/.local/share/loom"}
                </code>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Settings file</span>
                <code className="truncate rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                  ~/.config/loom/config.json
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
