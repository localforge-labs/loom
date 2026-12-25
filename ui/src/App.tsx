import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Alert } from "@/components/ui/alert";
import {
  ArrowLeft,
  ArrowDown,
  ArrowRight,
  BookOpen,
  Clock3,
  Copy,
  Download,
  Eraser,
  Globe2,
  MoreHorizontal,
  Plug,
  Store,
  Loader2,
  MessageSquare,
  Minus,
  Terminal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pencil,
  Search,
  Server,
  Sparkles,
  Settings as SettingsIcon,
  Trash2,
  UserRound,
  X,
  Zap,
} from "@/components/ui/icons";
import {
  Account,
  Agent,
  api,
  AppState,
  Conversation,
  McpApprovalRequest,
  McpToolActivity,
  BrowserHandoffAction,
  BrowserHandoffRequest,
  BrowserPreview,
  BrowserTabState,
  type ChatGPTUsage,
  Message,
  MessageMeta,
  StreamEvent,
  TeamAssignmentAgent,
  streamChat,
  streamTeam,
} from "./api";
const Markdown = lazy(() => import("./components/Markdown"));
import AgentAvatar from "./components/AgentAvatar";
import AgentIdentity from "./components/AgentIdentity";
import ReasoningDisclosure from "./components/ReasoningDisclosure";
const SettingsPage = lazy(() => import("./components/Settings"));
const ProvidersPage = lazy(() => import("./components/ProvidersPage"));
const UsagePage = lazy(() => import("./components/UsagePage"));
import UsageIndicator from "./components/UsageIndicator";
const AccountPage = lazy(() => import("./components/AccountPage"));
const IntegrationsPage = lazy(() => import("./components/IntegrationsPage"));
const FilePicker = lazy(() => import("./components/FilePicker"));
import TeamChatSettingsDrawer, {
  TeamChatIcon,
} from "./components/TeamChatSettingsDrawer";
import ChatSettingsDrawer from "./components/ChatSettingsDrawer";
import type { AgentModelConfig } from "./components/AgentModelSettings";
const TeamChatSetup = lazy(() => import("./components/TeamChatSetup"));
import ThinkingMessage from "./components/ThinkingMessage";
import ConfirmationDialog from "./components/ConfirmationDialog";
import { Switch } from "@/components/ui/switch";
import MessageComposer from "./components/MessageComposer";
import NewChatMenu from "./components/NewChatMenu";
import { ToolbarActionsContext } from "./components/ToolbarActions";
const BrowserTab = lazy(() => import("./components/BrowserTab"));
import BrowserHandoffCard from "./components/BrowserHandoffCard";
const LocalProcessesDrawer = lazy(() => import("./components/LocalProcessesDrawer"));
import ScreenSessionControl from "./components/ScreenSessionControl";
import { useScreenSession } from "./hooks/useScreenSession";

function AuthCheckingAnimation() {
  return (
    <div className="crewbot-startup-loading__art" aria-hidden="true">
      <div className="crewbot-startup-loading__brand">
        <AgentAvatar name="CrewBot" size={40} animated />
      </div>
      <div className="crewbot-startup-loading__dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

const MessageMarkdown = memo(function MessageMarkdown({ text }: { text: string }) {
  return (
    <Suspense fallback={<div className="crewbot-markdown-fallback">{text}</div>}>
      <Markdown text={text} />
    </Suspense>
  );
});

function RouteLoading() {
  return (
    <div className="crewbot-route-loading" role="status">
      <span className="crewbot-route-loading__dot" aria-hidden="true" />
      <span>Opening view</span>
    </div>
  );
}

type Attachment = { path: string; name: string };
type View =
  | "chat"
  | "team-setup"
  | "providers"
  | "integrations"
  | "integration-detail"
  | "settings"
  | "usage"
  | "account";

type WorkspaceTabId = "chat" | "providers" | "integrations" | "settings" | "usage" | "account";

type Run = {
  agent_id: string;
  name: string;
  color: string;
  text: string;
  reasoning: string;
  done: boolean;
  response_time_ms?: number;
};

const TEAM_ROUTING_SKILL_ID = "team-chat-routing-orchestration";

function googleOAuthErrorMessage(code: string, purpose: "sign-in" | "link"): string {
  if (code === "account_not_linked") {
    return purpose === "link"
      ? "Google could not be connected to this CrewBot account. Choose the same email address, then try again."
      : "This Google email matches an existing CrewBot account, but Google is not connected yet. Sign in with that account’s original method, then choose Connect Google in your profile.";
  }
  if (code === "account_already_linked_to_different_user") {
    return "This Google account is already connected to another CrewBot account. Sign in with that account or choose a different Google account.";
  }
  return purpose === "link"
    ? "Return to CrewBot and try connecting Google again."
    : "Return to CrewBot and try Google sign-in again.";
}

function formatMcpApprovalCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function friendlyError(message: unknown): string {
  const raw = typeof message === "string" ? message : String(message || "");
  const low = raw.toLowerCase();
  if (/402|payment required|weight_exceeds_budget|credits|budget/.test(low))
    return "This model needs more provider credits for the requested response. Add credits with your provider, choose a lower-cost model, or reduce the response length in Settings.";
  if (/401|403|unauthorized|forbidden|invalid.*key/.test(low))
    return "The provider rejected the api key. Check the key and its access to this model in Providers and Agents.";
  if (/429|rate.?limit|too many requests/.test(low))
    return "The provider is receiving requests too quickly. Wait a moment and try again.";
  if (/404|not found/.test(low))
    return "The provider could not find this model or api endpoint. Check the model and provider url in Providers and Agents.";
  if (/api http|provider|request failed|cannot reach/.test(low))
    return "The provider could not complete this request. Check its connection and settings, then try again.";
  return raw.length > 260 ? `${raw.slice(0, 257)}…` : raw;
}

function metaOf(m: Message): MessageMeta | null {
  if (!m.meta) return null;
  try {
    return JSON.parse(m.meta) as MessageMeta;
  } catch {
    return null;
  }
}

function withAssignedAgent(message: Message, agent: TeamAssignmentAgent): Message {
  const meta = metaOf(message) || {};
  const assigned = Array.isArray(meta.assigned_agents) ? meta.assigned_agents : [];
  if (assigned.some((existing) => existing.id === agent.id)) return message;
  return {
    ...message,
    meta: JSON.stringify({ ...meta, assigned_agents: [...assigned, agent] }),
  };
}

function withMemorySaved(message: Message): Message {
  const meta = metaOf(message) || {};
  if (meta.memory_saved === true) return message;
  return { ...message, meta: JSON.stringify({ ...meta, memory_saved: true }) };
}

function preserveMemorySavedMessages(next: Message[], current: Message[]): Message[] {
  const savedIds = new Set(
    current.filter((message) => metaOf(message)?.memory_saved === true).map((message) => message.id),
  );
  return next.map((message) => savedIds.has(message.id) ? withMemorySaved(message) : message);
}

function formatResponseTime(milliseconds?: number): string | null {
  if (typeof milliseconds !== "number" || !Number.isFinite(milliseconds) || milliseconds < 0) {
    return null;
  }
  if (milliseconds < 1000) {
    return milliseconds < 1 ? "<1 ms" : `${Math.round(milliseconds)} ms`;
  }
  const seconds = milliseconds / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(Math.round(seconds % 60)).padStart(2, "0")}s`;
}

function ToolActivityDetails({ activities }: { activities?: McpToolActivity[] }) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!activities?.length) return null;
  const statusLabel = (status: McpToolActivity["status"]) => ({
    running: "Running",
    completed: "Done",
    denied: "Denied",
    failed: "Failed",
    blocked: "Blocked",
  })[status];

  return (
    <div className="relative inline-flex" ref={panelRef}>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="h-5 gap-1 px-1 text-[11px] text-muted-foreground"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Plug className="size-3" />
        Tools {activities.length}
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label="Tool call details"
          className="absolute bottom-full left-0 z-50 mb-2 max-h-80 w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between gap-3">
            <div className="text-xs font-semibold">Tool calls</div>
            <span className="text-[11px] text-muted-foreground">{activities.length} total</span>
          </div>
          <div className="space-y-2">
            {activities.map((activity) => {
              const duration = formatResponseTime(activity.elapsed_ms ?? undefined);
              return (
                <div key={activity.call_id} className="rounded-lg border border-border/70 bg-muted/30 p-2.5">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      {activity.status === "running" ? (
                        <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-muted-foreground" />
                      ) : (
                        <Plug className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="break-words text-xs font-medium">{activity.tool_name}</span>
                    </div>
                    <Badge variant={activity.status === "completed" ? "outline" : activity.status === "running" ? "secondary" : "destructive"}>
                      {statusLabel(activity.status)}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <span>{activity.read_only ? "Read only" : "May change data"}</span>
                    {duration && <span className="inline-flex items-center gap-1"><Clock3 className="size-3" />{duration}</span>}
                    {!duration && activity.status === "running" && <span>In progress</span>}
                    {!duration && activity.status !== "running" && <span>No run time</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function ResponseDetails({
  reasoning,
  showReasoning,
  responseTimeMs,
  toolActivities,
  memorySaved,
}: {
  reasoning?: string;
  showReasoning: boolean;
  responseTimeMs?: number;
  toolActivities?: McpToolActivity[];
  memorySaved?: boolean;
}) {
  const visibleReasoning = showReasoning && reasoning?.trim() ? reasoning : undefined;
  const duration = formatResponseTime(responseTimeMs);
  const hasSavedMemory = memorySaved === true || toolActivities?.some(
    (activity) => activity.tool_name === "Save memory" && activity.status === "completed",
  ) === true;
  if (!visibleReasoning && !duration && !toolActivities?.length && !hasSavedMemory) return null;

  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
      {visibleReasoning && <ReasoningDisclosure text={visibleReasoning} className="mb-0" />}
      {duration && (
        <span
          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
          title="Time taken to respond"
          aria-label={`Response time: ${duration}`}
        >
          <Clock3 className="size-3" />
          {duration}
        </span>
      )}
      {hasSavedMemory && (
        <Badge variant="outline" className="inline-flex items-center gap-1 text-[11px]">
          <BookOpen className="size-3" /> Added to memory
        </Badge>
      )}
      <ToolActivityDetails activities={toolActivities} />
    </div>
  );
}

function conversationMetaOf(conversation: Conversation): any {
  if (!conversation.meta) return null;
  try {
    return JSON.parse(conversation.meta);
  } catch {
    return null;
  }
}

function directAgentIdOf(conversation: Conversation): string | null {
  const meta = conversationMetaOf(conversation);
  return !conversation.is_team && meta?.direct_agent_chat === true && typeof meta.agent_id === "string"
    ? meta.agent_id
    : null;
}

type SidebarConfirmation =
  | { kind: "delete-chat"; conversation: Conversation }
  | { kind: "clear-yarn-chat"; agent: Agent; conversation: Conversation }
  | { kind: "delete-yarn"; agent: Agent; conversation?: Conversation };

function mergeBrowserHandoffs(
  current: BrowserHandoffRequest[],
  incoming: BrowserHandoffRequest[],
): BrowserHandoffRequest[] {
  const merged = new Map(current.map((handoff) => [handoff.handoff_id, handoff]));
  for (const handoff of incoming) {
    const previous = merged.get(handoff.handoff_id);
    merged.set(handoff.handoff_id, previous
      ? {
          ...previous,
          ...handoff,
          action: handoff.action ?? previous.action,
          note: handoff.action ? handoff.note : previous.note ?? handoff.note,
        }
      : handoff);
  }
  return [...merged.values()].slice(-8);
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [allConversations, setAllConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [active, setActive] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [search, setSearch] = useState("");
  const [draftSeed, setDraftSeed] = useState<{ id: number; text: string } | null>(null);
  const [composerResetKey, setComposerResetKey] = useState(0);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [busyConversationId, setBusyConversationId] = useState<string | null>(null);
  const [pendingMcpApprovals, setPendingMcpApprovals] = useState<McpApprovalRequest[]>([]);
  const [secondMcpApprovalId, setSecondMcpApprovalId] = useState<string | null>(null);
  const [browserState, setBrowserState] = useState<BrowserTabState>({
    open: false,
    url: "",
    title: "",
    loading: false,
    error: "",
  });
  const [browserTabActive, setBrowserTabActive] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [workspaceToolsOpen, setWorkspaceToolsOpen] = useState(false);
  useEffect(() => {
    if (!workspaceToolsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setWorkspaceToolsOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [workspaceToolsOpen]);
  const [megathreadPetOpen, setMegathreadPetOpen] = useState(false);
  const [browserHandoffs, setBrowserHandoffs] = useState<BrowserHandoffRequest[]>([]);
  const [resolvingBrowserHandoffs, setResolvingBrowserHandoffs] = useState<string[]>([]);
  const [mcpApprovalClock, setMcpApprovalClock] = useState(() => Date.now());
  const [mcpActivities, setMcpActivities] = useState<McpToolActivity[]>([]);
  const [answeringMcpApprovals, setAnsweringMcpApprovals] = useState<string[]>([]);
  const hasPendingMcpApprovals = pendingMcpApprovals.length > 0;
  const [streamText, setStreamText] = useState("");
  const [reasoning, setReasoning] = useState("");
  const [handoffName, setHandoffName] = useState("");
  const [error, setError] = useState("");
  const [toastError, setToastError] = useState("");
  const [view, setView] = useState<View>("chat");
  const [createYarnRequested, setCreateYarnRequested] = useState(false);
  const [routeHash, setRouteHash] = useState(() => window.location.hash);
  const [canNavigateBack, setCanNavigateBack] = useState(false);
  const [canNavigateForward, setCanNavigateForward] = useState(false);
  const [toolbarActionsTarget, setToolbarActionsTarget] = useState<HTMLDivElement | null>(null);
  const [pageTitleOverride, setPageTitleOverride] = useState<{ view: View; routeHash: string; title: string } | null>(null);
  const [picker, setPicker] = useState<null | "attach" | "workspace">(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [renameConversationId, setRenameConversationId] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [usage, setUsage] = useState<ChatGPTUsage | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageRefreshing, setUsageRefreshing] = useState(false);
  const [usageError, setUsageError] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [externalAuthBridge, setExternalAuthBridge] = useState<null | "pending" | "done" | "error">(null);
  const [externalAuthPurpose, setExternalAuthPurpose] = useState<"sign-in" | "link">("sign-in");
  const [externalAuthMessage, setExternalAuthMessage] = useState("");
  const [pendingSidebarConfirmation, setPendingSidebarConfirmation] = useState<SidebarConfirmation | null>(null);
  const [openSidebarMenuId, setOpenSidebarMenuId] = useState<string | null>(null);
  const [sidebarConfirmationBusy, setSidebarConfirmationBusy] = useState(false);
  const [sidebarConfirmationError, setSidebarConfirmationError] = useState("");
  const [keepYarnSharedMemory, setKeepYarnSharedMemory] = useState(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const usageAccountId = account?.id;

  const refreshUsage = useCallback(async () => {
    setUsageRefreshing(true);
    try {
      const result = await api.chatGptUsage();
      setUsage(result);
      setUsageError("");
    } catch (reason) {
      setUsageError(reason instanceof Error ? reason.message : "Usage details could not be loaded.");
    } finally {
      setUsageLoading(false);
      setUsageRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!usageAccountId) {
      setUsage(null);
      setUsageError("");
      setUsageLoading(false);
      setUsageRefreshing(false);
      return;
    }
    setUsageLoading(true);
    void refreshUsage();
    const timer = window.setInterval(() => void refreshUsage(), 60_000);
    return () => window.clearInterval(timer);
  }, [usageAccountId, refreshUsage]);

  // agent selection
  const [agentId, setAgentId] = useState<string>("");
  const [launcherSpecialAgentId, setLauncherSpecialAgentId] = useState(() => {
    try { return localStorage.getItem("crewbot.special-yarn-launcher") || "crewbot-megathread"; }
    catch { return "crewbot-megathread"; }
  });
  const [teamMode, setTeamMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [leadId, setLeadId] = useState<string>("");
  const [teamTitle, setTeamTitle] = useState("");
  const [teamIcon, setTeamIcon] = useState("users");
  const [teamColor, setTeamColor] = useState("plum");
  const [teamInstructions, setTeamInstructions] = useState("");
  const [teamChatOnlyMemory, setTeamChatOnlyMemory] = useState(false);
  const [normalChatDesktopControlRequested, setNormalChatDesktopControlRequested] = useState(false);
  const [teamSettingsOpen, setTeamSettingsOpen] = useState(false);
  const [agentSettingsOpen, setAgentSettingsOpen] = useState(false);
  const [chatSettingsTitle, setChatSettingsTitle] = useState("");
  const [chatSettingsInstructions, setChatSettingsInstructions] = useState("");
  const [chatSettingsWorkspace, setChatSettingsWorkspace] = useState("");
  const [savingTeamSettings, setSavingTeamSettings] = useState(false);
  const [savingChatSettings, setSavingChatSettings] = useState(false);

  // team streaming
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [leadRun, setLeadRun] = useState<null | {
    agent_id?: string;
    name: string;
    color: string;
    text: string;
    reasoning: string;
    done: boolean;
    response_time_ms?: number;
    phase: "contributing" | "synthesizing";
  }>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeIdRef = useRef<string | null>(activeId);
  const runTokenRef = useRef(0);
  const resolvedMcpApprovalIdsRef = useRef(new Set<string>());
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollBox = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const toastTimer = useRef<number | null>(null);
  const routeHistoryRef = useRef<Array<{ id: number; hash: string }>>([
    { id: 0, hash: window.location.hash || "#/" },
  ]);
  const routeHistoryIndexRef = useRef(0);
  const routeHistoryIdRef = useRef(0);
  const workspaceSelectionRef = useRef({ view, routeHash, activeId });
  const stickRef = useRef(true);
  const openingAgentChatsRef = useRef(new Set<string>());
  const latestAgentChatOpenerRef = useRef<(agent: Agent) => Promise<void>>(async () => {});
  const latestMegathreadOpenerRef = useRef<() => Promise<void>>(async () => {});
  const latestSendRef = useRef<(text: string, mentionAgentId: string | null, clearDraft: () => void) => Promise<void>>(async () => {});
  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const box = scrollBox.current;
    if (!box) return;
    if (behavior === "smooth") box.scrollTo({ top: box.scrollHeight, behavior });
    else box.scrollTop = box.scrollHeight;
    stickRef.current = true;
    setShowScrollToBottom(false);
  }, []);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);
  const openAgentChat = useCallback((agent: Agent) => latestAgentChatOpenerRef.current(agent), []);
  const sendFromComposer = useCallback((text: string, mentionAgentId: string | null, clearDraft: () => void) => {
    void latestSendRef.current(text, mentionAgentId, clearDraft);
  }, []);

  useEffect(() => {
    const previous = workspaceSelectionRef.current;
    if (previous.view !== view || previous.routeHash !== routeHash || previous.activeId !== activeId) {
      setBrowserTabActive(false);
      workspaceSelectionRef.current = { view, routeHash, activeId };
    }
  }, [view, routeHash, activeId]);

  useEffect(() => {
    if (!account?.id) return;
    let cancelled = false;
    const register = async () => {
      try {
        const info = await api.serverInfo();
        if (!cancelled) {
          const { registerHeadlessServer } = await import("./serverRegistry");
          await registerHeadlessServer(info);
        }
      } catch {
        // Registration retries periodically; account sign-in and CrewBot remain usable
        // when the optional server directory is temporarily unavailable.
      }
    };
    void register();
    const interval = window.setInterval(() => void register(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [account?.id]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let sawStateEvent = false;
    let unlistenState: (() => void) | undefined;
    let unlistenActivate: (() => void) | undefined;
    const subscribe = async () => {
      try {
        const [stopState, stopActivate] = await Promise.all([
          listen<BrowserTabState>("crewbot-browser-state", (event) => {
            sawStateEvent = true;
            setBrowserState(event.payload);
          }),
          listen("crewbot-browser-activate", () => setBrowserTabActive(true)),
        ]);
        if (disposed) {
          stopState();
          stopActivate();
          return;
        }
        unlistenState = stopState;
        unlistenActivate = stopActivate;
        const { tab } = await api.browserState();
        if (!disposed && !sawStateEvent) setBrowserState(tab);
      } catch {
        // Browser controls are optional when the desktop bridge is unavailable.
      }
    };
    void subscribe();
    return () => {
      disposed = true;
      unlistenState?.();
      unlistenActivate?.();
    };
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlistenPet: (() => void) | undefined;
    void listen<{ visible: boolean }>("crewbot-megathread-pet-state", (event) => setMegathreadPetOpen(event.payload.visible)).then((stopPet) => {
      if (disposed) {
        stopPet();
        return;
      }
      unlistenPet = stopPet;
    }).catch(() => {
      // The floating companion is optional outside the native desktop shell.
    });
    return () => {
      disposed = true;
      unlistenPet?.();
    };
  }, []);
  const consumeDraftSeed = useCallback((id: number) => {
    setDraftSeed((current) => current?.id === id ? null : current);
  }, []);
  const openAttachmentPicker = useCallback(() => setPicker("attach"), []);

  const routeAddress = (hash: string) => `${window.location.pathname}${window.location.search}${hash}`;
  const routeHistoryState = (id: number) => ({
    ...(window.history.state && typeof window.history.state === "object" ? window.history.state : {}),
    crewbotNavigationEntryId: id,
  });
  const updateNavigationAvailability = () => {
    setCanNavigateBack(routeHistoryIndexRef.current > 0);
    setCanNavigateForward(routeHistoryIndexRef.current < routeHistoryRef.current.length - 1);
  };
  const navigateRoute = (target: string) => {
    const currentEntry = routeHistoryRef.current[routeHistoryIndexRef.current];
    const currentHash = window.location.hash || "#/";
    if (currentEntry?.hash === target) {
      if (currentHash !== target) {
        window.history.replaceState(routeHistoryState(currentEntry.id), "", routeAddress(target));
      }
      setRouteHash(target);
      updateNavigationAvailability();
      return;
    }

    const id = ++routeHistoryIdRef.current;
    const entries = routeHistoryRef.current.slice(0, routeHistoryIndexRef.current + 1);
    entries.push({ id, hash: target });
    routeHistoryRef.current = entries;
    routeHistoryIndexRef.current = entries.length - 1;
    window.history.pushState(routeHistoryState(id), "", routeAddress(target));
    setRouteHash(target);
    updateNavigationAvailability();
  };

  const agents = state?.agents || [];
  const regularAgents = agents.filter((agent) => !agent.is_special);
  const specialAgents = useMemo(() => agents.filter((agent) => agent.is_special), [agents]);
  const launcherSpecialAgent = specialAgents.find((agent) => agent.id === launcherSpecialAgentId)
    || specialAgents.find((agent) => agent.id === "crewbot-megathread")
    || specialAgents[0];
  useEffect(() => {
    if (specialAgents.length === 0) return;
    if (specialAgents.some((agent) => agent.id === launcherSpecialAgentId)) return;
    const preferred = specialAgents.find((agent) => agent.id === "crewbot-megathread") || specialAgents[0];
    setLauncherSpecialAgentId(preferred.id);
    try { localStorage.setItem("crewbot.special-yarn-launcher", preferred.id); } catch { /* preference is optional */ }
  }, [specialAgents, launcherSpecialAgentId]);
  useEffect(() => {
    const syncLauncher = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id === "string") setLauncherSpecialAgentId(id);
    };
    window.addEventListener("crewbot:special-yarn-launcher", syncLauncher);
    return () => window.removeEventListener("crewbot:special-yarn-launcher", syncLauncher);
  }, []);
  const localAccessAgents = useMemo(
    () => agents.filter((agent) => agent.local_access_enabled === true
      && (!agent.is_special || agent.id === "crewbot-megathread")),
    [agents],
  );

  const notifyError = (message: string) => {
    setError("");
    setToastError(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastError(""), 5000);
  };
  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
  }, []);

  const mentionAgents = teamMode ? regularAgents.filter((a) => teamIds.includes(a.id)) : regularAgents;

  const loadConversations = async (q?: string) => {
    const res = await api.conversations(q || undefined);
    setConversations(res.conversations);
    if (q) {
      const all = await api.conversations();
      setAllConversations(all.conversations);
    } else {
      setAllConversations(res.conversations);
    }
  };

  const refresh = async () => {
    const s = await api.state();
    setState(s);
  };

  useEffect(() => {
    const initialHash = window.location.hash || "#/";
    routeHistoryRef.current = [{ id: 0, hash: initialHash }];
    routeHistoryIndexRef.current = 0;
    routeHistoryIdRef.current = 0;
    window.history.replaceState(routeHistoryState(0), "", routeAddress(initialHash));
    setCanNavigateBack(false);
    setCanNavigateForward(false);

    const externalCallback = !isTauri()
      ? window.location.hash.match(/^#\/auth\/google-callback(?:\?(.*))?$/)
      : null;
    const completionRoute = window.location.hash.match(/^#\/auth\/google-complete(?:\?(.*))?$/);
    if (completionRoute && window.location.search) {
      const callbackUrl = new URL(window.location.href);
      const oauthError = callbackUrl.searchParams.get("error");
      if (oauthError) {
        const purpose = new URLSearchParams(completionRoute[1] || "").get("mode") === "link" ? "link" : "sign-in";
        callbackUrl.searchParams.delete("error");
        callbackUrl.searchParams.delete("error_description");
        window.history.replaceState(window.history.state, "", callbackUrl);
        setExternalAuthPurpose(purpose);
        setExternalAuthMessage(googleOAuthErrorMessage(oauthError, purpose));
        setExternalAuthBridge("error");
        setAuthReady(true);
        return;
      }
    }
    if (externalCallback) {
      const callbackParams = new URLSearchParams(externalCallback[1] || "");
      const state = callbackParams.get("state");
      const purpose = callbackParams.get("mode") === "link" ? "link" : "sign-in";
      const callbackUrl = new URL(window.location.href);
      const oauthError = callbackUrl.searchParams.get("error");
      const verifier = callbackUrl.searchParams.get("neon_auth_session_verifier");
      callbackUrl.searchParams.delete("neon_auth_session_verifier");
      callbackUrl.searchParams.delete("error");
      callbackUrl.searchParams.delete("error_description");
      callbackUrl.hash = purpose === "link" ? "#/auth/google-complete?mode=link" : "#/auth/google-complete";
      window.history.replaceState(window.history.state, "", callbackUrl);
      setExternalAuthPurpose(purpose);
      setExternalAuthMessage("");
      setExternalAuthBridge("pending");
      setAuthReady(true);
      if (oauthError) {
        setExternalAuthMessage(googleOAuthErrorMessage(oauthError, purpose));
        setExternalAuthBridge("error");
        return;
      }
      if (!state || !verifier) {
        setExternalAuthMessage(purpose === "link"
          ? "Return to CrewBot and try connecting Google again."
          : "Return to CrewBot and try Google sign-in again.");
        setExternalAuthBridge("error");
        return;
      }
      void api.completeGoogleOAuthHandoff(state, verifier)
        .then(async () => {
          if (purpose === "link") {
            const deadline = Date.now() + 15_000;
            let linkedAccount: Account | null = null;
            while (!linkedAccount && Date.now() < deadline) {
              const handoff = await api.googleOAuthHandoff(state).catch(() => null);
              if (handoff?.status === "completed" && handoff.account) {
                linkedAccount = handoff.account;
              } else if (handoff?.status === "expired") {
                const current = await api.me().catch(() => null);
                if (current?.account.linked_providers?.includes("google")) {
                  linkedAccount = current.account;
                }
              }
              if (!linkedAccount) await new Promise((resolve) => window.setTimeout(resolve, 500));
            }
            if (!linkedAccount?.linked_providers?.includes("google")) {
              throw new Error("CrewBot could not confirm that Google was connected. Return to CrewBot and try again.");
            }
            setAccount(linkedAccount);
            setView("account");
            setRouteHash("#/account");
            routeHistoryRef.current = [{ id: 0, hash: "#/account" }];
            routeHistoryIndexRef.current = 0;
            routeHistoryIdRef.current = 0;
            window.history.replaceState(routeHistoryState(0), "", routeAddress("#/account"));
            setCanNavigateBack(false);
            setCanNavigateForward(false);
            setExternalAuthBridge(null);
            return;
          }
          setExternalAuthBridge("done");
        })
        .catch((err: unknown) => {
          setExternalAuthMessage(err instanceof Error ? err.message : "Google sign-in could not be confirmed. Please try again.");
          setExternalAuthBridge("error");
        });
      return;
    }

    (async () => {
      try {
        // CrewBot's local API owns persistent account cookies. Keep direct Neon
        // sessions as a fallback for accounts created by older CrewBot versions.
        let currentAccount: Account | null = null;
        try {
          currentAccount = (await api.me()).account;
        } catch {
          const { getSignedInAccount } = await import("./auth");
          currentAccount = await getSignedInAccount().catch(() => null);
        }
        if (!currentAccount) throw new Error("No active CrewBot account session.");
        setAccount(currentAccount);
        if (currentAccount.email_verified === false) {
          setView("account");
          setRouteHash("#/account");
          routeHistoryRef.current = [{ id: 0, hash: "#/account" }];
          routeHistoryIndexRef.current = 0;
          routeHistoryIdRef.current = 0;
          window.history.replaceState(routeHistoryState(0), "", routeAddress("#/account"));
          setCanNavigateBack(false);
          setCanNavigateForward(false);
          return;
        }
        const h = window.location.hash || "#/";
        setRouteHash(h);
        if (h === "#/settings") setView("settings");
        else if (h === "#/usage") setView("usage");
        else if (h === "#/team/new") setView("team-setup");
        else if (h === "#/providers" || h === "#/agents" || h === "#/yarns") setView("providers");
        else if (h === "#/integrations" || h === "#/integrations/skills" || h === "#/integrations/agents") setView("integrations");
        else if (h.startsWith("#/integrations/")) setView("integration-detail");
        else if (h === "#/account") setView("account");
        const m = h.match(/^#\/c\/(.+)$/);
        if (m) {
          const conversationId = decodeURIComponent(m[1]);
          activeIdRef.current = conversationId;
          setActiveId(conversationId);
        }
        const s = await api.state();
        setState(s);
        if (s.agents[0]) {
          const defaultId = s.settings.default_agent_id || s.agents[0].id;
          setAgentId((id) => id || defaultId);
          setLeadId((id) => id || defaultId);
          if (h === "#/team/new") {
            setTeamMode(true);
            const roster = s.agents.filter((agent) => !agent.is_special);
            setTeamIds([defaultId, ...roster.map((agent) => agent.id).filter((id) => id !== defaultId)].slice(0, 2));
          }
        }
        await loadConversations();
      } catch {
        setAccount(null);
        setView("account");
        activeIdRef.current = null;
        setActiveId(null);
        routeHistoryRef.current = [{ id: 0, hash: "#/account" }];
        routeHistoryIndexRef.current = 0;
        routeHistoryIdRef.current = 0;
        window.history.replaceState(routeHistoryState(0), "", routeAddress("#/account"));
        setCanNavigateBack(false);
        setCanNavigateForward(false);
      } finally {
        setAuthReady(true);
      }
    })();
  }, []);

  useEffect(() => {
    const syncRoute = () => {
      const hash = window.location.hash || "#/";
      const historyEntryId = window.history.state?.crewbotNavigationEntryId;
      const matchingIndex = routeHistoryRef.current.findIndex(
        (entry) => entry.id === historyEntryId && entry.hash === hash,
      );
      if (matchingIndex >= 0) {
        routeHistoryIndexRef.current = matchingIndex;
      } else {
        const id = ++routeHistoryIdRef.current;
        const entries = routeHistoryRef.current.slice(0, routeHistoryIndexRef.current + 1);
        entries.push({ id, hash });
        routeHistoryRef.current = entries;
        routeHistoryIndexRef.current = entries.length - 1;
        window.history.replaceState(routeHistoryState(id), "", routeAddress(hash));
      }
      updateNavigationAvailability();
      setRouteHash(hash);
      if (hash === "#/settings") setView("settings");
      else if (hash === "#/usage") setView("usage");
      else if (hash === "#/team/new") setView("team-setup");
      else if (hash === "#/providers" || hash === "#/agents" || hash === "#/yarns") setView("providers");
      else if (hash === "#/integrations" || hash === "#/integrations/skills" || hash === "#/integrations/agents") setView("integrations");
      else if (hash.startsWith("#/integrations/")) setView("integration-detail");
      else if (hash === "#/account") setView("account");
      else if (hash.startsWith("#/c/")) {
        setView("chat");
        const conversationId = decodeURIComponent(hash.slice("#/c/".length));
        activeIdRef.current = conversationId;
        setActiveId(conversationId);
      } else if (hash === "#/") {
        setView("chat");
        activeIdRef.current = null;
        setActiveId(null);
      }
    };
    window.addEventListener("hashchange", syncRoute);
    window.addEventListener("popstate", syncRoute);
    return () => {
      window.removeEventListener("hashchange", syncRoute);
      window.removeEventListener("popstate", syncRoute);
    };
  }, []);

  useEffect(() => {
    if (authReady && !account && view !== "account") setView("account");
  }, [account, authReady, view]);

  useEffect(() => {
    if (!authReady || !account) return;
    const target =
      view === "settings"
        ? "#/settings"
        : view === "usage"
          ? "#/usage"
        : view === "team-setup"
          ? "#/team/new"
        : view === "providers"
          ? routeHash === "#/agents" || routeHash === "#/yarns" ? "#/agents" : "#/providers"
          : view === "integrations"
            ? routeHash === "#/integrations/skills" || routeHash === "#/integrations/agents" ? routeHash : "#/integrations"
            : view === "integration-detail"
              ? routeHash.startsWith("#/integrations/") && routeHash !== "#/integrations/skills" && routeHash !== "#/integrations/agents"
                ? routeHash
                : "#/integrations/github"
              : view === "account"
                ? "#/account"
                : activeId
                  ? `#/c/${activeId}`
                  : "#/";
    if (window.location.hash !== target) {
      navigateRoute(target);
    }
  }, [activeId, view, authReady, account, routeHash]);

  useEffect(() => {
    if (!activeId) {
      setActive(null);
      setMessages([]);
      stickRef.current = true;
      setShowScrollToBottom(false);
      return;
    }
    (async () => {
      try {
        const res = await api.conversation(activeId);
        setActive(res.conversation);
        stickRef.current = true;
        setMessages(res.messages);
        setTeamMode(!!res.conversation.is_team);
        setTeamTitle(res.conversation.title);
        setTeamIcon(res.team_settings?.icon || res.conversation.team_icon || "users");
        setTeamColor(res.team_settings?.color || res.conversation.team_color || "plum");
        setTeamInstructions(res.team_settings?.instructions || "");
        setTeamChatOnlyMemory(res.team_settings?.chat_only_memory || false);
        setTeamSettingsOpen(false);
        setAgentSettingsOpen(false);
        setChatSettingsTitle(res.conversation.title || "");
        setChatSettingsInstructions(res.conversation.system_prompt || "");
        setChatSettingsWorkspace(res.conversation.workspace || "");
        setTeamIds(res.conversation.is_team ? res.team_settings?.roster_ids || [] : []);
        if (res.conversation.is_team && res.team_settings?.lead_agent_id) setLeadId(res.team_settings.lead_agent_id);
        const meta = res.conversation.meta
          ? JSON.parse(res.conversation.meta)
          : null;
        if (meta?.agent_id) setAgentId(meta.agent_id);
      } catch {
        activeIdRef.current = null;
        setActiveId(null);
      }
    })();
  }, [activeId]);

  useEffect(() => {
    if (!authReady || !account) return;
    const t = setTimeout(() => loadConversations(search), 220);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, authReady, account]);

  useLayoutEffect(() => {
    if (view !== "chat") return;
    const box = scrollBox.current;
    if (!box) return;
    const syncScrollPosition = () => {
      if (!box.isConnected) return;
      if (stickRef.current) box.scrollTop = box.scrollHeight;
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
      const shouldShow = !atBottom && box.scrollHeight > box.clientHeight + 1;
      setShowScrollToBottom((current) => current === shouldShow ? current : shouldShow);
    };
    syncScrollPosition();
    const frame = window.requestAnimationFrame(syncScrollPosition);
    return () => window.cancelAnimationFrame(frame);
  }, [view, activeId, messages, streamText, reasoning, runs, leadRun, mcpActivities, pendingMcpApprovals]);

  useEffect(() => {
    if (view !== "chat") return;
    const content = scrollBox.current?.firstElementChild;
    if (!content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const box = scrollBox.current;
      if (box && stickRef.current) box.scrollTop = box.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [view, activeId]);

  useEffect(() => {
    if (!busy) return;
    let disposed = false;
    const runId = runTokenRef.current;
    const refreshPendingApprovals = async () => {
      try {
        const [{ requests }, { requests: handoffs }] = await Promise.all([
          api.pendingMcpApprovals(),
          api.pendingBrowserHandoffs(),
        ]);
        if (disposed || runTokenRef.current !== runId) return;
        const visibleConversationId = activeIdRef.current;
        const recoveredMessages = requests
          .filter((request) => request.conversation_id === visibleConversationId && request.message)
          .map((request) => request.message as Message);
        if (recoveredMessages.length > 0) {
          setMessages((current) => {
            if (activeIdRef.current !== visibleConversationId) return current;
            const knownIds = new Set(current.map((message) => message.id));
            const missing = recoveredMessages.filter((message) => !knownIds.has(message.id));
            return missing.length > 0 ? [...current, ...missing] : current;
          });
        }
        setPendingMcpApprovals(
          requests.filter((request) => !resolvedMcpApprovalIdsRef.current.has(request.approval_id)),
        );
        setSecondMcpApprovalId(
          requests.find((request) => request.first_approval_received)?.approval_id || null,
        );
        setBrowserHandoffs((current) => mergeBrowserHandoffs(current, handoffs));
      } catch {
        // Keep the live stream path working if the recovery request is unavailable.
      }
    };
    void refreshPendingApprovals();
    const interval = window.setInterval(() => void refreshPendingApprovals(), 1500);
    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, [busy]);

  useEffect(() => {
    if (!hasPendingMcpApprovals) return;
    setMcpApprovalClock(Date.now());
    const interval = window.setInterval(() => setMcpApprovalClock(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [hasPendingMcpApprovals]);

  // keep selection valid as agents are added/removed
  useEffect(() => {
    if (agents.length === 0) return;
    if (!agents.some((a) => a.id === agentId)) setAgentId(state?.settings.default_agent_id || agents[0].id);
    if (!agents.some((a) => a.id === leadId)) setLeadId(state?.settings.default_agent_id || agents[0].id);
    setTeamIds((ids) => ids.filter((id) => regularAgents.some((a) => a.id === id)).slice(0, 4));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.agents, state?.settings.default_agent_id]);

  const onScroll = () => {
    const el = scrollBox.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    stickRef.current = atBottom;
    const shouldShow = !atBottom && el.scrollHeight > el.clientHeight + 1;
    setShowScrollToBottom((current) => current === shouldShow ? current : shouldShow);
  };

  const resetStreams = useCallback(() => {
    setStreamText("");
    setReasoning("");
    setHandoffName("");
    setRuns({});
    setLeadRun(null);
    setPendingMcpApprovals([]);
    setSecondMcpApprovalId(null);
    resolvedMcpApprovalIdsRef.current.clear();
    setMcpActivities([]);
    setAnsweringMcpApprovals([]);
    setBrowserHandoffs([]);
    setResolvingBrowserHandoffs([]);
  }, []);

  const updateMcpApprovalMessage = useCallback((
    approvalId: string,
    status: NonNullable<McpApprovalRequest["status"]>,
    firstApprovalReceived?: boolean,
    allowForTask?: boolean,
  ) => {
    setMessages((current) => current.map((message) => {
      const meta = metaOf(message);
      const approval = meta?.mcp_approval;
      if (approval?.approval_id !== approvalId) return message;
      return {
        ...message,
        meta: JSON.stringify({
          ...meta,
          mcp_approval: {
            ...approval,
            status,
            ...(firstApprovalReceived === undefined ? {} : { first_approval_received: firstApprovalReceived }),
            ...(allowForTask === undefined ? {} : { allow_for_task: allowForTask }),
          },
        }),
      };
    }));
  }, []);

  const decideMcpApproval = useCallback(async (
    request: McpApprovalRequest,
    approved: boolean,
    allowForTask = false,
    confirmed = false,
  ) => {
    if (answeringMcpApprovals.includes(request.approval_id)) return;
    setAnsweringMcpApprovals((ids) => [...ids, request.approval_id]);
    try {
      const response = await api.decideMcpApproval(request.approval_id, approved, allowForTask, confirmed);
      if (response.second_confirmation_required) {
        updateMcpApprovalMessage(request.approval_id, "pending", true);
        setSecondMcpApprovalId(request.approval_id);
        setPendingMcpApprovals((requests) => requests.map((item) => item.approval_id === request.approval_id
          ? { ...item, first_approval_received: true }
          : item));
        return;
      }
      updateMcpApprovalMessage(request.approval_id, approved ? "approved" : "denied", request.first_approval_received, allowForTask);
      resolvedMcpApprovalIdsRef.current.add(request.approval_id);
      setSecondMcpApprovalId((current) => current === request.approval_id ? null : current);
      setPendingMcpApprovals((requests) => requests.filter((item) => item.approval_id !== request.approval_id));
    } catch (e: any) {
      notifyError(e?.message || "Could not send the tool approval decision.");
    } finally {
      setAnsweringMcpApprovals((ids) => ids.filter((id) => id !== request.approval_id));
    }
  }, [answeringMcpApprovals, updateMcpApprovalMessage]);

  const startNewChat = () => {
    runTokenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setBusyConversationId(null);
    resetStreams();
    activeIdRef.current = null;
    setActiveId(null);
    setActive(null);
    setMessages([]);
    setAttachments([]);
    setDraftSeed(null);
    setComposerResetKey((key) => key + 1);
    setError("");
    setTeamMode(false);
    setTeamIds([]);
    setTeamTitle("");
    setTeamIcon("users");
    setTeamColor("plum");
    setTeamInstructions("");
    setTeamChatOnlyMemory(false);
    setTeamSettingsOpen(false);
    setAgentSettingsOpen(false);
    setChatSettingsTitle("");
    setChatSettingsInstructions("");
    setChatSettingsWorkspace("");
    setAgentId(state?.settings.default_agent_id || agents[0]?.id || "");
    setView("chat");
    taRef.current?.focus();
  };

  const startYarnCreation = () => {
    setCreateYarnRequested(true);
    navigateProviders("#/agents");
  };

  const startNewTeamSetup = () => {
    abortRef.current?.abort();
    setBusy(false);
    setBusyConversationId(null);
    resetStreams();
    activeIdRef.current = null;
    setActiveId(null);
    setActive(null);
    setMessages([]);
    setAttachments([]);
    setDraftSeed(null);
    setComposerResetKey((key) => key + 1);
    setError("");
    const defaultId = state?.settings.default_agent_id || regularAgents[0]?.id || "";
    const initialRoster = [defaultId, ...regularAgents.map((agent) => agent.id).filter((id) => id !== defaultId)].filter(Boolean).slice(0, 2);
    setTeamMode(true);
    setTeamIds(initialRoster);
    setLeadId(initialRoster.includes(defaultId) ? defaultId : initialRoster[0] || "");
    setTeamTitle("");
    setTeamIcon("users");
    setTeamColor("plum");
    setTeamInstructions("");
    setTeamChatOnlyMemory(false);
    setTeamSettingsOpen(false);
    setAgentSettingsOpen(false);
    setView("team-setup");
  };

  const chooseAgent = (id: string) => {
    if (activeId) return;
    setAgentId(id);
    if (!active?.is_team) setTeamMode(false);
  };

  const saveAgentModelConfig = async (id: string, payload: AgentModelConfig) => {
    await api.updateAgent(id, payload);
    setState(await api.state());
  };

  const saveChatSettings = async () => {
    if (savingChatSettings) return;
    setSavingChatSettings(true);
    try {
      let conversationId = activeId;
      if (!conversationId) {
        const created = await api.create({
          title: chatSettingsTitle.trim() || "New chat",
          agent_id: agentId || selectedAgent?.id,
          workspace: chatSettingsWorkspace || state?.settings.workspace || state?.home,
        });
        conversationId = created.conversation.id;
        activeIdRef.current = conversationId;
        setActiveId(conversationId);
        setTeamMode(false);
      }
      if (conversationId) {
        const update: Record<string, unknown> = {
          title: chatSettingsTitle.trim() || active?.title || "New chat",
          system_prompt: chatSettingsInstructions,
          workspace: chatSettingsWorkspace,
        };
        if (!activeId) update.agent_id = agentId;
        await api.update(conversationId, update);
        const refreshed = await api.conversation(conversationId);
        setActive(refreshed.conversation);
        setMessages(refreshed.messages);
        setChatSettingsTitle(refreshed.conversation.title || "");
        setChatSettingsInstructions(refreshed.conversation.system_prompt || "");
        setChatSettingsWorkspace(refreshed.conversation.workspace || "");
        await loadConversations(search);
      }
      setAgentSettingsOpen(false);
    } catch (e: any) {
      notifyError(e?.message || "Could not save chat settings.");
    } finally {
      setSavingChatSettings(false);
    }
  };

  const selectedAgent: Agent | undefined =
    agents.find((a) => a.id === agentId) || agents[0];

  const screenAgentIds = useMemo(
    () => teamMode ? teamIds.slice(0, 4) : selectedAgent ? [selectedAgent.id] : [],
    [teamMode, teamIds, selectedAgent?.id],
  );
  const screenSession = useScreenSession({ conversationId: activeId, agentIds: screenAgentIds });
  const screenAgentsSupportImages = screenAgentIds.length > 0
    && (teamMode
      ? screenAgentIds.some((id) => agents.find((agent) => agent.id === id)?.supports_images === true)
      : agents.find((agent) => agent.id === screenAgentIds[0])?.supports_images === true);
  useEffect(() => {
    setNormalChatDesktopControlRequested(false);
  }, [activeId, teamMode]);
  useEffect(() => {
    if (view !== "chat" && screenSession.running) void screenSession.stop();
  }, [view, screenSession.running, screenSession.stop]);

  const openAgentChatImpl = async (agent: Agent) => {
    if (agent.id === "crewbot-megathread") {
      await latestMegathreadOpenerRef.current();
      return;
    }
    if (openingAgentChatsRef.current.has(agent.id)) return;
    openingAgentChatsRef.current.add(agent.id);
    try {
      let target = allConversations.find((conversation) => directAgentIdOf(conversation) === agent.id);
      if (!target) {
        const latest = await api.conversations();
        setAllConversations(latest.conversations);
        if (!search) setConversations(latest.conversations);
        target = latest.conversations.find((conversation) => directAgentIdOf(conversation) === agent.id);
      }
      if (!target) {
        const created = await api.create({
          title: agent.name,
          agent_id: agent.id,
          direct_agent_chat: true,
          workspace: state?.settings.workspace,
        });
        target = created.conversation;
        void loadConversations();
      }

      if (target.id === activeId) {
        setAgentId(agent.id);
      } else {
        runTokenRef.current += 1;
        abortRef.current?.abort();
        abortRef.current = null;
        setBusy(false);
        setBusyConversationId(null);
        resetStreams();
        setActive(target);
        setMessages([]);
        setAttachments([]);
        setDraftSeed(null);
        setComposerResetKey((key) => key + 1);
        setError("");
        setTeamMode(false);
        setTeamIds([]);
        setTeamTitle("");
        setTeamSettingsOpen(false);
        setAgentSettingsOpen(false);
        setAgentId(agent.id);
        activeIdRef.current = target.id;
        setActiveId(target.id);
      }
      setSearch("");
      setView("chat");
    } catch (e: any) {
      notifyError(e?.message || `Could not open a chat with ${agent.name}.`);
    } finally {
      openingAgentChatsRef.current.delete(agent.id);
    }
  };
  latestAgentChatOpenerRef.current = openAgentChatImpl;

  const saveTeamSettings = async () => {
    if (savingTeamSettings) return;
    const keepSettingsOpen = teamSettingsOpen;
    if (teamIds.length === 0) {
      notifyError("Select at least one Agent for this team.");
      return;
    }
    setSavingTeamSettings(true);
    try {
      const title = teamTitle.trim() || active?.title || "Team chat";
      let conversationId = activeId;
      if (!conversationId) {
        const created = await api.create({
          title,
          agent_id: state?.settings.default_agent_id || selectedAgent?.id,
          workspace: active?.workspace || state?.settings.workspace,
        });
        conversationId = created.conversation.id;
      }
      const update: Record<string, unknown> = {
        title,
        team_icon: teamIcon,
        team_color: teamColor,
        team_instructions: teamInstructions,
        team_chat_only_memory: teamChatOnlyMemory,
      };
      if (!activeId) {
        update.team_agent_ids = teamIds.slice(0, 4);
        update.team_lead_agent_id = (teamIds.includes(leadId) ? leadId : teamIds[0]) || undefined;
      }
      await api.update(conversationId, update);
      const refreshed = await api.conversation(conversationId);
      setActive(refreshed.conversation);
      setMessages(refreshed.messages);
      setTeamTitle(refreshed.conversation.title);
      setTeamIcon(refreshed.team_settings?.icon || teamIcon);
      setTeamColor(refreshed.team_settings?.color || teamColor);
      setTeamInstructions(refreshed.team_settings?.instructions ?? teamInstructions);
      setTeamChatOnlyMemory(refreshed.team_settings?.chat_only_memory || false);
      setTeamMode(true);
      setTeamSettingsOpen(keepSettingsOpen);
      setAgentSettingsOpen(false);
      setTeamIds(refreshed.team_settings?.roster_ids || teamIds.slice(0, 4));
      setLeadId(refreshed.team_settings?.lead_agent_id || (teamIds.includes(leadId) ? leadId : teamIds[0]));
      if (conversationId !== activeId) {
        activeIdRef.current = conversationId;
        setActiveId(conversationId);
        setView("chat");
      } else if (view === "team-setup") {
        setView("chat");
      }
      await loadConversations(search);
    } catch (e: any) {
      notifyError(e.message || String(e));
    } finally {
      setSavingTeamSettings(false);
    }
  };

  const mentionInText = (value: string, agent: Agent) => {
    const lower = value.toLocaleLowerCase();
    const token = `@${agent.name.trim()}`.toLocaleLowerCase();
    let from = 0;
    while (from < lower.length) {
      const index = lower.indexOf(token, from);
      if (index < 0) return false;
      const before = lower[index - 1];
      const after = lower[index + token.length];
      if ((!before || /\s/.test(before)) && (!after || /[\s,:.!?;)]/.test(after))) return true;
      from = index + token.length;
    }
    return false;
  };

  // Match the longest team-member name at an @ token, including multiword names.
  const mentionedAgent = (value: string) => {
    const lower = value.toLocaleLowerCase();
    return mentionAgents
      .flatMap((agent) => {
        const token = `@${agent.name.trim()}`.toLocaleLowerCase();
        const index = lower.indexOf(token);
        if (index < 0) return [];
        const before = lower[index - 1];
        const after = lower[index + token.length];
        if ((before && !/\s/.test(before)) || (after && !/[\s,:.!?;)]/.test(after))) return [];
        return [{ agent, index }];
      })
      .sort((a, b) => a.index - b.index || b.agent.name.length - a.agent.name.length)[0];
  };

  const send = async (
    draftText: string,
    selectedMentionAgentId: string | null,
    clearDraft: () => void,
  ) => {
    const text = draftText.trim();
    if (!text && attachments.length === 0) return;
    if (busy) {
      // One generation at a time. Starting a message in another chat stops the
      // previous one instead of showing it as running everywhere.
      if (busyConversationId === activeId) return;
      runTokenRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      resetStreams();
    }
    if (agents.length === 0) {
      setView("providers");
      notifyError("Add a provider and an Agent first.");
      return;
    }
    if (!selectedAgent) {
      setView("providers");
      notifyError("Choose an Agent first.");
      return;
    }
    const typedMention = text.trimStart().startsWith("@");
    const mentionMatch = mentionedAgent(text);
    const typedAgent = mentionMatch?.agent;
    const suggestionAgent = selectedMentionAgentId
      ? mentionAgents.find((agent) => agent.id === selectedMentionAgentId && mentionInText(text, agent))
      : undefined;
    // The earliest explicit @mention identifies the speaker. A stale
    // autocomplete selection for a later teammate must not reverse a handoff.
    const targetAgent = typedAgent || suggestionAgent || selectedAgent;
    if (screenSession.running && !teamMode && targetAgent.id !== screenAgentIds[0]) {
      notifyError("This screen session is scoped to the selected Agent. Stop it or open a chat with the mentioned Agent.");
      return;
    }
    if (typedMention && !suggestionAgent && !typedAgent) {
      const audience = teamMode ? "this team's roster" : "your configured Agents";
      notifyError(`I couldn't match “${text.trimStart().slice(1).split(/[,:\n]/, 1)[0].trim()}” to ${audience}. Select one from the @ suggestions.`);
      return;
    }
    const explicitAgent = !!suggestionAgent || !!typedAgent;
    const team = teamMode;
    if (team && teamIds.length === 0) {
      notifyError("This team has no selected Agents. Open team settings and choose its roster.");
      return;
    }
    if (team && explicitAgent && !teamIds.includes(targetAgent.id)) {
      notifyError("That Agent is not part of this team's roster.");
      return;
    }
    const routeAgent = typedAgent || suggestionAgent;
    const leadingMention = routeAgent && text.trimStart().toLocaleLowerCase().startsWith(`@${routeAgent.name.trim().toLocaleLowerCase()}`);
    const routedText = leadingMention
      ? text.trimStart().slice(routeAgent.name.trim().length + 1).replace(/^(?:[:,])?\s*/, "")
      : text;
    if (!team && !targetAgent.model) {
      setView("providers");
      notifyError("This Agent has no model. Fix it in Providers.");
      return;
    }

    setError("");
    const atts = attachments;
    const optimisticId = "tmp-" + Date.now();
    const optimistic: Message = {
      id: optimisticId,
      conversation_id: activeId || "",
      role: "user",
      content: text,
      created_at: Math.floor(Date.now() / 1000),
      meta: JSON.stringify({
        display: text,
        routed_agent_name: explicitAgent ? targetAgent.name : undefined,
        routed_agent_id: explicitAgent ? targetAgent.id : undefined,
        attachments: atts.map((a) => ({ name: a.name, path: a.path })),
      }),
    };
    setMessages((m) => [...m, optimistic]);
    clearDraft();
    setAttachments([]);
    const runId = ++runTokenRef.current;
    setBusy(true);
    setBusyConversationId(activeId);
    resetStreams();
    stickRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    let createdId: string | null = null;
    let gotError = "";
    let gotDone = false;
    let gotText = false;
    let gotAgentError = false;
    let requestStarted = false;
    let restoredUnsentDraft = false;
    const restoreUnsentDraft = (reason = "The message was not sent.") => {
      if (requestStarted || restoredUnsentDraft || runTokenRef.current !== runId || activeIdRef.current !== activeId) return;
      restoredUnsentDraft = true;
      setMessages((current) => current.map((message) => message.id === optimisticId
        ? { ...message, meta: JSON.stringify({ ...(metaOf(message) || {}), failed: true, failure_reason: reason }) }
        : message));
      setDraftSeed({ id: Date.now(), text });
      setAttachments((current) => {
        const existingPaths = new Set(current.map((attachment) => attachment.path));
        return [...current, ...atts.filter((attachment) => !existingPaths.has(attachment.path))];
      });
    };
    let lastEventAt = Date.now();
    let watchdog = 0;
    const streamSilenceTimeoutMs = 6 * 60 * 1000;
    const armWatchdog = () => {
      lastEventAt = Date.now();
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => {
        if (Date.now() - lastEventAt < streamSilenceTimeoutMs) return;
        gotError =
          "The model sent nothing for 6 minutes, so I stopped waiting. Try another model or provider.";
        setError(gotError);
        restoreUnsentDraft(gotError);
        controller.abort();
      }, streamSilenceTimeoutMs);
    };
    armWatchdog();

    const onEvent = (ev: StreamEvent) => {
      if (runTokenRef.current !== runId) return;
      armWatchdog();
      switch (ev.type) {
        case "browser_handoff_required": {
          const handoff = ev as unknown as BrowserHandoffRequest;
          setBrowserHandoffs((current) => mergeBrowserHandoffs(current, [handoff]));
          setBrowserTabActive(false);
          if (activeIdRef.current === (createdId || activeId)) {
            stickRef.current = true;
            scrollToBottom("auto");
          }
          break;
        }
        case "browser_handoff_resolved": {
          const handoffId = String(ev.handoff_id || "");
          const action = ev.action as BrowserHandoffAction | "expired" | undefined;
          setBrowserHandoffs((current) => current.map((handoff) => handoff.handoff_id === handoffId
            ? { ...handoff, action, note: typeof ev.note === "string" ? ev.note : "" }
            : handoff));
          break;
        }
        case "mcp_approval_required": {
          // Approval lives in the chat. Browser tool calls can activate the
          // separate webview, so return here before showing the decision broadcast.
          setBrowserTabActive(false);
          const request = ev as unknown as McpApprovalRequest & { message?: Message };
          setPendingMcpApprovals((requests) => {
            return [...requests.filter((item) => item.approval_id !== request.approval_id), request];
          });
          if (request.message && (request.conversation_id === createdId || request.conversation_id === activeIdRef.current)) {
            setMessages((current) => current.some((message) => message.id === request.message?.id)
              ? current
              : [...current, request.message as Message]);
          }
          break;
        }
        case "mcp_approval_resolved": {
          const approvalId = String(ev.approval_id || "");
          const status = ev.status as NonNullable<McpApprovalRequest["status"]>;
          if (approvalId && ["approved", "denied", "expired", "cancelled"].includes(status)) {
            updateMcpApprovalMessage(approvalId, status);
            resolvedMcpApprovalIdsRef.current.add(approvalId);
            setPendingMcpApprovals((requests) => requests.filter((request) => request.approval_id !== approvalId));
            setSecondMcpApprovalId((current) => current === approvalId ? null : current);
          }
          break;
        }
        case "mcp_tool_activity":
          setMcpActivities((items) => {
            const activity = ev as unknown as McpToolActivity;
            const existing = items.findIndex((item) => item.call_id === activity.call_id);
            if (existing < 0) return [...items, activity];
            const next = items.slice();
            next[existing] = activity;
            return next;
          });
          break;
        case "memory_saved": {
          const messageId = typeof ev.message_id === "string" ? ev.message_id : "";
          if (messageId) {
            setMessages((current) => current.map((message) =>
              message.id === messageId ? withMemorySaved(message) : message,
            ));
          }
          break;
        }
        case "mcp_unavailable":
          notifyError(ev.message || "The built-in MCP server is unavailable; this Agent will continue without live tool access.");
          break;
        case "start":
          requestStarted = true;
          createdId = ev.conversation_id;
          setBusyConversationId(ev.conversation_id);
          if (activeIdRef.current === null || activeIdRef.current === ev.conversation_id) {
            activeIdRef.current = ev.conversation_id;
            setActiveId(ev.conversation_id);
          }
          loadConversations(search);
          if (Array.isArray(ev.assigned_agents)) {
            setMessages((current) =>
              current.map((message) => {
                if (message.id !== optimisticId && message.id !== ev.message_id) return message;
                const meta = metaOf(message) || {};
                return {
                  ...message,
                  meta: JSON.stringify({ ...meta, assigned_agents: ev.assigned_agents }),
                };
              }),
            );
          }
          if (Array.isArray(ev.team)) {
            const next: Record<string, Run> = {};
            for (const r of ev.team) {
              next[r.id] = {
                agent_id: r.id,
                name: r.name,
                color: r.color,
                text: "",
                reasoning: "",
                done: false,
              };
            }
            setRuns(next);
          }
          if (ev.lead?.id) {
            setLeadRun({
              name: ev.lead.name || "Lead",
              color: ev.lead.color || "var(--primary)",
              text: "",
              reasoning: "",
              done: false,
              phase: "contributing",
            });
          } else {
            setLeadRun(null);
          }
          break;
        case "delta":
          gotText = true;
          setStreamText((s) => s + ev.text);
          break;
        case "reasoning":
          setReasoning((s) => s + ev.text);
          break;
        case "handoff": {
          const handoffAgent = ev.agent;
          setHandoffName(handoffAgent?.name || "another Agent");
          if (ev.team && handoffAgent?.id) {
            setMessages((current) =>
              current.map((message) =>
                message.id === optimisticId
                  ? withAssignedAgent(message, handoffAgent)
                  : message,
              ),
            );
            setRuns((r) => ({
              ...r,
              [handoffAgent.id]: r[handoffAgent.id] || {
                agent_id: handoffAgent.id,
                name: handoffAgent.name || "Agent",
                color: handoffAgent.color || "var(--primary)",
                text: "",
                reasoning: "",
                done: false,
              },
            }));
          }
          break;
        }
        case "agent_delta":
          gotText = true;
          setRuns((r) => {
            const cur = r[ev.agent_id];
            if (!cur) return r;
            return {
              ...r,
              [ev.agent_id]: { ...cur, text: cur.text + ev.text },
            };
          });
          break;
        case "agent_reasoning":
          setRuns((r) => {
            const cur = r[ev.agent_id];
            if (!cur) return r;
            return {
              ...r,
              [ev.agent_id]: { ...cur, reasoning: cur.reasoning + ev.text },
            };
          });
          break;
        case "agent_done":
          setRuns((r) => {
            const cur = r[ev.agent_id];
            if (!cur) return r;
            return {
              ...r,
              [ev.agent_id]: {
                ...cur,
                done: true,
                response_time_ms: typeof ev.response_time_ms === "number" ? ev.response_time_ms : cur.response_time_ms,
              },
            };
          });
          break;
        case "agent_error": {
          gotAgentError = true;
          const note = ev.name ? `${ev.name}: ${friendlyError(ev.message)}` : friendlyError(ev.message);
          setError((prev) =>
            prev.includes(note) ? prev : prev ? `${prev} · ${note}` : note,
          );
          setRuns((r) => {
            const cur = r[ev.agent_id];
            if (!cur) return r;
            return {
              ...r,
              [ev.agent_id]: { ...cur, text: `⚠ ${friendlyError(ev.message)}`, done: true },
            };
          });
          break;
        }
        case "lead_start":
          setLeadRun((lead) => ({
            agent_id: ev.agent?.id || lead?.agent_id,
            name: ev.agent?.name || lead?.name || "Lead",
            color: ev.agent?.color || lead?.color || "var(--primary)",
            text: lead?.text || "",
            reasoning: lead?.reasoning || "",
            done: false,
            phase: "synthesizing",
          }));
          break;
        case "lead_delta":
          gotText = true;
          setLeadRun((l) => (l ? { ...l, text: l.text + ev.text } : l));
          break;
        case "lead_reasoning":
          setLeadRun((l) =>
            l ? { ...l, reasoning: l.reasoning + ev.text } : l,
          );
          break;
        case "lead_done":
          setLeadRun((l) =>
            l
              ? {
                  ...l,
                  done: true,
                  response_time_ms: typeof ev.response_time_ms === "number" ? ev.response_time_ms : l.response_time_ms,
                }
              : l,
          );
          break;
        case "done":
          // Keep the Agent's final answer visible after browser exploration.
          setBrowserTabActive(false);
          gotDone = true;
          if (typeof ev.text === "string" && ev.text.trim()) gotText = true;
          if (!gotText && !gotError && !gotAgentError) {
            gotError =
              "The model finished without sending any text. It may not support this request; try another model or provider.";
            setError(gotError);
          }
          resetStreams();
          if (createdId) {
            api
              .conversation(createdId)
              .then((r) => {
                if (activeIdRef.current !== createdId) return;
                setActive(r.conversation);
                setMessages((current) => preserveMemorySavedMessages(r.messages, current));
                if (r.conversation.is_team) {
                  setTeamMode(true);
                  setTeamTitle(r.conversation.title);
                  setTeamIcon(r.team_settings?.icon || r.conversation.team_icon || "users");
                  setTeamColor(r.team_settings?.color || r.conversation.team_color || "plum");
                  setTeamInstructions(r.team_settings?.instructions || "");
                  setTeamChatOnlyMemory(r.team_settings?.chat_only_memory || false);
                }
              })
              .catch(() => {});
          }
          break;
        case "error":
          setBrowserTabActive(false);
          gotError = friendlyError(ev.message || "request failed");
          setError(gotError);
          restoreUnsentDraft(gotError);
          break;
      }
    };

    try {
      if (team) {
        await streamTeam(
          {
            conversation_id: activeId,
            content: routedText,
            display: text,
            routed_agent_name: explicitAgent ? targetAgent.name : undefined,
            routed_agent_id: explicitAgent ? targetAgent.id : undefined,
            attachments: atts,
            agent_ids: teamIds.slice(0, 4),
            synth_agent_id: currentLeadId || undefined,
            team_title: teamTitle.trim() || active?.title || undefined,
            team_icon: teamIcon,
            team_color: teamColor,
            team_instructions: teamInstructions,
            max_tokens: state?.settings.max_tokens,
            workspace: active?.workspace || state?.settings.workspace || null,
            screen_session_id: screenSession.ready ? screenSession.session?.id : undefined,
          },
          onEvent,
          controller.signal,
        );
      } else {
        await streamChat(
          {
            conversation_id: activeId,
            agent_id: targetAgent.id,
            content: routedText,
            display: text,
            routed_agent_name: explicitAgent ? targetAgent.name : undefined,
            routed_agent_id: explicitAgent ? targetAgent.id : undefined,
            attachments: atts,
            max_tokens: state?.settings.max_tokens,
            workspace: active?.workspace || state?.settings.workspace || null,
            title: chatSettingsTitle.trim() || undefined,
            system_prompt: chatSettingsInstructions || undefined,
            screen_session_id: screenSession.ready ? screenSession.session?.id : undefined,
          },
          onEvent,
          controller.signal,
        );
      }
    } catch (e: any) {
      if (e.name !== "AbortError") {
        gotError = friendlyError(e.message || String(e));
        setError(gotError);
        restoreUnsentDraft(gotError);
      }
    } finally {
      window.clearTimeout(watchdog);
      if (runTokenRef.current === runId) {
        setBrowserTabActive(false);
        if (!gotDone && !gotError && !controller.signal.aborted) {
          gotError = "The connection closed before the model finished. Nothing was saved; try again.";
          setError(gotError);
          restoreUnsentDraft(gotError);
        }
        if (abortRef.current === controller) abortRef.current = null;
        setBusy(false);
        setBusyConversationId(null);
        resetStreams();
        if (!gotError && createdId) loadConversations(search);
      }
    }
  };
  latestSendRef.current = send;

  const stop = useCallback(() => {
    runTokenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setBusyConversationId(null);
    resetStreams();
  }, [resetStreams]);

  const navigateBrowser = useCallback(async (url: string) => {
    const { tab } = browserState.open
      ? await api.navigateBrowser(url)
      : await api.openBrowser(url);
    setBrowserState(tab);
    setBrowserTabActive(true);
  }, [browserState.open]);

  const layoutBrowser = useCallback(async (bounds: {
    visible: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
    focus?: boolean;
  }) => {
    await api.layoutBrowser(bounds);
  }, []);

  const hideBrowser = useCallback(async () => {
    await api.layoutBrowser({ visible: false, x: 0, y: 0, width: 0, height: 0 });
  }, []);

  const browserHistory = useCallback((action: "back" | "forward" | "reload") =>
    api.browserHistory(action).then(() => undefined), []);

  const openBrowserExternal = useCallback((url: string) =>
    api.openBrowserExternal(url).then(() => undefined), []);

  const closeBrowser = useCallback(async () => {
    await api.closeBrowser();
    setBrowserState({ open: false, url: "", title: "", loading: false, error: "" });
    setBrowserTabActive(false);
  }, []);

  const openBrowserTab = useCallback(() => setBrowserTabActive(true), []);

  const openTerminal = useCallback(async () => {
    // Tauri child webviews sit above the main HTML surface. Hide the Browser
    // child before showing a DOM drawer so it cannot cover the Terminal UI.
    setBrowserTabActive(false);
    try {
      await hideBrowser();
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      setToastError(`Could not hide CrewBot Browser before opening Terminal: ${detail}`);
    }
    setTerminalOpen(true);
  }, [hideBrowser]);

  const resolveBrowserHandoff = useCallback(async (
    handoff: BrowserHandoffRequest,
    action: BrowserHandoffAction,
    note: string,
  ) => {
    if (resolvingBrowserHandoffs.includes(handoff.handoff_id)) return;
    setResolvingBrowserHandoffs((ids) => [...ids, handoff.handoff_id]);
    try {
      await api.decideBrowserHandoff(handoff.handoff_id, action, note);
      setBrowserHandoffs((current) => current.map((item) => item.handoff_id === handoff.handoff_id
        ? { ...item, action, note }
        : item));
    } finally {
      setResolvingBrowserHandoffs((ids) => ids.filter((id) => id !== handoff.handoff_id));
    }
  }, [resolvingBrowserHandoffs]);

  const refreshBrowserPreview = useCallback(async (): Promise<BrowserPreview> => {
    const { preview } = await api.browserPreview();
    return preview;
  }, []);

  const deleteMessage = useCallback(async (messageId: string) => {
    if (!activeId) return;
    await api.deleteMessage(activeId, messageId);
    setMessages((current) => current.filter((message) => message.id !== messageId));
  }, [activeId]);

  const deleteConversation = async (id: string) => {
    await api.remove(id);
    if (id === activeId) startNewChat();
    await loadConversations(search);
  };

  const confirmSidebarAction = async () => {
    const action = pendingSidebarConfirmation;
    if (!action || sidebarConfirmationBusy) return;
    setSidebarConfirmationBusy(true);
    setSidebarConfirmationError("");
    try {
      if (action.kind === "delete-chat") {
        if (busyConversationId === action.conversation.id) stop();
        await deleteConversation(action.conversation.id);
      } else if (action.kind === "clear-yarn-chat") {
        if (busyConversationId === action.conversation.id) stop();
        await api.clearYarnChat(action.conversation.id, keepYarnSharedMemory);
        if (activeId === action.conversation.id) {
          setMessages([]);
          setDraftSeed(null);
          setComposerResetKey((key) => key + 1);
          setActive((current) => current
            ? { ...current, message_count: 0, last_reply: null, updated_at: Math.floor(Date.now() / 1000) }
            : current);
        }
        await loadConversations(search);
      } else {
        if (action.conversation && busyConversationId === action.conversation.id) stop();
        await api.deleteAgent(action.agent.id);
        const freshState = await api.state();
        setState(freshState);
        setTeamIds((current) => current.filter((id) => id !== action.agent.id));
        setLeadId((current) => current === action.agent.id
          ? freshState.settings.default_agent_id || freshState.agents[0]?.id || ""
          : current);
        if (agentId === action.agent.id) {
          setAgentId(freshState.settings.default_agent_id || freshState.agents[0]?.id || "");
        }
        if (active && directAgentIdOf(active) === action.agent.id) {
          startNewChat();
          setAgentId(freshState.settings.default_agent_id || freshState.agents[0]?.id || "");
        }
        await loadConversations(search);
      }
      setPendingSidebarConfirmation(null);
    } catch (cause) {
      setSidebarConfirmationError(cause instanceof Error ? cause.message : "CrewBot could not complete that action. Try again.");
    } finally {
      setSidebarConfirmationBusy(false);
    }
  };

  const cancelSidebarConfirmation = () => {
    if (sidebarConfirmationBusy) return;
    setPendingSidebarConfirmation(null);
    setSidebarConfirmationError("");
  };

  const requestSidebarConfirmation = (action: SidebarConfirmation) => {
    setSidebarConfirmationError("");
    if (action.kind === "clear-yarn-chat") setKeepYarnSharedMemory(true);
    setPendingSidebarConfirmation(action);
  };

  const rename = async (title: string) => {
    if (!activeId || !title.trim()) return;
    await api.update(activeId, { title: title.trim() });
    setActive((a) => (a ? { ...a, title: title.trim() } : a));
    setTeamTitle(title.trim());
    loadConversations(search);
    setEditingTitle(false);
  };

  const beginRenameConversation = (conversation: Conversation) => {
    activeIdRef.current = conversation.id;
    setActiveId(conversation.id);
    setView("chat");
    setBrowserTabActive(false);
    setRenameConversationId(conversation.id);
    setEditingTitle(true);
  };

  const setWorkspace = async (path: string) => {
    setPicker(null);
    if (activeId) {
      await api.update(activeId, { workspace: path });
      setActive((a) => (a ? { ...a, workspace: path } : a));
    } else if (state) {
      await api.saveSettings({ workspace: path });
      setState({ ...state, settings: { ...state.settings, workspace: path } });
    }
  };

  const exportChat = () => {
    if (!activeId) return;
    const a = document.createElement("a");
    a.href = `/api/export/${activeId}`;
    a.download = `${active?.title || "chat"}.md`;
    a.click();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        startNewChat();
      } else if (e.key === ",") {
        e.preventDefault();
        setView((v) => (v === "settings" ? "chat" : "settings"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = useMemo(() => {
    const out: { label: string; items: Conversation[] }[] = [];
    for (const c of conversations) {
      if (directAgentIdOf(c)) continue;
      const label = c.is_team ? "Agent teams" : "One-to-one chats";
      let g = out.find((x) => x.label === label);
      if (!g) {
        g = { label, items: [] };
        out.push(g);
      }
      g.items.push(c);
    }
    return out;
  }, [conversations]);

  const yarnChatItems = useMemo(() => {
    const latestByAgent = new Map<string, Conversation>();
    for (const conversation of allConversations) {
      const agentId = directAgentIdOf(conversation);
      if (agentId && !latestByAgent.has(agentId)) latestByAgent.set(agentId, conversation);
    }
    return agents
      .filter((agent) => !agent.is_special)
      .map((agent) => ({ agent, conversation: latestByAgent.get(agent.id) }));
  }, [agents, allConversations]);

  const activeRuns = Object.values(runs);
  const activeBusy = busy && busyConversationId === activeId;
  const hasPendingBrowserHandoff = browserHandoffs.some((handoff) => !handoff.action);
  const backgroundRunConversation = busyConversationId
    ? allConversations.find((conversation) => conversation.id === busyConversationId)
    : undefined;
  const teamCount = teamIds.length;
  const currentLeadId = teamIds.includes(leadId) ? leadId : teamIds[0] || "";
  const showTeamSettings = teamMode || !!active?.is_team;
  const isDirectAgentChat = !!active && directAgentIdOf(active) !== null;
  const directAgent = isDirectAgentChat && active
    ? agents.find((agent) => agent.id === directAgentIdOf(active))
    : undefined;

  const navVariant = (activeView: View) =>
    view === activeView || (activeView === "integrations" && view === "integration-detail") ? "secondary" : "ghost";
  const workspaceNavActive = view === "providers" || view === "integrations" || view === "integration-detail" || view === "usage";

  const chatTitle = (active?.title || (isDirectAgentChat ? directAgent?.name : undefined))
    || (showTeamSettings ? teamTitle || "New team chat" : "New chat");
  const basePageTitle = view === "team-setup"
    ? "Set up a team chat"
    : view === "usage"
      ? "Usage"
    : view === "providers"
      ? routeHash === "#/agents" || routeHash === "#/yarns" ? "Agents" : "Providers"
      : view === "integrations" || view === "integration-detail"
        ? routeHash === "#/integrations/skills"
          ? "Skills"
          : routeHash === "#/integrations/agents"
            ? "Agents"
          : view === "integration-detail"
            ? routeHash.startsWith("#/integrations/skills/") ? "Skill details" : routeHash.startsWith("#/integrations/agents/") ? "CrewBot Assistant settings" : routeHash === "#/integrations/github" ? "GitHub" : "Integration details"
            : "Integrations"
        : view === "settings"
          ? "Settings"
          : view === "account"
            ? account ? "Account" : "Sign in"
            : chatTitle;
  const pageTitle = pageTitleOverride?.view === view && pageTitleOverride.routeHash === routeHash
    ? pageTitleOverride.title
    : basePageTitle;
  const updatePageTitle = useCallback((title: string) => {
    setPageTitleOverride((current) =>
      current?.view === view && current.routeHash === routeHash && current.title === title
        ? current
        : { view, routeHash, title },
    );
  }, [view, routeHash]);

  const navigateIntegrations = (path: string) => {
    const target = path.startsWith("#") ? path : `#${path}`;
    navigateRoute(target);
    setView(target === "#/integrations" || target === "#/integrations/skills" || target === "#/integrations/agents" ? "integrations" : "integration-detail");
  };

  const navigateProviders = (path: string) => {
    const target = path.startsWith("#") ? path : `#${path}`;
    navigateRoute(target);
    setView("providers");
  };

  const setMegathreadPetVisible = async (visible: boolean): Promise<boolean> => {
    if (!isTauri()) return false;
    try {
      await invoke<void>("set_megathread_pet_visible", { visible });
      setMegathreadPetOpen(visible);
      return true;
    } catch (reason: any) {
      notifyError(typeof reason === "string" ? reason : reason?.message || "Could not open the CrewBot Assistant window.");
      return false;
    }
  };

  const openMegathread = async () => {
    try {
      if (!isTauri()) {
        notifyError("CrewBot Assistant's floating window is available in the CrewBot desktop app.");
        return;
      }
      await api.ensureMegathreadAgent();
      setState(await api.state());
      await setMegathreadPetVisible(true);
    } catch (reason: any) {
      notifyError(typeof reason === "string" ? reason : reason?.message || "CrewBot Assistant needs a configured provider and Agent first.");
    }
  };
  latestMegathreadOpenerRef.current = openMegathread;

  const toggleMegathreadPet = async () => {
    if (megathreadPetOpen) {
      await setMegathreadPetVisible(false);
      return;
    }
    await openMegathread();
  };

  const activateWorkspaceTab = (tab: WorkspaceTabId) => {
    if (tab === "chat") {
      if (view === "team-setup") return;
      navigateRoute(activeId ? `#/c/${encodeURIComponent(activeId)}` : "#/");
      setView("chat");
      return;
    }
    if (tab === "providers") {
      navigateProviders("#/providers");
      return;
    }
    if (tab === "integrations") {
      navigateIntegrations("#/integrations");
      return;
    }
    if (tab === "settings") {
      navigateRoute("#/settings");
      setView("settings");
      return;
    }
    if (tab === "usage") {
      navigateRoute("#/usage");
      setView("usage");
      return;
    }
    navigateRoute("#/account");
    setView("account");
  };

  const finishSignIn = async (signedInAccount: Account) => {
    setAccount(signedInAccount);
    setView("chat");
    try {
      const s = await api.state();
      setState(s);
      if (s.agents[0]) {
        const defaultId = s.settings.default_agent_id || s.agents[0].id;
        setAgentId((id) => id || defaultId);
        setLeadId((id) => id || defaultId);
      }
      await loadConversations();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  if (!authReady) {
    return (
      <div className="crewbot-auth-checking bg-background text-sm text-muted-foreground" role="status" aria-live="polite">
        <AuthCheckingAnimation />
        <span>Checking your sign-in…</span>
      </div>
    );
  }

  if (externalAuthBridge) {
    return (
      <main className="flex h-full min-h-0 items-center justify-center bg-background p-6">
        <div className="w-full max-w-md space-y-3 rounded-xl border border-border bg-card p-7 text-center shadow-sm">
          <div className="mx-auto flex size-10 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">L</div>
          <h1 className="text-lg font-semibold tracking-tight">
            {externalAuthBridge === "pending"
              ? externalAuthPurpose === "link" ? "Connecting Google" : "Finishing Google sign-in"
              : externalAuthBridge === "done" ? "You’re all set"
                : externalAuthPurpose === "link" ? "Google linking didn’t finish" : "Google sign-in didn’t finish"}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {externalAuthMessage || (externalAuthBridge === "pending"
              ? "Return to CrewBot to continue."
              : externalAuthBridge === "done"
                ? "Google sign-in is complete. Return to CrewBot to continue."
                : externalAuthPurpose === "link"
                  ? "Return to CrewBot and try connecting Google again."
                  : "Return to CrewBot and try Google sign-in again.")}
          </p>
        </div>
      </main>
    );
  }

  if (!account) {
    return (
      <div className="h-full min-h-0 w-full overflow-auto bg-background">
        <AccountPage
          account={null}
          onAuth={finishSignIn}
          onLogout={() => setAccount(null)}
        />
      </div>
    );
  }

  if (account.email_verified === false) {
    return (
      <div className="h-full min-h-0 w-full overflow-auto bg-background">
        <AccountPage
          account={account}
          onAuth={finishSignIn}
          onLogout={() => setAccount(null)}
        />
      </div>
    );
  }

  return (
    <div className="crewbot-app-shell flex h-full w-full flex-col overflow-hidden p-2.5">
      {toastError && (
        <div className="pointer-events-none fixed right-5 top-5 z-[100] w-[min(24rem,calc(100vw-2.5rem))]">
          <Alert variant="destructive" className="pointer-events-auto flex items-start justify-between gap-2">
            <span className="min-w-0 text-sm">{toastError}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Dismiss notification"
              onClick={() => {
                setToastError("");
                if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
              }}
            >
              <X />
            </Button>
          </Alert>
        </div>
      )}
      <header className="crewbot-toolbar flex h-12 min-w-0 shrink-0 items-center gap-1 overflow-hidden rounded-[22px] border border-border/50 bg-card/90 px-1 shadow-[0_8px_30px_rgba(0,0,0,.10)] backdrop-blur-xl">
        <div
          className={`crewbot-toolbar-leading flex shrink-0 items-center ${sidebarCollapsed ? "w-[52px] justify-center" : "w-[264px]"}`}
          role="group"
          aria-label="CrewBot and sidebar controls"
        >
          {sidebarCollapsed ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="crewbot-sidebar-mark group relative size-7 shrink-0"
              onClick={() => setSidebarCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <AgentAvatar name="CrewBot" size={20} animated className="crewbot-sidebar-mark__logo rounded-md bg-slate-800" />
              <PanelLeftOpen className="crewbot-sidebar-mark__expand" aria-hidden="true" />
            </Button>
          ) : (
            <>
              <div className="flex shrink-0 items-center gap-2 pl-1.5">
                <AgentAvatar name="CrewBot" size={24} animated className="rounded-md bg-slate-800" />
                <span className="text-sm font-semibold tracking-tight">CrewBot</span>
              </div>
              <div className="min-w-0 flex-1" />
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose />
              </Button>
            </>
          )}
        </div>
        <div role="separator" aria-orientation="vertical" className="-ml-1 h-5 w-px shrink-0 bg-border/70" />
        <div className="flex shrink-0 items-center gap-0.5" aria-label="Page navigation">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => window.history.back()}
            disabled={!canNavigateBack}
            title="Go back"
            aria-label="Go back"
          >
            <ArrowLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => window.history.forward()}
            disabled={!canNavigateForward}
            title="Go forward"
            aria-label="Go forward"
          >
            <ArrowRight />
          </Button>
        </div>
        <div id="workspace-page-title" className="flex min-w-0 items-center" role="heading" aria-level={1}>
          <div className="flex min-w-0 max-w-[420px] items-center rounded-full border border-border/50 bg-secondary/60 px-3 py-1 shadow-sm shadow-black/[.025]">
            {view === "chat" && editingTitle && active && !isDirectAgentChat ? (
              <Input
                autoFocus
                defaultValue={active.title}
                aria-label="Rename chat"
                onBlur={(event) => void rename(event.target.value)}
                onFocus={(event) => {
                  if (renameConversationId === active.id) event.target.select();
                  setRenameConversationId(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void rename((event.target as HTMLInputElement).value);
                  if (event.key === "Escape") setEditingTitle(false);
                }}
                className="h-6 min-w-0 border-0 bg-transparent px-0 py-0 text-sm font-medium shadow-none focus-visible:ring-2"
              />
            ) : view === "chat" && browserTabActive ? (
              <button
                type="button"
                onClick={() => setBrowserTabActive(false)}
                className="min-w-0 truncate text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Return to chat"
                aria-label={`Return to chat: ${pageTitle}`}
              >
                {pageTitle}
              </button>
            ) : (
              <span className="min-w-0 truncate text-sm font-medium">{pageTitle}</span>
            )}
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {view === "chat" && (
            <div className="flex shrink-0 items-center gap-1">
              {showTeamSettings && (
                <div className="flex max-w-[310px] items-center gap-2 text-sm text-muted-foreground">
                  <span className="shrink-0">{teamCount} {teamCount === 1 ? "Agent" : "Agents"} · lead</span>
                  {agents.find((a) => a.id === currentLeadId) ? (
                    <AgentIdentity agent={agents.find((a) => a.id === currentLeadId)} onOpenAgent={openAgentChat} />
                  ) : "—"}
                </div>
              )}

              {showTeamSettings && (
                <Button
                  variant={teamSettingsOpen ? "secondary" : "ghost"}
                  size="icon-sm"
                  onClick={() => setTeamSettingsOpen((open) => !open)}
                  title={teamSettingsOpen ? "Close team settings" : "Open team settings"}
                  aria-label={teamSettingsOpen ? "Close team settings" : "Open team settings"}
                  aria-expanded={teamSettingsOpen}
                >
                  {teamSettingsOpen ? <PanelRightClose /> : <PanelRightOpen />}
                </Button>
              )}

              {!showTeamSettings && (
                <Button
                  variant={agentSettingsOpen ? "secondary" : "ghost"}
                  size="icon-sm"
                  onClick={() => setAgentSettingsOpen((open) => !open)}
                  title={agentSettingsOpen ? "Close chat settings" : "Open chat settings"}
                  aria-label={agentSettingsOpen ? "Close chat settings" : "Open chat settings"}
                  aria-expanded={agentSettingsOpen}
                >
                  {agentSettingsOpen ? <PanelRightClose /> : <PanelRightOpen />}
                </Button>
              )}

              {activeId && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={exportChat}
                  className="hidden"
                  title="Export as Markdown"
                  aria-label="Export as Markdown"
                >
                  <Download />
                </Button>
              )}
            </div>
          )}
          <div ref={setToolbarActionsTarget} className="flex shrink-0 items-center gap-1" />
          <UsageIndicator
            usage={usage}
            providers={state?.providers || []}
            loading={usageLoading}
            error={usageError}
            onClick={() => {
              activateWorkspaceTab("usage");
              void refreshUsage();
            }}
          />
          <Button
            type="button"
            variant={workspaceToolsOpen || terminalOpen || browserTabActive ? "secondary" : "ghost"}
            size="icon-sm"
            onClick={() => setWorkspaceToolsOpen((open) => !open)}
            aria-label="Open workspace tools"
            aria-expanded={workspaceToolsOpen}
            aria-controls={workspaceToolsOpen ? "crewbot-workspace-tools" : undefined}
            title="Workspace tools"
          >
            <MoreHorizontal />
          </Button>
        </div>
      </header>
      {workspaceToolsOpen && (
        <div className="crewbot-workspace-drawer fixed inset-0 z-[90]">
          <button
            type="button"
            className="crewbot-workspace-drawer__scrim absolute inset-0 bg-black/35 backdrop-blur-[2px]"
            aria-label="Close workspace tools"
            onClick={() => setWorkspaceToolsOpen(false)}
          />
          <aside id="crewbot-workspace-tools" role="dialog" aria-modal="true" aria-labelledby="crewbot-workspace-tools-title" className="crewbot-workspace-drawer__panel absolute inset-y-0 right-0 flex w-[min(24rem,92vw)] flex-col border-l border-border/60 bg-card/95 p-5 shadow-2xl backdrop-blur-2xl">
            <div className="mb-6 flex items-start justify-between gap-4 border-b border-border/60 pb-4">
              <div>
                <h2 id="crewbot-workspace-tools-title" className="text-lg font-semibold tracking-tight">Quick access</h2>
                <p className="mt-1 text-sm text-muted-foreground">Your Agent and workspace tools.</p>
              </div>
              <Button variant="ghost" size="icon-sm" onClick={() => setWorkspaceToolsOpen(false)} aria-label="Close workspace tools">
                <X />
              </Button>
            </div>
            <div className="space-y-5">
              {launcherSpecialAgent && (
                <section aria-label="Assistant">
                  <h3 className="mb-2 px-2 text-xs font-medium text-muted-foreground">Assistant</h3>
                  <button type="button" className="crewbot-workspace-drawer__item" onClick={() => { setWorkspaceToolsOpen(false); openAgentChat(launcherSpecialAgent); }}>
                    <Sparkles />
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm font-medium">{launcherSpecialAgent.name}</span>
                      <span className="block text-xs text-muted-foreground">Desktop and general assistance</span>
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </button>
                </section>
              )}
              {isTauri() && (
                <section aria-label="Workspace tools">
                  <h3 className="mb-2 px-2 text-xs font-medium text-muted-foreground">Workspace tools</h3>
                  <button type="button" className="crewbot-workspace-drawer__item" onClick={() => { setWorkspaceToolsOpen(false); void openTerminal(); }}>
                    <Terminal />
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block text-sm font-medium">Terminal</span>
                      <span className="block text-xs text-muted-foreground">{terminalOpen ? "Open" : "Run commands"}</span>
                    </span>
                    {terminalOpen && <span className="size-2 rounded-full bg-primary" aria-label="Open" />}
                  </button>
                  <button type="button" className="crewbot-workspace-drawer__item" onClick={() => { setWorkspaceToolsOpen(false); openBrowserTab(); }}>
                    <Globe2 />
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block text-sm font-medium">Browser</span>
                      <span className="block truncate text-xs text-muted-foreground">{browserState.open ? browserState.title || "Open browser" : "Browse and sign in to sites"}</span>
                    </span>
                    {browserTabActive && <span className="size-2 rounded-full bg-primary" aria-label="Active" />}
                  </button>
                  {browserState.open && (
                    <button type="button" className="crewbot-workspace-drawer__item crewbot-workspace-drawer__item--quiet" onClick={() => { setWorkspaceToolsOpen(false); void closeBrowser(); }}>
                      <X /><span className="text-sm font-medium">Close Browser</span>
                    </button>
                  )}
                </section>
              )}
            </div>
          </aside>
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-3 pt-3">
      {/* sidebar */}
      <aside data-collapsed={sidebarCollapsed} className={`crewbot-sidebar-shell flex shrink-0 flex-col overflow-hidden rounded-[26px] border border-sidebar-border/55 bg-sidebar text-sidebar-foreground shadow-[0_16px_42px_rgba(0,0,0,.12)] transition-[width] duration-300 ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none ${sidebarCollapsed ? "w-14" : "w-[268px]"}`}>
        <div className={`${sidebarCollapsed ? "px-2 pb-2 pt-3" : "px-3 pb-2 pt-3"}`}>
          {sidebarCollapsed ? (
            <NewChatMenu
              collapsed
              onNewChat={startNewChat}
              onNewTeamChat={startNewTeamSetup}
              onCreateYarn={startYarnCreation}
            />
          ) : (
            <div className="flex items-center gap-2">
              <InputGroup>
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search chats"
                />
                {search && (
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      size="icon-xs"
                      onClick={() => setSearch("")}
                      title="Clear search"
                      aria-label="Clear search"
                    >
                      <X />
                    </InputGroupButton>
                  </InputGroupAddon>
                )}
              </InputGroup>
              <NewChatMenu
                onNewChat={startNewChat}
                onNewTeamChat={startNewTeamSetup}
                onCreateYarn={startYarnCreation}
              />
            </div>
          )}
        </div>

        <div
          aria-hidden={sidebarCollapsed}
          inert={sidebarCollapsed}
          className={`crewbot-sidebar-content min-h-0 flex-1 overflow-y-auto px-2 pb-2 ${sidebarCollapsed ? "pointer-events-none -translate-x-2 opacity-0" : "translate-x-0 opacity-100"}`}
        >
          {groups.length === 0 && regularAgents.length === 0 && (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">
              No chats yet
            </div>
          )}
          {yarnChatItems.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
                Agent chats
              </div>
              {yarnChatItems.map(({ agent, conversation }) => {
                const selected = view === "chat" && (
                  conversation?.id === activeId || directAgent?.id === agent.id
                );
                const recentReply = conversation?.last_reply?.trim();
                const subtitle = recentReply || (conversation ? "No replies yet" : "Start a conversation");
                return (
                  <div key={agent.id} className="crewbot-chat-list-item group relative mb-1 rounded-xl" data-selected={selected}>
                    <button
                      type="button"
                      onClick={() => void openAgentChat(agent)}
                      aria-label={`Open ${agent.name} Agent chat`}
                      title={`Open ${agent.name} Agent chat`}
                      className={`flex min-h-12 w-full items-center gap-2 rounded-xl px-2.5 py-1.5 pr-8 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        selected
                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                          : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      }`}
                    >
                      <span className="relative grid size-[30px] shrink-0 place-items-center leading-none">
                        <AgentAvatar
                          name={agent.name}
                          color={agent.color}
                          avatarStyle={agent.avatar_style}
                          size={30}
                        />
                        {conversation && busy && busyConversationId === conversation.id && (
                          <Loader2
                            className="absolute -bottom-1 -right-1 z-10 size-3.5 animate-spin rounded-full bg-background p-0.5 text-primary shadow-sm ring-1 ring-border"
                            aria-label="Replying in this Agent chat"
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{agent.name}</span>
                        <span className="block truncate text-xs leading-4 text-muted-foreground">
                          {subtitle}
                        </span>
                      </span>
                    </button>
                    <DropdownMenu
                      open={openSidebarMenuId === `agent:${agent.id}`}
                      onOpenChange={(open) => setOpenSidebarMenuId(open ? `agent:${agent.id}` : null)}
                    >
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Options for ${agent.name} Agent`}
                            title="Agent options"
                            data-menu-open={openSidebarMenuId === `agent:${agent.id}` ? "true" : undefined}
                            className="crewbot-chat-more-trigger crewbot-chat-more-trigger--overlay absolute right-1 top-1/2 rounded-md transition-opacity duration-200"
                          />
                        }
                      >
                        <MoreHorizontal animateOnHover={false} animateWhenOpen />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          disabled={!conversation}
                          onClick={() => conversation && requestSidebarConfirmation({ kind: "clear-yarn-chat", agent, conversation })}
                        >
                          <Eraser /> Clear chat
                        </DropdownMenuItem>
                        {!agent.is_special && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => requestSidebarConfirmation({ kind: "delete-yarn", agent, conversation })}
                            >
                              <Trash2 /> Delete Agent
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                );
              })}
            </div>
          )}
          {groups.map((g) => (
            <div key={g.label} className="mb-2">
              <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
                {g.label}
              </div>
              {g.items.map((c) => (
                <div
                  key={c.id}
                  data-selected={c.id === activeId && view === "chat"}
                  onClick={() => {
                    activeIdRef.current = c.id;
                    setActiveId(c.id);
                    setTeamMode(!!c.is_team);
                    setTeamSettingsOpen(false);
                    setAgentSettingsOpen(false);
                    if (!c.is_team) setTeamIds([]);
                    setView("chat");
                  }}
                  className={`crewbot-chat-list-item group relative mb-1 flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 ${
                    c.id === activeId && view === "chat"
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  }`}
                >
                  <span className="relative grid size-5 shrink-0 place-items-center">
                    {c.is_team ? (
                      <TeamChatIcon
                        name={c.team_icon}
                        color={c.team_color}
                        size={14}
                        className="shrink-0"
                      />
                    ) : (
                      <MessageSquare size={14} className="shrink-0 text-muted-foreground" />
                    )}
                    {busy && busyConversationId === c.id && (
                      <Loader2
                        className="absolute -bottom-0.5 -right-0.5 z-10 size-3.5 animate-spin rounded-full bg-background p-0.5 text-primary shadow-sm ring-1 ring-border"
                        aria-label="Replying in this chat"
                      />
                    )}
                  </span>
                  <div className="min-w-0 flex-1 truncate text-sm">
                    {c.title}
                  </div>
                  <DropdownMenu
                    open={openSidebarMenuId === `chat:${c.id}`}
                    onOpenChange={(open) => setOpenSidebarMenuId(open ? `chat:${c.id}` : null)}
                  >
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          aria-label={`Options for ${c.title}`}
                          title="Chat options"
                          data-menu-open={openSidebarMenuId === `chat:${c.id}` ? "true" : undefined}
                          className="crewbot-chat-more-trigger crewbot-chat-more-trigger--inline shrink-0 rounded-md transition-opacity duration-200"
                        />
                      }
                    >
                      <MoreHorizontal animateOnHover={false} animateWhenOpen />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => beginRenameConversation(c)}>
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => requestSidebarConfirmation({ kind: "delete-chat", conversation: c })}
                      >
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className={`${sidebarCollapsed ? "space-y-1 p-1.5" : "space-y-1 p-2"} mt-auto border-t border-border`}>
          {sidebarCollapsed ? (
            <>
              <Button
                variant={navVariant("providers")}
                onClick={() => activateWorkspaceTab("providers")}
                className="w-full justify-center"
                title="Providers and Agents"
              >
                <Server />
              </Button>
              <Button
                variant={navVariant("integrations")}
                onClick={() => activateWorkspaceTab("integrations")}
                className="w-full justify-center"
                title="Integrations"
              >
                <Store />
              </Button>
              <Button
                variant={navVariant("usage")}
                onClick={() => activateWorkspaceTab("usage")}
                className="w-full justify-center"
                title="Usage"
              >
                <Clock3 />
              </Button>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant={workspaceNavActive ? "secondary" : "ghost"}
                    className="w-full justify-start"
                    aria-label="More workspace options"
                  />
                }
              >
                <MoreHorizontal /> More
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="min-w-52">
                <DropdownMenuItem onClick={() => activateWorkspaceTab("providers")}>
                  <Server /> Providers and Agents
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => activateWorkspaceTab("integrations")}>
                  <Store /> Integrations
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => activateWorkspaceTab("usage")}>
                  <Clock3 /> Usage
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <div className={`flex gap-1 ${sidebarCollapsed ? "flex-col items-center" : "min-w-0 items-center"}`}>
            <div className={sidebarCollapsed ? "w-full" : "min-w-0 flex-1"}>
              <Button
                variant={navVariant("settings")}
                onClick={() => activateWorkspaceTab("settings")}
                className={`w-full min-w-0 ${sidebarCollapsed ? "justify-center" : "justify-start"}`}
                title={sidebarCollapsed ? "Settings" : undefined}
              >
                <SettingsIcon /> {!sidebarCollapsed && "Settings"}
                {!sidebarCollapsed && (
                  <Badge variant="outline" className="ml-auto">
                    Ctrl+,
                  </Badge>
                )}
              </Button>
            </div>
            <div className={`flex ${sidebarCollapsed ? "justify-center" : "shrink-0"}`}>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => activateWorkspaceTab("account")}
                className={sidebarCollapsed ? undefined : "shrink-0"}
                title={account?.email || "Sign in or create an account"}
                aria-label={account?.email || "Sign in or create an account"}
              >
                <Avatar size="sm">
                  <AvatarImage src={account?.image || undefined} alt="" />
                  <AvatarFallback>
                    {account?.email?.slice(0, 1).toUpperCase() || <UserRound />}
                  </AvatarFallback>
                </Avatar>
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {/* main */}
      {browserTabActive ? (
        <Suspense fallback={<RouteLoading />}>
          <BrowserTab
            state={browserState}
            desktop={isTauri()}
            onNavigate={navigateBrowser}
            onHistory={browserHistory}
            onOpenExternal={openBrowserExternal}
            onClose={closeBrowser}
            onLayout={layoutBrowser}
            onHide={hideBrowser}
            onLeave={() => setBrowserTabActive(false)}
          />
        </Suspense>
      ) : (
      <main
        key={view}
        className="crewbot-main-pane crewbot-page-transition relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[28px] border border-border/45 bg-background shadow-[0_20px_64px_rgba(0,0,0,.16)]"
      >
        <ToolbarActionsContext.Provider value={toolbarActionsTarget}>
        <Suspense fallback={<RouteLoading />}>
        {view === "settings" ? (
          <SettingsPage
            state={state}
            onSaved={(s) => {
              setState(s);
              if (!activeId) setAgentId(s.settings.default_agent_id || s.agents[0]?.id || "");
            }}
            onProviders={() => navigateProviders("#/providers")}
            onIntegrations={() => navigateIntegrations("#/integrations")}
            onOpenAgent={openAgentChat}
          />
        ) : view === "team-setup" ? (
          <TeamChatSetup
            agents={regularAgents}
            title={teamTitle}
            onTitleChange={setTeamTitle}
            icon={teamIcon}
            onIconChange={setTeamIcon}
            color={teamColor}
            onColorChange={setTeamColor}
            onOpenAgent={openAgentChat}
            instructions={teamInstructions}
            onInstructionsChange={setTeamInstructions}
            selectedAgentIds={teamIds}
            onToggleAgent={(id) => {
              setTeamIds((current) => {
                if (current.includes(id)) return current.filter((memberId) => memberId !== id);
                return current.length >= 4 ? current : [...current, id];
              });
            }}
            leadAgentId={currentLeadId}
            onLeadAgentChange={setLeadId}
            onCancel={startNewChat}
            onStart={() => void saveTeamSettings()}
            saving={savingTeamSettings}
          />
        ) : view === "account" ? (
          <AccountPage
            account={account}
            onAuth={finishSignIn}
            onLogout={() => {
              setAccount(null);
              setView("account");
              activeIdRef.current = null;
              setActiveId(null);
              setConversations([]);
              setAllConversations([]);
              setMessages([]);
            }}
          />
        ) : view === "integrations" ? (
          <IntegrationsPage
            routeHash={routeHash}
            onNavigate={navigateIntegrations}
            onPageTitleChange={updatePageTitle}
            desktop={isTauri()}
            megathreadPetOpen={megathreadPetOpen}
            onToggleMegathreadPet={toggleMegathreadPet}
          />
        ) : view === "integration-detail" ? (
          <IntegrationsPage
            routeHash={routeHash}
            onNavigate={navigateIntegrations}
            onPageTitleChange={updatePageTitle}
            desktop={isTauri()}
            megathreadPetOpen={megathreadPetOpen}
            onToggleMegathreadPet={toggleMegathreadPet}
          />
        ) : view === "providers" ? (
          <ProvidersPage
            state={state}
            onRefresh={refresh}
            onOpenAgent={openAgentChat}
            routeHash={routeHash}
            onNavigate={navigateProviders}
            onPageTitleChange={updatePageTitle}
            createYarnRequested={createYarnRequested}
            onCreateYarnRequestHandled={() => setCreateYarnRequested(false)}
          />
        ) : view === "usage" ? (
          <UsagePage
            providers={state?.providers ?? []}
            onOpenProviders={() => navigateProviders("#/providers")}
            usage={usage}
            loading={usageLoading}
            refreshing={usageRefreshing}
            error={usageError}
            onRefresh={() => void refreshUsage()}
          />
        ) : (
          <>
            <div className="flex min-h-0 min-w-0 flex-1">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {agents.length === 0 && (
              <div className="flex items-center gap-3 border-b border-border bg-muted px-4 py-2 text-sm text-foreground">
                <span className="min-w-0 flex-1">
                  No Agents yet. Add a provider, then create one or more Agents
                  on top of it.
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => activateWorkspaceTab("providers")}
                  className="shrink-0"
                >
                  Set up
                </Button>
              </div>
            )}

            {busy && !activeBusy && (
              <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2 text-sm">
                <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  {hasPendingBrowserHandoff
                    ? "Your turn in CrewBot Browser for "
                    : pendingMcpApprovals.length > 0 ? "Approval needed in " : "Reply in progress in "}
                  <span className="font-medium">
                    {backgroundRunConversation?.title || "another chat"}
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (!busyConversationId) return;
                    setBrowserTabActive(false);
                    activeIdRef.current = busyConversationId;
                    setActiveId(busyConversationId);
                    setView("chat");
                  }}
                >
                  {hasPendingBrowserHandoff ? "Open handoff" : "Open chat"}
                </Button>
              </div>
            )}

            <div className="relative flex min-h-0 flex-1">
      <div
                ref={scrollBox}
                onScroll={onScroll}
                className="crewbot-chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain"
              >
              <div
                key={activeId || "new-chat"}
                className={`crewbot-chat-transition crewbot-chat-content mx-auto ${messages.length === 0 && !activeBusy ? "flex min-h-full flex-col" : ""}`}
              >
                {messages.length === 0 && !activeBusy && (
                  <div className="my-auto flex flex-col items-center justify-center text-center">
                    {(() => {
                      const faces = (teamMode
                        ? regularAgents.filter((agent) => teamIds.includes(agent.id))
                        : selectedAgent
                          ? [selectedAgent]
                          : []
                      ).slice(0, 4);
                      if (faces.length === 0) {
                        return (
                          <div className="mb-4 flex size-12 items-center justify-center rounded-lg bg-muted">
                            <Zap />
                          </div>
                        );
                      }
                      return (
                        <div className="mb-5 flex items-end justify-center gap-2" aria-hidden="true">
                          {faces.map((agent) => (
                            <AgentAvatar
                              key={agent.id}
                              name={agent.name}
                              color={agent.color}
                              avatarStyle={agent.avatar_style}
                              size={faces.length === 1 ? 64 : 52}
                              className="drop-shadow-[0_8px_14px_rgba(43,13,39,0.28)]"
                            />
                          ))}
                        </div>
                      );
                    })()}
                    <h1 className="mb-2 text-2xl font-semibold tracking-tight">
                      Your models, on your machine
                    </h1>
                    <p className="mb-6 max-w-[460px] text-sm text-muted-foreground">
                      Start a one-to-one chat with your default Agent, or set up
                      a team chat with its own roster, shared guidance, and lead.
                    </p>
                    <div className="grid w-full max-w-[560px] grid-cols-1 gap-2 sm:grid-cols-2">
                      {[
                        "Explain this repo's architecture",
                        "Write a Rust CLI that watches a folder",
                        "Review my Tailwind layout for a11y",
                        "Summarize the file I attach",
                      ].map((p) => (
                        <Button
                          variant="outline"
                          key={p}
                          onClick={() => {
                            setDraftSeed({ id: Date.now(), text: p });
                            taRef.current?.focus();
                          }}
                          className="h-auto min-h-9 w-full justify-start whitespace-normal px-3 py-2 text-left"
                        >
                          {p}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <MessageHistory
                  messages={messages}
                  agents={agents}
                  profileImage={account?.image}
                  pendingApprovals={pendingMcpApprovals}
                  answeringApprovals={answeringMcpApprovals}
                  secondApprovalId={secondMcpApprovalId}
                  approvalClock={mcpApprovalClock}
                  onDecideApproval={decideMcpApproval}
                  onOpenAgent={openAgentChat}
                  onOpenSkill={(skillId) => navigateIntegrations(`#/integrations/skills/${encodeURIComponent(skillId)}`)}
                  onDeleteMessage={deleteMessage}
                />

                {activeBusy && (
                  <div className="mb-6">
                    {mcpActivities.length > 0 && (
                      <div className="mb-3 ml-[50px]" aria-live="polite">
                        <ToolActivityDetails activities={mcpActivities} />
                      </div>
                    )}

                    {activeRuns.length === 0 && !leadRun && (
                      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            background:
                              selectedAgent?.color || "var(--primary)",
                          }}
                        />
                        {teamMode
                        ? `Team of ${teamIds.length}`
                          : handoffName
                            ? `handing off to ${handoffName}`
                            : selectedAgent?.name || "Agent"}
                        <Loader2 className="animate-spin" />
                      </div>
                    )}

                    {activeRuns.length > 0 && (
                      <div className="mb-4 space-y-3">
                        {activeRuns.map((run) => (
                          <Card key={run.agent_id} size="sm">
                            <CardContent>
                            <div className="mb-2 flex items-center gap-2 text-xs font-medium">
                              <AgentIdentity
                                agent={agents.find((a) => a.id === run.agent_id)}
                                fallbackName={run.name}
                                fallbackColor={run.color}
                                onOpenAgent={openAgentChat}
                                size="md"
                              />
                              {run.done ? (
                                <Badge variant="outline">Done</Badge>
                              ) : (
                                <Loader2 className="size-4 animate-spin text-muted-foreground" />
                              )}
                            </div>
                            <ResponseDetails
                              reasoning={run.reasoning}
                              showReasoning={agents.find((a) => a.id === run.agent_id)?.show_reasoning ?? false}
                              responseTimeMs={run.response_time_ms}
                            />
                            {run.text ? (
                              <div className="text-sm">
                                <MessageMarkdown text={run.text} />
                              </div>
                            ) : (
                              <div className="py-1 text-sm text-muted-foreground">
                                <ThinkingMessage />
                              </div>
                            )}
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    )}

                    {(streamText || reasoning) && activeRuns.length === 0 && (
                      <>
                        {selectedAgent?.show_reasoning && reasoning && (
                          <ReasoningDisclosure text={reasoning} />
                        )}
                        {streamText && (
                          <div className="crewbot-streaming-text">{streamText}</div>
                        )}
                      </>
                    )}

                    {!streamText &&
                      !reasoning &&
                      activeRuns.length === 0 &&
                      !leadRun && (
                        <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                          <Loader2 className="animate-spin" />
                          <ThinkingMessage />
                        </div>
                      )}

                    {leadRun && (
                      <Card size="sm">
                        <CardContent>
                        <div className="mb-2 flex items-center gap-2 text-xs font-medium">
                          <span
                            className="size-2 rounded-full"
                            style={{ background: leadRun.color }}
                          />
                          <Badge variant="secondary">Lead</Badge>
                          <AgentIdentity
                            agent={agents.find((a) => a.id === leadRun.agent_id) || agents.find((a) => a.name === leadRun.name)}
                            fallbackName={leadRun.name}
                            fallbackColor={leadRun.color}
                            onOpenAgent={openAgentChat}
                            size="md"
                          />
                          {leadRun.done ? (
                            <Badge variant="outline">Merged</Badge>
                          ) : (
                            <>
                              <Loader2 className="size-4 animate-spin text-muted-foreground" />
                              <span className="text-xs text-muted-foreground">
                                {leadRun.phase === "contributing" ? "Reviewing in parallel" : "Merging"}
                              </span>
                            </>
                          )}
                        </div>
                        <ResponseDetails
                          reasoning={leadRun.reasoning}
                          showReasoning={agents.find((a) => a.name === leadRun.name)?.show_reasoning ?? false}
                          responseTimeMs={leadRun.response_time_ms}
                        />
                        {leadRun.text ? (
                          <MessageMarkdown text={leadRun.text} />
                        ) : (
                          <div className="py-1 text-sm text-muted-foreground">
                            <ThinkingMessage
                              key={leadRun.phase}
                              kind={leadRun.phase === "contributing" ? "review" : "merge"}
                            />
                          </div>
                        )}
                        </CardContent>
                      </Card>
                    )}
                  </div>
                )}

                {activeBusy && browserHandoffs.map((handoff) => (
                  <BrowserHandoffCard
                    key={handoff.handoff_id}
                    handoff={handoff}
                    busy={resolvingBrowserHandoffs.includes(handoff.handoff_id)}
                    onResolve={(action, note) => resolveBrowserHandoff(handoff, action, note)}
                    onOpenBrowser={openBrowserTab}
                    onRefreshPreview={refreshBrowserPreview}
                  />
                ))}

                <div ref={bottomRef} />
              </div>
              </div>
              {showScrollToBottom && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 border border-border/80 bg-secondary/95 shadow-lg backdrop-blur-md"
                  onClick={() => scrollToBottom()}
                  aria-label="Scroll to latest message"
                  title="Scroll to latest message"
                >
                  <ArrowDown /> Latest
                </Button>
              )}
            </div>

            {/* composer */}
            <div className="crewbot-composer-dock shrink-0 pb-4 pt-3">
              <div className="crewbot-chat-content mx-auto">
                {attachments.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {attachments.map((a) => (
                      <div key={a.path} className="flex items-center gap-1">
                        <Badge variant="secondary" className="max-w-[240px] gap-1">
                          <Paperclip />
                          <span className="truncate">{a.name}</span>
                        </Badge>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() =>
                            setAttachments((x) =>
                              x.filter((y) => y.path !== a.path),
                            )
                          }
                          title="Remove attachment"
                          aria-label={`Remove ${a.name}`}
                        >
                          <X />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="relative isolate w-full">
                  <div className="relative z-20">
                    <MessageComposer
                      key={`${activeId || "new"}-${composerResetKey}`}
                      agents={regularAgents}
                      selectedAgent={selectedAgent}
                      teamMode={teamMode}
                      teamIds={teamIds}
                      attachments={attachments}
                      inputRef={taRef}
                      busy={activeBusy}
                      enterToSend={state?.settings.enter_to_send ?? true}
                      seed={draftSeed}
                      onSeedApplied={consumeDraftSeed}
                      onAttach={openAttachmentPicker}
                      onSend={sendFromComposer}
                      onStop={stop}
                      screenSharing={screenSession.running}
                      screenShareDisabled={screenSession.busy || !screenSession.capabilities?.supported || (!screenSession.running && !screenAgentsSupportImages)}
                      onShareScreen={() => void (screenSession.running ? screenSession.stop() : screenSession.start(undefined, normalChatDesktopControlRequested))}
                    />
                  </div>
                </div>
              </div>
            </div>
              </div>
              {showTeamSettings && (
                <div
                  className={`crewbot-settings-drawer-slot${teamSettingsOpen ? " is-open" : ""}`}
                  aria-hidden={!teamSettingsOpen}
                  inert={!teamSettingsOpen}
                >
                  <TeamChatSettingsDrawer
                    title={teamTitle || active?.title || ""}
                    onTitleChange={setTeamTitle}
                    icon={teamIcon}
                    onIconChange={setTeamIcon}
                    color={teamColor}
                    onColorChange={setTeamColor}
                    instructions={teamInstructions}
                    onInstructionsChange={setTeamInstructions}
                    chatOnlyMemory={teamChatOnlyMemory}
                    onChatOnlyMemoryChange={setTeamChatOnlyMemory}
                    globalMemoryEnabled={state?.settings.memory_enabled ?? true}
                    providers={state?.providers || []}
                    agents={regularAgents}
                    rosterLocked={Boolean(activeId)}
                    onSaveAgentConfig={saveAgentModelConfig}
                    screenSessionControl={screenSession.capabilities?.desktop_control ? (
                      <ScreenSessionControl
                        controller={screenSession}
                        canShare={screenAgentsSupportImages}
                        disabled={activeBusy}
                        showSessionButton={false}
                        toggleOnly
                        controlId="team-chat-settings-screen-control"
                        teamMode
                        desktopControlRequested={normalChatDesktopControlRequested}
                        onDesktopControlRequestedChange={setNormalChatDesktopControlRequested}
                      />
                    ) : undefined}
                    screenControlId="team-chat-settings-screen-control"
                    onOpenAgent={openAgentChat}
                    selectedAgentIds={teamIds}
                    onToggleAgent={(id) => {
                      setTeamIds((current) => {
                        if (current.includes(id)) return current.filter((memberId) => memberId !== id);
                        return current.length >= 4 ? current : [...current, id];
                      });
                    }}
                    leadAgentId={currentLeadId}
                    onLeadAgentChange={setLeadId}
                    saving={savingTeamSettings}
                    onSave={() => void saveTeamSettings()}
                    onClose={() => setTeamSettingsOpen(false)}
                  />
                </div>
              )}
              {!showTeamSettings && (
                <div
                  className={`crewbot-settings-drawer-slot${agentSettingsOpen ? " is-open" : ""}`}
                  aria-hidden={!agentSettingsOpen}
                  inert={!agentSettingsOpen}
                >
                  <ChatSettingsDrawer
                    title={chatSettingsTitle}
                    onTitleChange={setChatSettingsTitle}
                    agentId={agentId}
                    agents={agents}
                    providers={state?.providers || []}
                    allowAgentSelection={!activeId && !isDirectAgentChat}
                    onAgentChange={chooseAgent}
                    onSaveAgentConfig={saveAgentModelConfig}
                    screenSessionControl={screenSession.capabilities?.desktop_control ? (
                      <ScreenSessionControl
                        controller={screenSession}
                        canShare={screenAgentsSupportImages}
                        disabled={activeBusy}
                        showSessionButton={false}
                        toggleOnly
                        controlId="chat-settings-screen-control"
                        desktopControlRequested={normalChatDesktopControlRequested}
                        onDesktopControlRequestedChange={setNormalChatDesktopControlRequested}
                      />
                    ) : undefined}
                    screenControlId="chat-settings-screen-control"
                    instructions={chatSettingsInstructions}
                    onInstructionsChange={setChatSettingsInstructions}
                    workspace={chatSettingsWorkspace}
                    onWorkspaceChange={setChatSettingsWorkspace}
                    onBrowseWorkspace={() => setPicker("workspace")}
                    saving={savingChatSettings}
                    onSave={() => void saveChatSettings()}
                    onClose={() => setAgentSettingsOpen(false)}
                  />
                </div>
              )}
            </div>
          </>
        )}
        </Suspense>
        </ToolbarActionsContext.Provider>
      </main>
      )}
      </div>

      {terminalOpen && isTauri() && (
        <Suspense fallback={null}>
          <LocalProcessesDrawer
            open
            agents={localAccessAgents}
            workspace={active?.workspace || state?.settings.workspace || state?.home}
            defaultAgentId={selectedAgent?.local_access_enabled ? selectedAgent.id : undefined}
            onOpenPreview={async (url) => {
              await navigateBrowser(url);
              setTerminalOpen(false);
            }}
            onClose={() => setTerminalOpen(false)}
          />
        </Suspense>
      )}

      {picker !== null && (
        <Suspense fallback={<div className="crewbot-route-loading" role="status">Opening file picker</div>}>
          <FilePicker
            open
            mode={picker === "workspace" ? "workspace" : "attach"}
            initialPath={active?.workspace || state?.settings.workspace || state?.home}
            onClose={() => setPicker(null)}
            onAttach={(files) => {
              setAttachments((a) => {
                const map = new Map(a.map((x) => [x.path, x]));
                for (const f of files) map.set(f.path, f);
                return [...map.values()];
              });
              setPicker(null);
              taRef.current?.focus();
            }}
            onUseFolder={setWorkspace}
          />
        </Suspense>
      )}
      {pendingSidebarConfirmation && (
        <ConfirmationDialog
          title={pendingSidebarConfirmation.kind === "delete-chat"
            ? "Delete this chat?"
            : pendingSidebarConfirmation.kind === "clear-yarn-chat"
              ? `Clear ${pendingSidebarConfirmation.agent.name}'s chat?`
              : `Delete ${pendingSidebarConfirmation.agent.name} Agent?`}
          description={pendingSidebarConfirmation.kind === "delete-chat"
            ? `“${pendingSidebarConfirmation.conversation.title}” and its messages will be removed from CrewBot. This cannot be undone.`
            : pendingSidebarConfirmation.kind === "clear-yarn-chat"
              ? `This removes the messages from ${pendingSidebarConfirmation.agent.name}'s Agent chat while keeping the Agent, its chat setup, and files on disk.`
              : `This removes ${pendingSidebarConfirmation.agent.name} from CrewBot and deletes its one-to-one chat. Existing team chat history and files on disk stay, and this Agent is removed from team rosters.`}
          confirmLabel={pendingSidebarConfirmation.kind === "delete-chat"
            ? "Delete chat"
            : pendingSidebarConfirmation.kind === "clear-yarn-chat"
              ? "Clear chat"
              : "Delete Agent"}
          busy={sidebarConfirmationBusy}
          error={sidebarConfirmationError}
          onConfirm={() => void confirmSidebarAction()}
          onCancel={cancelSidebarConfirmation}
        >
          {pendingSidebarConfirmation.kind === "clear-yarn-chat" && (
            <div className="mt-4 rounded-lg border border-border bg-muted/40 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">Keep shared memory</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">Leave CrewBot's saved note in place.</div>
                </div>
                <Switch
                  checked={keepYarnSharedMemory}
                  disabled={sidebarConfirmationBusy}
                  onCheckedChange={setKeepYarnSharedMemory}
                  aria-label="Keep shared memory when clearing chat"
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                CrewBot stores one saved memory note shared across all Agents. Turning this off clears that shared note too. Files already on disk remain untouched.
              </p>
            </div>
          )}
        </ConfirmationDialog>
      )}
    </div>
  );
}

type MessageHistoryItem =
  | { kind: "message"; message: Message }
  | { kind: "team-replies"; key: string; messages: Message[] };

type TeamReplyGroup = {
  key: string;
  runId: string;
  agentId: string;
  firstIndex: number;
  hasSynthesis: boolean;
  messages: Message[];
};

function groupTeamReplies(messages: Message[]): MessageHistoryItem[] {
  const groupsByRun = new Map<string, TeamReplyGroup[]>();
  const groupByKey = new Map<string, TeamReplyGroup>();

  messages.forEach((message, index) => {
    if (message.role !== "assistant") return;
    const meta = metaOf(message);
    const runId = typeof meta?.team_run_id === "string" ? meta.team_run_id : "";
    const agentId = typeof meta?.agent_id === "string" ? meta.agent_id : "";
    if (!runId || !agentId) return;

    const key = `${runId}\u0000${agentId}`;
    let group = groupByKey.get(key);
    if (!group) {
      group = {
        key,
        runId,
        agentId,
        firstIndex: index,
        hasSynthesis: false,
        messages: [],
      };
      groupByKey.set(key, group);
      const runGroups = groupsByRun.get(runId) || [];
      runGroups.push(group);
      groupsByRun.set(runId, runGroups);
    }
    group.messages.push(message);
    group.hasSynthesis ||= meta?.synthesis === true;
  });

  const groupedMessageIds = new Set(
    [...groupByKey.values()].flatMap((group) => group.messages.map((message) => message.id)),
  );
  const emittedRuns = new Set<string>();
  const items: MessageHistoryItem[] = [];

  messages.forEach((message) => {
    const meta = message.role === "assistant" ? metaOf(message) : null;
    const runId = typeof meta?.team_run_id === "string" ? meta.team_run_id : "";
    if (runId && groupedMessageIds.has(message.id)) {
      if (emittedRuns.has(runId)) return;
      emittedRuns.add(runId);
      const runGroups = [...(groupsByRun.get(runId) || [])].sort(
        (left, right) => Number(left.hasSynthesis) - Number(right.hasSynthesis) || left.firstIndex - right.firstIndex,
      );
      for (const group of runGroups) {
        items.push({ kind: "team-replies", key: group.key, messages: group.messages });
      }
      return;
    }
    items.push({ kind: "message", message });
  });

  return items;
}

const MessageHistory = memo(function MessageHistory({
  messages,
  agents,
  profileImage,
  pendingApprovals,
  answeringApprovals,
  secondApprovalId,
  approvalClock,
  onDecideApproval,
  onOpenAgent,
  onOpenSkill,
  onDeleteMessage,
}: {
  messages: Message[];
  agents: Agent[];
  profileImage?: string | null;
  pendingApprovals: McpApprovalRequest[];
  answeringApprovals: string[];
  secondApprovalId: string | null;
  approvalClock: number;
  onDecideApproval: (request: McpApprovalRequest, approved: boolean, allowForTask?: boolean, confirmed?: boolean) => Promise<void>;
  onOpenAgent: (agent: Agent) => void;
  onOpenSkill: (skillId: string) => void;
  onDeleteMessage: (messageId: string) => Promise<void>;
}) {
  const items = useMemo(() => groupTeamReplies(messages), [messages]);
  const [pendingDelete, setPendingDelete] = useState<Message | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteDialogRef = useRef<HTMLElement>(null);

  const requestDelete = (message: Message) => {
    setPendingDelete(message);
    setDeleteError("");
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await onDeleteMessage(pendingDelete.id);
      setPendingDelete(null);
    } catch {
      setDeleteError("CrewBot couldn't delete this message. Try again.");
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (!pendingDelete) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    deleteDialogRef.current?.querySelector<HTMLElement>("[data-delete-cancel]")?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPendingDelete(null);
        return;
      }
      if (event.key !== "Tab") return;
      const buttons = deleteDialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])");
      if (!buttons?.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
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
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [pendingDelete]);

  return (
    <>
      {items.map((item) => (
        item.kind === "message" ? (
          <MessageRow
            key={item.message.id}
            m={item.message}
            agents={agents}
            profileImage={profileImage}
            pendingApprovals={pendingApprovals}
            answeringApprovals={answeringApprovals}
            secondApprovalId={secondApprovalId}
            approvalClock={approvalClock}
            onDecideApproval={onDecideApproval}
            onOpenAgent={onOpenAgent}
            onOpenSkill={onOpenSkill}
            showReasoning={agents.find((agent) => agent.id === metaOf(item.message)?.agent_id)?.show_reasoning ?? false}
            onDelete={() => requestDelete(item.message)}
          />
        ) : item.messages.length === 1 ? (
          <MessageRow
            key={item.messages[0].id}
            m={item.messages[0]}
            agents={agents}
            profileImage={profileImage}
            pendingApprovals={pendingApprovals}
            answeringApprovals={answeringApprovals}
            secondApprovalId={secondApprovalId}
            approvalClock={approvalClock}
            onDecideApproval={onDecideApproval}
            onOpenAgent={onOpenAgent}
            onOpenSkill={onOpenSkill}
            showReasoning={agents.find((agent) => agent.id === metaOf(item.messages[0])?.agent_id)?.show_reasoning ?? false}
            onDelete={() => requestDelete(item.messages[0])}
          />
        ) : (
          <TeamReplyGroupView
            key={item.key}
            messages={item.messages}
            agents={agents}
            onOpenAgent={onOpenAgent}
            onRequestDelete={requestDelete}
          />
        )
      ))}
      {pendingDelete && (
        <div
          className="crewbot-dialog-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) setPendingDelete(null);
          }}
        >
          <section
            ref={deleteDialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-message-title"
            aria-describedby="delete-message-description"
            tabIndex={-1}
            className="crewbot-dialog-panel w-full max-w-sm rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl outline-none"
          >
            <h2 id="delete-message-title" className="text-base font-semibold">Delete this message?</h2>
            <p id="delete-message-description" className="mt-2 text-sm text-muted-foreground">
              This message will be removed from this conversation. This cannot be undone.
            </p>
            {deleteError && <p role="alert" className="mt-3 text-sm text-destructive">{deleteError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                data-delete-cancel
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
              >
                Cancel
              </Button>
              <Button type="button" variant="destructive" disabled={deleting} onClick={() => void confirmDelete()}>
                {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
                Delete message
              </Button>
            </div>
          </section>
        </div>
      )}
    </>
  );
});

function McpApprovalBroadcast({
  approval,
  pendingApprovals,
  answeringApprovals,
  secondApprovalId,
  approvalClock,
  onDecideApproval,
}: {
  approval: McpApprovalRequest;
  pendingApprovals: McpApprovalRequest[];
  answeringApprovals: string[];
  secondApprovalId: string | null;
  approvalClock: number;
  onDecideApproval: (request: McpApprovalRequest, approved: boolean, allowForTask?: boolean, confirmed?: boolean) => Promise<void>;
}) {
  const liveRequest = pendingApprovals.find((item) => item.approval_id === approval.approval_id);
  const request = liveRequest ?? approval;
  const status = approval.status ?? "pending";
  const isPending = status === "pending" && Boolean(liveRequest);
  const secondStep = Boolean(request.requires_second_approval
    && (request.first_approval_received || secondApprovalId === request.approval_id));
  const isLocalReplyGrant = Boolean(request.task_approval_label
    && request.tool_name.startsWith("crewbot_local_")
    && !request.requires_second_approval);
  const secondsLeft = Math.max(0, Math.ceil((request.expires_at_ms - approvalClock) / 1000));
  const isAnswering = answeringApprovals.includes(request.approval_id);
  const expired = secondsLeft === 0 && isPending;
  const description = request.tool_description?.trim() ?? "";
  const compactDescription = description.length > 180
    ? `${description.slice(0, 177).trimEnd()}…`
    : description;
  const dangerReason = request.danger_reason?.trim() ?? "";
  const compactDangerReason = dangerReason.length > 120
    ? `${dangerReason.slice(0, 117).trimEnd()}…`
    : dangerReason;
  const statusLabel = status === "approved"
    ? (approval.allow_for_task ? "Allowed for this reply" : "Approved")
    : status === "denied" ? "Denied"
      : status === "expired" ? "Expired"
        : status === "cancelled" ? "Cancelled"
          : secondStep ? "Second approval needed"
            : expired ? "Expired"
              : isPending ? "Approval needed" : "Waiting for decision";

  return (
    <div
      role="group"
      aria-label={`Tool approval: ${statusLabel}`}
      data-interaction-component="mcp-approval-broadcast"
      className="crewbot-message-row mb-6 min-w-0 pr-8 text-xs text-muted-foreground"
    >
      <section className="ml-[50px] w-[min(82%,52rem)] min-w-0 rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5 text-foreground shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status === "denied" || status === "expired" ? "destructive" : "secondary"}>
            {statusLabel}
          </Badge>
          <span className="min-w-0 font-medium">
            {request.agent_name} {isPending ? "wants to use" : "requested"}{" "}
            <code className="break-all text-xs">{request.tool_name}</code>
          </span>
          {isPending && pendingApprovals.length > 1 && (
            <span className="text-muted-foreground">{pendingApprovals.length} waiting</span>
          )}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {request.requires_second_approval
            ? secondStep
              ? "Confirm the action again to continue."
              : "This action needs two approvals."
            : compactDangerReason
              ? compactDangerReason
              : request.read_only
                ? "Read only."
                : ["crewbot_local_write_file", "crewbot_local_run_command"].includes(request.tool_name)
                  ? "Local file or command action."
                  : "May change app data."}
          {!request.requires_second_approval && (isLocalReplyGrant
            ? " This approval covers routine Local Access for this reply."
            : request.task_approval_label
              ? ` Allow once or for this reply.`
              : " Applies to this call only.")}
          {!liveRequest && status === "pending" && " No longer waiting."}
        </p>
        {compactDescription && (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground" title={description.length > 180 ? description : undefined}>
            {compactDescription}
          </p>
        )}
        {Object.keys(request.arguments ?? {}).length > 0 ? (
          <div className="mt-2">
            <div className="mb-1 text-xs font-medium text-muted-foreground">Parameters</div>
            <pre className="max-h-32 overflow-auto rounded-md bg-background/70 px-2.5 py-2 text-xs whitespace-pre-wrap break-words">
              {JSON.stringify(request.arguments, null, 2)}
            </pre>
          </div>
        ) : null}
        {isPending && (
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-3">
            <span className="mr-auto text-xs text-muted-foreground">
              {expired ? "Request expired" : `Expires in ${formatMcpApprovalCountdown(secondsLeft)}`}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isAnswering || expired}
              onClick={() => void onDecideApproval(request, false)}
            >
              Deny
            </Button>
            {request.task_approval_label && !request.requires_second_approval && !isLocalReplyGrant && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isAnswering || expired}
                onClick={() => void onDecideApproval(request, true, true)}
              >
                Allow for this reply
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="min-w-36 justify-center"
              disabled={isAnswering || expired}
              onClick={() => void onDecideApproval(request, true, isLocalReplyGrant, secondStep)}
            >
              {isAnswering && <Loader2 className="animate-spin" />}
              {secondStep ? "Confirm action" : isLocalReplyGrant ? "Allow for this reply" : "Allow once"}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

function TeamReplyGroupView({
  messages,
  agents,
  onOpenAgent,
  onRequestDelete,
}: {
  messages: Message[];
  agents: Agent[];
  onOpenAgent: (agent: Agent) => void;
  onRequestDelete: (message: Message) => void;
}) {
  const first = messages[0];
  const firstMeta = metaOf(first);
  const firstName = firstMeta?.agent_name as string | undefined;
  const firstColor = (firstMeta?.agent_color as string | undefined) || "var(--primary)";
  const agent = agents.find((candidate) => candidate.id === firstMeta?.agent_id);
  const avatarStyle = (firstMeta?.agent_avatar_style as string | undefined) || agent?.avatar_style;

  return (
    <div className="crewbot-message-row group mb-8 pr-8" data-crewbot-message>
      <div className="mb-1 ml-[50px] flex items-center gap-2">
        <AgentIdentity
          agent={agent}
          fallbackName={firstName}
          fallbackColor={firstColor}
          fallbackAvatarStyle={avatarStyle}
          showAvatar={false}
          onOpenAgent={onOpenAgent}
        />
      </div>
      <div className="space-y-2">
        {messages.map((message, index) => {
          const meta = metaOf(message);
          const showReasoning = agents.find((candidate) => candidate.id === meta?.agent_id)?.show_reasoning ?? false;
          const isLastReply = index === messages.length - 1;

          return (
            <div key={message.id}>
              <div className="ml-[50px]">
                {meta?.synthesis === true && (
                  <Badge variant="outline" className="mb-1">Lead summary</Badge>
                )}
                <ResponseDetails
                  reasoning={meta?.reasoning}
                  showReasoning={showReasoning}
                  responseTimeMs={meta?.response_time_ms}
                  toolActivities={meta?.tool_activities}
                  memorySaved={meta?.memory_saved === true}
                />
              </div>
              <div className="flex min-w-0 items-end gap-3">
                {isLastReply ? (
                  <AgentAvatar name={firstName} color={agent?.color || firstColor} avatarStyle={avatarStyle} size={38} />
                ) : (
                  <div className="size-[38px] shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0 max-w-[86%] flex-1">
                  <Bubble variant="muted" align="start">
                    <BubbleContent className="rounded-xl">
                      <MessageMarkdown text={message.content} />
                    </BubbleContent>
                  </Bubble>
                </div>
              </div>
              <div className="ml-[50px] mt-1 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => navigator.clipboard.writeText(message.content).catch(() => {})}
                  title="Copy response"
                  aria-label="Copy response"
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive"
                  onClick={() => onRequestDelete(message)}
                  title="Delete message"
                  aria-label="Delete message"
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MessageRow({
  m,
  onDelete,
  showReasoning,
  agents,
  profileImage,
  pendingApprovals,
  answeringApprovals,
  secondApprovalId,
  approvalClock,
  onDecideApproval,
  onOpenAgent,
  onOpenSkill,
}: {
  m: Message;
  onDelete: () => void;
  showReasoning: boolean;
  agents: Agent[];
  profileImage?: string | null;
  pendingApprovals: McpApprovalRequest[];
  answeringApprovals: string[];
  secondApprovalId: string | null;
  approvalClock: number;
  onDecideApproval: (request: McpApprovalRequest, approved: boolean, allowForTask?: boolean, confirmed?: boolean) => Promise<void>;
  onOpenAgent: (agent: Agent) => void;
  onOpenSkill: (skillId: string) => void;
}) {
  const meta = useMemo(() => metaOf(m), [m.meta]);

  if (m.role === "system" && meta?.mcp_approval) {
    return (
      <McpApprovalBroadcast
        approval={meta.mcp_approval as McpApprovalRequest}
        pendingApprovals={pendingApprovals}
        answeringApprovals={answeringApprovals}
        secondApprovalId={secondApprovalId}
        approvalClock={approvalClock}
        onDecideApproval={onDecideApproval}
      />
    );
  }

  if (m.role === "user") {
    const display = meta?.display ?? m.content;
    const atts: { name: string; path: string }[] = Array.isArray(
      meta?.attachments,
    )
      ? meta.attachments
      : [];
    const assignedAgents = Array.isArray(meta?.assigned_agents)
      ? meta.assigned_agents
      : [];
    const assignmentSkillId =
      meta?.assignment_skill_id === TEAM_ROUTING_SKILL_ID
        ? meta.assignment_skill_id
        : TEAM_ROUTING_SKILL_ID;
    const failureReason = typeof meta?.failure_reason === "string" ? meta.failure_reason : "";
    const isNoReply = !failureReason || /did not receive a reply|no reply/i.test(failureReason);
    const hasStatusBroadcast = Boolean(meta?.failed);
    return (
      <>
        <div className={`crewbot-message-row group flex items-end justify-end gap-2 pr-8 ${assignedAgents.length > 0 || hasStatusBroadcast ? "mb-2" : "mb-6"}`} data-crewbot-message>
          <div className="mb-0.5 flex shrink-0 justify-end opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <Button
              variant="ghost"
              size="icon-xs"
              className="hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive"
              onClick={onDelete}
              title="Delete message"
              aria-label="Delete message"
            >
              <Trash2 />
            </Button>
          </div>
          <div className="flex min-w-0 max-w-[72%] flex-col items-end gap-1">
            <div className="flex min-w-0 max-w-full items-end gap-2">
              {atts.length > 0 && (
                <div className="mb-2 flex flex-wrap justify-end gap-2">
                  {atts.map((a, i) => (
                    <Badge key={i} variant="outline" className="max-w-[240px]" title={a.path}>
                      <Paperclip />
                      <span className="truncate">{a.name}</span>
                    </Badge>
                  ))}
                </div>
              )}
              <Bubble variant="default" align="end" className="max-w-full">
                <BubbleContent
                  className="whitespace-pre-wrap break-words rounded-xl"
                >
                  {display}
                </BubbleContent>
              </Bubble>
            </div>
          </div>
          <Avatar aria-label="You">
            <AvatarImage src={profileImage || undefined} alt="" />
            <AvatarFallback>
              <UserRound />
            </AvatarFallback>
          </Avatar>
        </div>
        {hasStatusBroadcast && (
          <div
            role="status"
            aria-label={isNoReply ? "No reply" : "Request failed"}
            data-interaction-component="message-status-broadcast"
            className="mb-2 flex w-full min-w-0 items-center justify-center gap-3 text-xs text-destructive"
          >
            <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-destructive/20" />
            <div className="flex min-w-0 max-w-[min(90%,42rem)] flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full border border-destructive/25 bg-destructive/5 px-3 py-1 text-center">
              <span className="shrink-0 font-medium">{isNoReply ? "No reply" : "Request failed"}</span>
              {failureReason && <span className="break-words">{failureReason}</span>}
            </div>
            <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-destructive/20" />
          </div>
        )}
        {assignedAgents.length > 0 && (
          <div
            role="status"
            aria-label={`Assigned to ${assignedAgents.map((assigned) => assigned.name).join(", ")}`}
            data-interaction-component="team-assignment-broadcast"
            data-skill-id={assignmentSkillId}
            className="mb-6 flex w-full min-w-0 items-center justify-center gap-3 text-xs text-muted-foreground"
          >
            <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-border/70" />
            <div className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-full border border-border/70 bg-muted/30 px-3 py-1">
              <span className="font-medium">Assigned to</span>
              {assignedAgents.map((assigned, index) => (
                <span key={assigned.id} className="inline-flex items-center gap-0.5">
                  {index > 0 && (
                    <span aria-hidden="true">
                      {index === assignedAgents.length - 1
                        ? assignedAgents.length > 2 ? ", and " : " and "
                        : ", "}
                    </span>
                  )}
                  <AgentIdentity
                    agent={agents.find((agent) => agent.id === assigned.id)}
                    fallbackName={assigned.name}
                    fallbackColor={assigned.color}
                    fallbackAvatarStyle={assigned.avatar_style}
                    showModel={false}
                    size="sm"
                    onOpenAgent={onOpenAgent}
                    className="h-5 px-1 text-xs text-muted-foreground"
                  />
                </span>
              ))}
              <span aria-hidden="true" className="text-border">·</span>
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-5 px-1 text-xs text-muted-foreground"
                onClick={() => onOpenSkill(assignmentSkillId)}
                aria-label="Open Team Routing Skill"
                title="Open the skill that guides team routing"
              >
                Team Routing Skill
              </Button>
            </div>
            <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-border/70" />
          </div>
        )}
      </>
    );
  }

  const name = meta?.agent_name as string | undefined;
  const color = (meta?.agent_color as string | undefined) || "var(--primary)";
  const agent = agents.find((candidate) => candidate.id === meta?.agent_id);
  const avatarStyle = (meta?.agent_avatar_style as string | undefined) || agent?.avatar_style;
  const badge = meta?.synthesis ? "lead" : "";

  return (
    <div className="crewbot-message-row group mb-8 pr-8" data-crewbot-message>
      <div className="mb-1 ml-[50px] flex items-center gap-2">
        <AgentIdentity
          agent={agent}
          fallbackName={name}
          fallbackColor={color}
          fallbackAvatarStyle={avatarStyle}
          showAvatar={false}
          onOpenAgent={onOpenAgent}
        />
        {badge && <Badge variant="outline">{badge}</Badge>}
      </div>
      <div className="ml-[50px]">
        <ResponseDetails
          reasoning={meta?.reasoning}
          showReasoning={showReasoning}
          responseTimeMs={meta?.response_time_ms}
          toolActivities={meta?.tool_activities}
          memorySaved={meta?.memory_saved === true}
        />
      </div>
      <div className="flex min-w-0 items-end gap-3">
        <AgentAvatar name={name} color={agent?.color || color} avatarStyle={avatarStyle} size={38} />
        <div className="min-w-0 max-w-[86%] flex-1">
          <Bubble variant="muted" align="start">
            <BubbleContent className="rounded-xl">
              <MessageMarkdown text={m.content} />
            </BubbleContent>
          </Bubble>
        </div>
      </div>
      <div className="ml-[50px] mt-1 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() =>
            navigator.clipboard.writeText(m.content).catch(() => {})
          }
          title="Copy response"
          aria-label="Copy response"
        >
          <Copy />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          className="hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive"
          onClick={onDelete}
          title="Delete message"
          aria-label="Delete message"
        >
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}
