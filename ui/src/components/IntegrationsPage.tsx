import { useEffect, useMemo, useRef, useState } from "react";
import { emit } from "@tauri-apps/api/event";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
  ArrowLeft,
  Code2,
  Check,
  ExternalLink,
  FileText,
  Globe2,
  Loader2,
  MessageSquareText,
  Monitor,
  Palette,
  Pencil,
  Plug,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Unplug,
  Upload,
  UsersRound,
  type LucideIcon,
} from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { Agent, api, ExternalIntegrationName, ExternalIntegrationSearch, ExternalIntegrationStatus, GitHubRepo, IntegrationStatus, SkillSummary } from "../api";
import AgentAvatar from "./AgentAvatar";
import AgentAvatarPicker from "./AgentAvatarPicker";
import DirectoryItemCard from "./DirectoryItemCard";
import Markdown from "./Markdown";
import ToolbarActions from "./ToolbarActions";

type SkillDraft = {
  name: string;
  description: string;
  instructions: string;
  source: string;
  metadata: Record<string, string>;
};

const EXTERNAL_INTEGRATIONS: Record<ExternalIntegrationName, {
  name: string;
  summary: string;
  permissions: string;
  tokenLabel: string;
  placeholder: string;
  helpUrl: string;
  helpLabel: string;
  needsJiraDetails?: boolean;
}> = {
  notion: {
    name: "Notion",
    summary: "Find pages in a workspace shared with your Notion integration.",
    permissions: "Create an internal integration with read content access, then share the pages or parent pages you want Loom to search. Loom only searches and reads matching page details.",
    tokenLabel: "Internal integration secret",
    placeholder: "ntn_… or secret_…",
    helpUrl: "https://www.notion.so/profile/integrations",
    helpLabel: "Manage Notion integrations",
  },
  linear: {
    name: "Linear",
    summary: "Search issues and use Linear's provider MCP tools from your Agents.",
    permissions: "Create a Linear API key for your account. Loom uses it for issue search and to discover tools from Linear's official MCP server. The key inherits your account permissions; Loom asks before any remote change.",
    tokenLabel: "Linear API key",
    placeholder: "lin_api_…",
    helpUrl: "https://linear.app/settings/api",
    helpLabel: "Manage Linear API keys",
  },
  slack: {
    name: "Slack",
    summary: "Search messages available to your Slack account.",
    permissions: "Use a Slack user token with the search:read scope. Loom searches messages only; message visibility follows your Slack account and workspace policies.",
    tokenLabel: "Slack user token",
    placeholder: "xoxp-…",
    helpUrl: "https://api.slack.com/apps",
    helpLabel: "Manage Slack apps and tokens",
  },
  gitlab: {
    name: "GitLab",
    summary: "Search issues across projects available to your GitLab account.",
    permissions: "Create a GitLab personal access token with read_api and read_user scopes. Loom uses it to verify your account and search issues; it does not write to GitLab.",
    tokenLabel: "GitLab personal access token",
    placeholder: "glpat-…",
    helpUrl: "https://gitlab.com/-/user_settings/personal_access_tokens",
    helpLabel: "Manage GitLab access tokens",
  },
  jira: {
    name: "Jira",
    summary: "Search issues in your Jira Cloud site.",
    permissions: "Create an Atlassian API token. Connect with the Atlassian account email and Jira Cloud site associated with it. Loom uses Jira's read-only issue search API; it does not create or change issues.",
    tokenLabel: "Atlassian API token",
    placeholder: "Paste your API token",
    helpUrl: "https://id.atlassian.com/manage-profile/security/api-tokens",
    helpLabel: "Manage Atlassian API tokens",
    needsJiraDetails: true,
  },
};

const EXTERNAL_INTEGRATION_ICON_TONES: Record<ExternalIntegrationName, string> = {
  notion: "bg-white text-black dark:bg-white dark:text-black",
  linear: "bg-[#5E6AD2] text-white",
  slack: "bg-white text-[#611f69] dark:bg-white",
  gitlab: "bg-[#fc6d26] text-white",
  jira: "bg-[#1868db] text-white",
};

function ExternalIntegrationIcon({ service, className = "size-11" }: { service: ExternalIntegrationName; className?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-2xl border border-border/40 shadow-sm ${className} ${EXTERNAL_INTEGRATION_ICON_TONES[service]}`}>
      <ExternalIntegrationMark service={service} />
    </span>
  );
}

function ExternalIntegrationMark({ service }: { service: ExternalIntegrationName }) {
  // Embedded Simple Icons brand marks keep the cards crisp and available offline.
  return (
    <svg viewBox="0 0 24 24" className="size-5" role="img" aria-label={`${EXTERNAL_INTEGRATIONS[service].name} logo`}>
      {service === "notion" && <path fill="currentColor" d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z" />}
      {service === "linear" && <path fill="currentColor" d="M2.886 4.18A11.982 11.982 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556c-.524.33-1.075.62-1.65.866L.951 7.277c.247-.575.537-1.126.866-1.65ZM.322 9.163l14.515 14.515c-.71.172-1.443.282-2.195.322L0 11.358a12 12 0 0 1 .322-2.195Zm-.17 4.862 9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z" />}
      {service === "slack" && <path fill="currentColor" d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z" />}
      {service === "gitlab" && <path fill="currentColor" d="M23.955 13.587 22.5 9.16 19.616.283a.75.75 0 0 0-1.426 0l-2.884 8.877H8.694L5.81.283a.75.75 0 0 0-1.426 0L1.5 9.16.045 13.587a1.5 1.5 0 0 0 .543 1.677l11.04 8.023a.75.75 0 0 0 .874 0l11.04-8.023a1.5 1.5 0 0 0 .543-1.677Z" />}
      {service === "jira" && <><path fill="currentColor" d="M11.53 2.08 2.14 11.47a1.82 1.82 0 0 0 0 2.57l8.39 8.39a1.82 1.82 0 0 0 2.57 0l8.39-8.39a1.82 1.82 0 0 0 0-2.57l-8.39-9.39a1.11 1.11 0 0 0-1.57 0Z"/><path fill="#fff" d="m12 7.1 4.9 4.9-4.9 4.9L7.1 12 12 7.1Z"/></>}
    </svg>
  );
}

function toIntegrationResults(service: ExternalIntegrationName, response: ExternalIntegrationSearch) {
  if (service === "notion") return (response.results || []).map((item) => ({
    id: item.id || item.url || item.title || "notion-page",
    title: item.title || "Untitled page",
    subtitle: item.last_edited_time ? `Edited ${new Date(item.last_edited_time).toLocaleDateString()}` : "Notion page",
    url: item.url,
  }));
  if (service === "linear") return (response.issues || []).map((item) => ({
    id: item.identifier || item.url || item.title || "linear-issue",
    title: [item.identifier, item.title].filter(Boolean).join(" · ") || "Untitled issue",
    subtitle: [item.state?.name, item.assignee?.name, item.team?.name].filter(Boolean).join(" · ") || item.description || "Linear issue",
    url: item.url,
  }));
  if (service === "jira") return (response.jira_issues || []).map((item) => ({
    id: item.key || item.url || item.summary || "jira-issue",
    title: [item.key, item.summary].filter(Boolean).join(" · ") || "Untitled issue",
    subtitle: [item.project, item.status, item.assignee].filter(Boolean).join(" · ") || "Jira issue",
    url: item.url,
  }));
  if (service === "gitlab") return (response.gitlab_issues || []).map((item) => ({
    id: item.id || item.web_url || item.title || "gitlab-issue",
    title: item.title || "GitLab issue",
    subtitle: [item.references?.full, item.state, item.author?.name].filter(Boolean).join(" · ") || "GitLab issue",
    url: item.web_url,
  }));
  return (response.messages || []).map((item) => ({
    id: item.ts || item.permalink || item.text || "slack-message",
    title: item.text || "Slack message",
    subtitle: [item.channel?.name && `#${item.channel.name}`, item.user_name].filter(Boolean).join(" · ") || "Slack message",
    url: item.permalink,
  }));
}

function ExternalIntegrationDetail({ service }: { service: ExternalIntegrationName }) {
  const definition = EXTERNAL_INTEGRATIONS[service];
  const [status, setStatus] = useState<ExternalIntegrationStatus | null>(null);
  const [token, setToken] = useState("");
  const [jiraEmail, setJiraEmail] = useState("");
  const [jiraSite, setJiraSite] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReturnType<typeof toIntegrationResults>>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = async () => {
    setLoading(true);
    try {
      setStatus(await api.externalIntegrationStatus(service));
    } catch (cause: any) {
      setError(cause.message || `Could not load ${definition.name} status.`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, [service]);

  const connect = async () => {
    if (!token.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      setStatus(await api.connectExternalIntegration(service, token.trim(), service === "jira"
        ? { email: jiraEmail.trim(), site: jiraSite.trim() }
        : undefined));
      setToken("");
      setResults([]);
      setHasSearched(false);
    } catch (cause: any) {
      setError(cause.message || `Could not connect ${definition.name}.`);
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await api.disconnectExternalIntegration(service);
      setStatus({ connected: false, account: null });
      setResults([]);
      setHasSearched(false);
    } catch (cause: any) {
      setError(cause.message || `Could not disconnect ${definition.name}.`);
    } finally {
      setBusy(false);
    }
  };

  const search = async () => {
    if (!query.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await api.searchExternalIntegration(service, query.trim());
      setResults(toIntegrationResults(service, response));
      setHasSearched(true);
    } catch (cause: any) {
      setError(cause.message || `Could not search ${definition.name}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-3">
          <ExternalIntegrationIcon service={service} />
          <h2 className="text-2xl font-semibold">{definition.name}</h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{definition.summary}</p>
      </div>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Card size="sm">
        <CardHeader>
          <CardTitle>Access</CardTitle>
          <CardDescription>{definition.permissions}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="animate-spin" /> Checking connection…</div>
          ) : status?.connected ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-muted-foreground">{status.account || "Connected"}</div>
              <Button variant="outline" onClick={() => void disconnect()} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Unplug />} Disconnect
              </Button>
            </div>
          ) : (
            <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
              {definition.needsJiraDetails && <>
                <label htmlFor="jira-integration-email" className="text-sm font-medium">Atlassian account email</label>
                <Input id="jira-integration-email" type="email" autoComplete="email" value={jiraEmail} onChange={(event) => setJiraEmail(event.target.value)} placeholder="you@example.com" disabled={busy} />
                <label htmlFor="jira-integration-site" className="text-sm font-medium">Jira Cloud site</label>
                <Input id="jira-integration-site" value={jiraSite} onChange={(event) => setJiraSite(event.target.value)} placeholder="your-workspace.atlassian.net" disabled={busy} />
              </>}
              <label htmlFor={`${service}-integration-token`} className="text-sm font-medium">{definition.tokenLabel}</label>
              <Input
                id={`${service}-integration-token`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder={definition.placeholder}
                disabled={busy}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <a className="inline-flex items-center gap-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" href={definition.helpUrl} target="_blank" rel="noreferrer">
                  {definition.helpLabel} <ExternalLink className="size-3.5" />
                </a>
                <Button type="submit" disabled={!token.trim() || (definition.needsJiraDetails && (!jiraEmail.trim() || !jiraSite.trim())) || busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Connect
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {status?.connected && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>Search {definition.name}</CardTitle>
            <CardDescription>Search is read-only. Results open in the source service.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}>
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${definition.name}…`} aria-label={`Search ${definition.name}`} />
              <Button type="submit" disabled={!query.trim() || busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Search />} Search
              </Button>
            </form>
            {results.length > 0 ? (
              <div className="divide-y divide-border/60 rounded-xl border border-border/60">
                {results.map((result) => (
                  <a key={result.id} href={result.url || undefined} target="_blank" rel="noreferrer" className="flex items-start gap-3 px-3 py-3 first:rounded-t-xl last:rounded-b-xl hover:bg-muted/50">
                    <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block whitespace-pre-wrap break-words text-sm font-medium">{result.title}</span>
                      {result.subtitle && <span className="mt-1 block truncate text-xs text-muted-foreground">{result.subtitle}</span>}
                    </span>
                    {result.url && <ExternalLink className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  </a>
                ))}
              </div>
            ) : hasSearched && !busy ? (
              <p className="text-sm text-muted-foreground">No matching results.</p>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

const MEGATHREAD_AGENT_ID = "loom-megathread";
const MEGATHREAD_REQUIRED_SKILLS = new Set(["mcp-integrations-tool-use", "browser-control"]);
const MEGATHREAD_FALLBACK: Agent = {
  id: MEGATHREAD_AGENT_ID,
  name: "Loom Assistant",
  provider_id: "",
  provider_name: "Not configured",
  model: "",
  system_prompt: "",
  color: "#8869d8",
  avatar_style: "megathread",
  show_reasoning: false,
  disabled_skill_ids: [],
  is_special: true,
};

function specialAgentSummary(agent: Agent): string {
  if (agent.id === MEGATHREAD_AGENT_ID) {
    return "A focused desktop helper with a floating face, private history, text and voice controls, and opt-in screen sessions.";
  }
  return agent.system_prompt.trim() || "A focused special agent with its own workflow.";
}

function GitHubLogo({ className = "size-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22v3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

function SkillArtwork({ skill }: { skill: SkillSummary }) {
  const identity = `${skill.id} ${skill.name} ${skill.description}`.toLowerCase();
  let Icon: LucideIcon = Sparkles;
  let tone = "from-primary/15 via-accent/45 to-chart-5/15 text-primary";
  if (/team|route|orchestrat|collaborat/.test(identity)) {
    Icon = UsersRound;
    tone = "from-chart-4/20 via-accent/40 to-primary/15 text-chart-4";
  } else if (/integrat|mcp|tool|service/.test(identity)) {
    Icon = Plug;
    tone = "from-chart-2/20 via-accent/40 to-primary/15 text-chart-2";
  } else if (/write|document|markdown|report|email/.test(identity)) {
    Icon = FileText;
    tone = "from-chart-3/20 via-accent/40 to-primary/15 text-chart-3";
  } else if (/search|browser|research|discover/.test(identity)) {
    Icon = Search;
    tone = "from-chart-5/20 via-accent/40 to-primary/15 text-chart-5";
  } else if (/code|git|develop|software|engineer/.test(identity)) {
    Icon = Code2;
    tone = "from-chart-4/20 via-accent/40 to-primary/15 text-chart-4";
  } else if (/design|image|visual|creative|art/.test(identity)) {
    Icon = Palette;
    tone = "from-chart-1/20 via-accent/40 to-chart-5/15 text-chart-1";
  }

  return (
    <div
      role="img"
      aria-label={`${skill.name} illustration`}
      className={`relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br ${tone}`}
    >
      <span className="absolute inset-[5px] rounded-[9px] border border-current/20" />
      <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-current/40" />
      <Icon className="relative size-5" strokeWidth={1.8} />
    </div>
  );
}

function parseMetadataValue(rawValue: string): string {
  const value = rawValue.replace(/\s+#.*$/, "").trim();
  if (!value) return "";
  if (value.startsWith("[") && value.endsWith("]")) {
    return value.slice(1, -1).split(",").map((part) => parseMetadataValue(part)).filter(Boolean).join(", ");
  }
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function parseSkillMetadata(frontmatter: string): Record<string, string> {
  const values: Record<string, string> = {};
  let inMetadataBlock = false;
  let activeListKey = "";

  for (const line of frontmatter.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;

    const topLevelField = line.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (topLevelField) {
      const key = topLevelField[1].toLowerCase();
      const rawValue = topLevelField[2].trim();
      inMetadataBlock = key === "metadata" && !rawValue;
      activeListKey = "";

      if (key === "metadata" && rawValue.startsWith("{") && rawValue.endsWith("}")) {
        const inlineFields = rawValue.slice(1, -1).matchAll(/([A-Za-z0-9_.-]+)\s*:\s*([^,}]+)/g);
        for (const [, inlineKey, inlineValue] of inlineFields) {
          values[`metadata.${inlineKey.toLowerCase()}`] = parseMetadataValue(inlineValue);
        }
      } else if (rawValue) {
        values[key] = parseMetadataValue(rawValue);
      } else if (key !== "metadata") {
        activeListKey = key;
      }
      continue;
    }

    const nestedField = line.match(/^\s+([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (nestedField) {
      const nestedKey = nestedField[1].toLowerCase();
      const key = inMetadataBlock ? `metadata.${nestedKey}` : nestedKey;
      const rawValue = nestedField[2].trim();
      activeListKey = rawValue ? "" : key;
      if (rawValue) values[key] = parseMetadataValue(rawValue);
      continue;
    }

    const listItem = line.match(/^\s+-\s+(.*)$/);
    if (listItem && activeListKey) {
      const item = parseMetadataValue(listItem[1]);
      if (item) values[activeListKey] = [values[activeListKey], item].filter(Boolean).join(", ");
    }
  }

  return values;
}

function parseSkillFile(source: string, fileName: string): SkillDraft | null {
  const frontmatter = source.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  const metadata = frontmatter?.[1] || "";
  const instructions = frontmatter ? source.slice(frontmatter[0].length).trim() : source.trim();
  if (!instructions) return null;

  const field = (key: string) => {
    const value = metadata.match(new RegExp(`^${key}:\\s*(.*)$`, "im"))?.[1]?.trim();
    return value?.replace(/^(["'])(.*)\1$/, "$2") || "";
  };
  const heading = instructions.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const fileTitle = fileName
    .replace(/\.(md|markdown)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  const firstParagraph = instructions
    .split(/\r?\n/)
    .filter((line) => line.trim() && !/^\s*#/.test(line) && !/^\s*```/.test(line))
    .join(" ")
    .replace(/[`*_]/g, "")
    .trim()
    .slice(0, 500);

  return {
    name: field("name") || heading || fileTitle || "Imported skill",
    description: field("description") || firstParagraph || "Imported Markdown skill.",
    instructions,
    source: fileName,
    metadata: parseSkillMetadata(metadata),
  };
}

function normalizedMetadataKey(key: string): string {
  return key.trim().toLowerCase().replace(/_/g, "-");
}

function metadataValue(metadata: Record<string, string>, candidates: string[]): string {
  const normalizedCandidates = new Set(candidates.map(normalizedMetadataKey));
  return Object.entries(metadata).find(([key, value]) =>
    normalizedCandidates.has(normalizedMetadataKey(key)) && value.trim(),
  )?.[1] || "";
}

function metadataLabel(key: string): string {
  return key.split(".").map((part) => part.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())).join(" · ");
}

function formatInstalledDate(timestamp: number | null): string {
  if (!timestamp || timestamp <= 0) return "Date unavailable";
  return new Date(timestamp * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function SkillDetailContent({
  skill,
  agents,
  agentsLoading,
  agentsError,
  savingAgentIds,
  onSaved,
  onReset,
  onToggleAvailability,
}: {
  skill: SkillSummary;
  agents: Agent[];
  agentsLoading: boolean;
  agentsError: string;
  savingAgentIds: Record<string, boolean>;
  onSaved: () => Promise<void>;
  onReset: () => Promise<void>;
  onToggleAvailability: (agent: Agent, enabled: boolean) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(skill.markdown || skill.instructions);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");

  useEffect(() => {
    setDraft(skill.markdown || skill.instructions);
    setEditing(false);
    setEditError("");
  }, [skill.id, skill.markdown, skill.instructions]);

  const saveBuiltinSkill = async () => {
    setSaving(true);
    setEditError("");
    try {
      await api.updateBuiltinSkill(skill.id, draft);
      await onSaved();
      setEditing(false);
    } catch (e: any) {
      setEditError(e.message || "Could not save this skill file.");
    } finally {
      setSaving(false);
    }
  };

  const resetBuiltinSkill = async () => {
    setSaving(true);
    setEditError("");
    try {
      await onReset();
      setEditing(false);
    } catch (e: any) {
      setEditError(e.message || "Could not reset this skill file.");
    } finally {
      setSaving(false);
    }
  };

  const metadata = skill.metadata || {};
  const version = metadataValue(metadata, ["version", "metadata.version"]);
  const author = metadataValue(metadata, [
    "author",
    "creator",
    "created-by",
    "maintainer",
    "metadata.author",
    "metadata.creator",
    "metadata.created-by",
    "metadata.maintainer",
  ]);
  const hiddenMetadata = new Set([
    "name",
    "description",
    "version",
    "author",
    "creator",
    "created-by",
    "maintainer",
    "metadata.version",
    "metadata.author",
    "metadata.creator",
    "metadata.created-by",
    "metadata.maintainer",
  ]);
  const extraMetadata = Object.entries(metadata)
    .filter(([key, value]) => value.trim() && !hiddenMetadata.has(normalizedMetadataKey(key)))
    .sort(([left], [right]) => left.localeCompare(right));
  const instructionText = skill.instructions || "";
  const words = instructionText.trim() ? instructionText.trim().split(/\s+/).length : 0;
  const enabledAgentCount = agents.filter(
    (agent) => agent.id === MEGATHREAD_AGENT_ID && MEGATHREAD_REQUIRED_SKILLS.has(skill.id)
      || (skill.id === "local-access"
        ? agent.local_access_enabled === true
        : !(agent.disabled_skill_ids || []).includes(skill.id)),
  ).length;

  return (
    <>
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Badge variant={skill.built_in ? "secondary" : "outline"}>
            {skill.built_in ? "Built in" : "Installed"}
          </Badge>
          <span className="text-sm text-muted-foreground">{skill.source}</span>
        </div>
        <div className="flex items-start gap-4">
          <SkillArtwork skill={skill} />
          <div>
            <h2 className="text-2xl font-semibold">{skill.name}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{skill.description}</p>
          </div>
        </div>
      </div>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Availability</CardTitle>
          <CardDescription>
            Choose which Agents can use this {skill.built_in ? "built-in" : "installed"} skill. Changes apply to the next reply.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {skill.id === "internet-access" && (
            <p className="mb-4 rounded-lg border border-border/70 bg-muted/35 px-3 py-2.5 text-sm text-muted-foreground">
              Enabled Agents can search the public web and read public webpages. Search queries go to DuckDuckGo, and page requests contact the destination site. In Balanced and Manual modes, the approval card can grant Internet access for the current Agent reply only.
            </p>
          )}
          {skill.id === "local-access" && (
            <p className="mb-4 rounded-lg border border-border/70 bg-muted/35 px-3 py-2.5 text-sm text-muted-foreground">
              Enable this host capability per Agent. It allows file and command access with your desktop account’s permissions, starting from the conversation’s project folder. Loom Assistant enables it by default during setup and runs ordinary local work without per-call prompts in every approval mode; you can switch it off in Loom Assistant’s details. Other Agents follow their approval mode. Destructive, sensitive, and external side effects still require approval. Loom exposes only basic OS details, not desktop control. Headless mode does not offer local access.
            </p>
          )}
          {agentsLoading ? (
            <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading Agents…
            </div>
          ) : (
            <div className="space-y-3">
              {agentsError && (
                <Alert variant="destructive">
                  <AlertDescription>{agentsError}</AlertDescription>
                </Alert>
              )}
              {!agents.length ? (
                <p className="text-sm text-muted-foreground">
                  No Agents yet. Create one in Providers &amp; Agents to control skill availability.
                </p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    {enabledAgentCount} of {agents.length} {agents.length === 1 ? "Agent" : "Agents"} can use this skill.
                  </p>
                  <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                    {agents.map((agent) => {
                      const required = agent.id === MEGATHREAD_AGENT_ID && MEGATHREAD_REQUIRED_SKILLS.has(skill.id);
                      const enabled = required || (skill.id === "local-access"
                        ? agent.local_access_enabled === true
                        : !(agent.disabled_skill_ids || []).includes(skill.id));
                      const saving = Boolean(savingAgentIds[agent.id]);
                      return (
                        <div key={agent.id} className="flex items-center gap-3 px-3 py-2.5">
                          <AgentAvatar
                            name={agent.name}
                            color={agent.color}
                            avatarStyle={agent.avatar_style}
                            size={32}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{agent.name}</div>
                            {required && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Required for Loom Assistant’s safe tool use, so it cannot be turned off.
                              </p>
                            )}
                          </div>
                          {saving && (
                            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
                          )}
                          <Switch
                            size="sm"
                            checked={enabled}
                            disabled={saving || required}
                            onCheckedChange={(checked) => void onToggleAvailability(agent, checked)}
                            aria-label={`Use ${skill.name} for ${agent.name}`}
                            title={required ? "Required for Loom Assistant’s safe tool use" : undefined}
                          />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle>{editing ? "Edit Markdown file" : "Markdown preview"}</CardTitle>
              <CardDescription>
                {editing
                  ? "Changes are saved as a local override and included in the guidance of Agents that have this skill enabled."
                  : `Full skill instructions from ${skill.source}.`}
              </CardDescription>
            </div>
            {skill.built_in && !editing && (
              <div className="flex shrink-0 gap-2">
                {skill.customized && (
                  <Button variant="outline" size="sm" onClick={() => void resetBuiltinSkill()} disabled={saving}>
                    <RotateCcw /> Reset
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil /> Edit
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {editing ? (
            <div className="space-y-3">
              <Textarea
                aria-label="Built-in skill Markdown"
                className="min-h-[28rem] resize-y font-mono text-xs leading-5"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                disabled={saving}
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">Up to 24 KB per skill file. The repository version stays available through Reset.</p>
              {editError && <Alert variant="destructive"><AlertDescription>{editError}</AlertDescription></Alert>}
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => { setDraft(skill.markdown || skill.instructions); setEditing(false); }} disabled={saving}>
                  Cancel
                </Button>
                <Button onClick={() => void saveBuiltinSkill()} disabled={saving || !draft.trim()}>
                  {saving ? <Loader2 className="animate-spin" /> : <Check />}
                  Save changes
                </Button>
              </div>
            </div>
          ) : instructionText ? (
            <Markdown text={instructionText} />
          ) : (
            <Empty className="border border-border py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Sparkles /></EmptyMedia>
                <EmptyTitle>No Markdown file</EmptyTitle>
                <EmptyDescription>
                  This skill file has no instruction text.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>File details</CardTitle>
          <CardDescription>Information saved with this skill and its Markdown frontmatter.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border px-3 py-2">
              <dt className="text-xs text-muted-foreground">Version</dt>
              <dd className="mt-1 break-words text-sm">{version || "Not specified"}</dd>
            </div>
            <div className="rounded-lg border border-border px-3 py-2">
              <dt className="text-xs text-muted-foreground">Author / creator</dt>
              <dd className="mt-1 break-words text-sm">{author || "Not specified"}</dd>
            </div>
            <div className="rounded-lg border border-border px-3 py-2">
              <dt className="text-xs text-muted-foreground">Source file</dt>
              <dd className="mt-1 break-words text-sm">{skill.source}</dd>
            </div>
            <div className="rounded-lg border border-border px-3 py-2">
              <dt className="text-xs text-muted-foreground">Installed</dt>
              <dd className="mt-1 break-words text-sm">
              {skill.built_in ? skill.customized ? "Local override saved" : "Included with Loom" : formatInstalledDate(skill.installed_at)}
              </dd>
            </div>
            <div className="rounded-lg border border-border px-3 py-2 sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Content size</dt>
              <dd className="mt-1 break-words text-sm">
                {instructionText ? `${words.toLocaleString()} words · ${instructionText.length.toLocaleString()} characters` : "No separate Markdown content"}
              </dd>
            </div>
          </dl>

          {extraMetadata.length ? (
            <div className="space-y-2">
              <h3 className="text-sm font-medium">Additional frontmatter</h3>
              <dl className="grid gap-3 sm:grid-cols-2">
                {extraMetadata.map(([key, value]) => (
                  <div key={key} className="rounded-lg border border-border px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{metadataLabel(key)}</dt>
                    <dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No additional frontmatter fields were provided.</p>
          )}
        </CardContent>
      </Card>

    </>
  );
}

export default function IntegrationsPage({
  routeHash,
  onNavigate,
  onPageTitleChange,
  desktop,
  megathreadPetOpen,
  onToggleMegathreadPet,
}: {
  routeHash: string;
  onNavigate: (path: string) => void;
  onPageTitleChange: (title: string) => void;
  desktop: boolean;
  megathreadPetOpen: boolean;
  onToggleMegathreadPet: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"integrations" | "skills" | "agents">(() =>
    routeHash === "#/integrations/agents" || routeHash.startsWith("#/integrations/agents/") ? "agents" : routeHash === "#/integrations/skills" || routeHash.startsWith("#/integrations/skills/") ? "skills" : "integrations",
  );
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [externalStatuses, setExternalStatuses] = useState<Record<ExternalIntegrationName, ExternalIntegrationStatus>>({
    notion: { connected: false, account: null },
    linear: { connected: false, account: null },
    slack: { connected: false, account: null },
    gitlab: { connected: false, account: null },
    jira: { connected: false, account: null },
  });
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [error, setError] = useState("");
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(true);
  const [skillsBusy, setSkillsBusy] = useState(false);
  const [skillsError, setSkillsError] = useState("");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [agentsError, setAgentsError] = useState("");
  const [savingAgentIds, setSavingAgentIds] = useState<Record<string, boolean>>({});
  const [specialSetupBusy, setSpecialSetupBusy] = useState(false);
  const [specialSetupError, setSpecialSetupError] = useState("");
  const [appearanceDraft, setAppearanceDraft] = useState<{ agentId: string; color: string; avatarStyle: string } | null>(null);
  const [appearanceBusy, setAppearanceBusy] = useState(false);
  const [imageSupportBusy, setImageSupportBusy] = useState(false);
  const [localAccessBusy, setLocalAccessBusy] = useState(false);
  const [appearanceError, setAppearanceError] = useState("");
  const [appearanceSaved, setAppearanceSaved] = useState(false);
  const [pendingSkill, setPendingSkill] = useState<SkillDraft | null>(null);
  const skillFileInput = useRef<HTMLInputElement>(null);
  const skillDetailMatch = routeHash.match(/^#\/integrations\/skills\/(.+)$/);
  const skillDetailId = skillDetailMatch ? decodeURIComponent(skillDetailMatch[1]) : null;
  const skillDetail = skills.find((skill) => skill.id === skillDetailId) || null;
  const specialAgentDetailMatch = routeHash.match(/^#\/integrations\/agents\/(.+)$/);
  const specialAgentDetailId = specialAgentDetailMatch ? decodeURIComponent(specialAgentDetailMatch[1]) : null;
  const configuredSpecialAgents = agents.filter((agent) => agent.is_special);
  const specialAgents = configuredSpecialAgents.some((agent) => agent.id === MEGATHREAD_AGENT_ID)
    ? configuredSpecialAgents
    : [...configuredSpecialAgents, MEGATHREAD_FALLBACK];
  const specialAgentDetail = specialAgents.find((agent) => agent.id === specialAgentDetailId) || null;
  const specialAgentConfigured = agents.some((agent) => agent.id === specialAgentDetailId && agent.is_special);
  const githubDetailOpen = routeHash === "#/integrations/github";
  const externalDetailMatch = routeHash.match(/^#\/integrations\/(notion|linear|slack|gitlab|jira)$/);
  const externalDetailService = externalDetailMatch?.[1] as ExternalIntegrationName | undefined;
  const detailOpen = githubDetailOpen || !!externalDetailService || !!skillDetailMatch || !!specialAgentDetailMatch;
  const detailBack = githubDetailOpen
    ? { label: "Integrations", href: "#/integrations" }
    : externalDetailService
      ? { label: "Integrations", href: "#/integrations" }
      : skillDetailMatch
      ? { label: "Skills", href: "#/integrations/skills" }
      : { label: "Special Agents", href: "#/integrations/agents" };

  useEffect(() => {
    if (/^#\/integrations\/(notion|linear|slack|gitlab|jira)$/.test(routeHash) || routeHash === "#/integrations/github") setActiveTab("integrations");
    else if (routeHash === "#/integrations/agents" || routeHash.startsWith("#/integrations/agents/")) setActiveTab("agents");
    else if (routeHash === "#/integrations/skills" || routeHash.startsWith("#/integrations/skills/")) setActiveTab("skills");
    else if (routeHash === "#/integrations") setActiveTab("integrations");
  }, [routeHash]);

  useEffect(() => {
    if (!specialAgentDetailId) {
      setAppearanceDraft(null);
      return;
    }
    const agent = agents.find((candidate) => candidate.id === specialAgentDetailId);
    setAppearanceDraft(agent
      ? { agentId: agent.id, color: agent.color, avatarStyle: agent.avatar_style }
      : null);
    setAppearanceError("");
    setSpecialSetupError("");
  }, [specialAgentDetailId, agents]);

  useEffect(() => setAppearanceSaved(false), [specialAgentDetailId]);

  useEffect(() => {
    const title = githubDetailOpen
      ? "GitHub"
      : externalDetailService
        ? EXTERNAL_INTEGRATIONS[externalDetailService].name
      : skillDetailMatch
        ? skillDetail?.name || "Skill details"
        : specialAgentDetailMatch
          ? specialAgentDetail ? `${specialAgentDetail.name} settings` : "Loom Assistant settings"
        : activeTab === "skills" ? "Skills" : activeTab === "agents" ? "Agents" : "Integrations";
    onPageTitleChange(title);
  }, [activeTab, externalDetailService, githubDetailOpen, routeHash, skillDetail?.name, specialAgentDetail?.name, onPageTitleChange]);

  const load = async () => {
    try {
      const [next, notionStatus, linearStatus, slackStatus, gitlabStatus, jiraStatus] = await Promise.all([
        api.githubStatus(),
        api.externalIntegrationStatus("notion"),
        api.externalIntegrationStatus("linear"),
        api.externalIntegrationStatus("slack"),
        api.externalIntegrationStatus("gitlab"),
        api.externalIntegrationStatus("jira"),
      ]);
      setStatus(next);
      setExternalStatuses({ notion: notionStatus, linear: linearStatus, slack: slackStatus, gitlab: gitlabStatus, jira: jiraStatus });
      if (next.connected) {
        const result = await api.githubRepositories();
        setRepos(result.repositories);
      } else {
        setRepos([]);
      }
    } catch (e: any) {
      setError(e.message || "Could not load integrations.");
    }
  };

  const loadSkills = async () => {
    setSkillsLoading(true);
    setSkillsError("");
    try {
      const result = await api.skills();
      setSkills(result.skills);
    } catch (e: any) {
      setSkillsError(e.message || "Could not load skills.");
    } finally {
      setSkillsLoading(false);
    }
  };

  const loadAgents = async () => {
    setAgentsLoading(true);
    setAgentsError("");
    try {
      const result = await api.agents();
      setAgents(result.agents);
    } catch (e: any) {
      setAgentsError(e.message || "Could not load Agents.");
    } finally {
      setAgentsLoading(false);
    }
  };

  const setupSpecialAgent = async () => {
    if (specialAgentDetailId !== MEGATHREAD_AGENT_ID || specialSetupBusy) return;
    setSpecialSetupBusy(true);
    setSpecialSetupError("");
    try {
      const result = await api.ensureMegathreadAgent();
      const agent = { ...result.agent, provider_name: result.provider_name, is_special: true };
      setAgents((current) => [
        ...current.filter((candidate) => candidate.id !== agent.id),
        agent,
      ]);
    } catch (e: any) {
      setSpecialSetupError(e.message || "Could not set up Loom Assistant.");
    } finally {
      setSpecialSetupBusy(false);
    }
  };

  const saveSpecialAgentAppearance = async (agent: Agent) => {
    if (!appearanceDraft || appearanceDraft.agentId !== agent.id || appearanceBusy) return;
    setAppearanceBusy(true);
    setAppearanceError("");
    setAppearanceSaved(false);
    try {
      await api.updateAgent(agent.id, {
        color: appearanceDraft.color,
        avatar_style: appearanceDraft.avatarStyle,
      });
      if (agent.id === MEGATHREAD_AGENT_ID) {
        await emit("loom-megathread-appearance", {
          color: appearanceDraft.color,
          avatar_style: appearanceDraft.avatarStyle,
        }).catch(() => {});
      }
      setAgents((current) => current.map((candidate) => candidate.id === agent.id
        ? { ...candidate, color: appearanceDraft.color, avatar_style: appearanceDraft.avatarStyle }
        : candidate));
      setAppearanceSaved(true);
    } catch (e: any) {
      setAppearanceError(e.message || `Could not save ${agent.name}'s appearance.`);
    } finally {
      setAppearanceBusy(false);
    }
  };

  const updateMegathreadImageSupport = async (agent: Agent, enabled: boolean) => {
    if (agent.id !== MEGATHREAD_AGENT_ID || imageSupportBusy) return;
    setImageSupportBusy(true);
    try {
      await api.updateAgent(agent.id, { supports_images: enabled });
      setAgents((current) => current.map((candidate) => candidate.id === agent.id
        ? { ...candidate, supports_images: enabled }
        : candidate));
    } catch (reason: any) {
      setSpecialSetupError(reason?.message || "Could not update Loom Assistant's image input setting.");
    } finally {
      setImageSupportBusy(false);
    }
  };

  const updateMegathreadLocalAccess = async (agent: Agent, enabled: boolean) => {
    if (agent.id !== MEGATHREAD_AGENT_ID || localAccessBusy) return;
    setLocalAccessBusy(true);
    try {
      await api.updateAgent(agent.id, { local_access_enabled: enabled });
      setAgents((current) => current.map((candidate) => candidate.id === agent.id
        ? { ...candidate, local_access_enabled: enabled }
        : candidate));
    } catch (reason: any) {
      setSpecialSetupError(reason?.message || "Could not update Loom Assistant's Local Access setting.");
    } finally {
      setLocalAccessBusy(false);
    }
  };

  const toggleSkillAvailability = async (skill: SkillSummary, agent: Agent, enabled: boolean) => {
    if (agent.id === MEGATHREAD_AGENT_ID && MEGATHREAD_REQUIRED_SKILLS.has(skill.id)) return;
    if (skill.id === "local-access") {
      const previousEnabled = agent.local_access_enabled === true;
      setAgentsError("");
      setSavingAgentIds((current) => ({ ...current, [agent.id]: true }));
      setAgents((current) => current.map((candidate) =>
        candidate.id === agent.id ? { ...candidate, local_access_enabled: enabled } : candidate,
      ));
      try {
        await api.updateAgent(agent.id, { local_access_enabled: enabled });
      } catch (e: any) {
        setAgents((current) => current.map((candidate) =>
          candidate.id === agent.id ? { ...candidate, local_access_enabled: previousEnabled } : candidate,
        ));
        setAgentsError(e.message || `Could not update skill availability for ${agent.name}.`);
      } finally {
        setSavingAgentIds((current) => {
          const rest = { ...current };
          delete rest[agent.id];
          return rest;
        });
      }
      return;
    }
    const previous = (agent.disabled_skill_ids || []).filter((id) =>
      !(agent.id === MEGATHREAD_AGENT_ID && MEGATHREAD_REQUIRED_SKILLS.has(id)),
    );
    const next = enabled
      ? previous.filter((id) => id !== skill.id)
      : Array.from(new Set([...previous, skill.id]));
    setAgentsError("");
    setSavingAgentIds((current) => ({ ...current, [agent.id]: true }));
    setAgents((current) =>
      current.map((candidate) =>
        candidate.id === agent.id ? { ...candidate, disabled_skill_ids: next } : candidate,
      ),
    );
    try {
      await api.updateAgent(agent.id, { disabled_skill_ids: next });
    } catch (e: any) {
      setAgents((current) =>
        current.map((candidate) =>
          candidate.id === agent.id ? { ...candidate, disabled_skill_ids: previous } : candidate,
        ),
      );
      setAgentsError(e.message || `Could not update skill availability for ${agent.name}.`);
    } finally {
      setSavingAgentIds((current) => {
        const rest = { ...current };
        delete rest[agent.id];
        return rest;
      });
    }
  };

  useEffect(() => {
    void load();
    void loadSkills();
    void loadAgents();
  }, []);

  const selectSkillFile = async (file: File) => {
    setSkillsError("");
    if (!/\.(md|markdown)$/i.test(file.name)) {
      setSkillsError("Choose a Markdown skill file, such as SKILL.md.");
      return;
    }
    if (file.size > 16 * 1024) {
      setSkillsError("Skill instructions must be 16 KB or smaller.");
      return;
    }
    const draft = parseSkillFile(await file.text(), file.name);
    if (!draft) {
      setSkillsError("This file has no skill instructions to install.");
      return;
    }
    setPendingSkill(draft);
  };

  const installPendingSkill = async () => {
    if (!pendingSkill) return;
    setSkillsBusy(true);
    setSkillsError("");
    try {
      await api.installSkill(pendingSkill);
      setPendingSkill(null);
      await loadSkills();
    } catch (e: any) {
      setSkillsError(e.message || "Could not install this skill.");
    } finally {
      setSkillsBusy(false);
    }
  };

  const removeSkill = async (skill: SkillSummary) => {
    setSkillsBusy(true);
    setSkillsError("");
    try {
      await api.removeSkill(skill.id);
      await loadSkills();
    } catch (e: any) {
      setSkillsError(e.message || "Could not remove this skill.");
    } finally {
      setSkillsBusy(false);
    }
  };

  const resetBuiltinSkill = async (id: string) => {
    await api.removeSkill(id);
    await loadSkills();
  };

  const visibleRepos = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return repos;
    return repos.filter((repo) =>
      `${repo.full_name} ${repo.description || ""}`.toLowerCase().includes(query),
    );
  }, [repos, filter]);
  const integrationQuery = filter.trim().toLowerCase();
  const connectedIntegrationsCount =
    Number(Boolean(status?.connected)) +
    Object.values(externalStatuses).filter((integration) => integration.connected).length;
  const githubIntegrationMatches =
    !integrationQuery ||
    "github development browse and search repositories available to your github account".includes(integrationQuery) ||
    (Boolean(status?.connected) && visibleRepos.length > 0);
  const notionIntegrationMatches = !integrationQuery || "notion knowledge pages search workspace".includes(integrationQuery);
  const linearIntegrationMatches = !integrationQuery || "linear development issue tracker search issues".includes(integrationQuery);
  const slackIntegrationMatches = !integrationQuery || "slack communication messages search workspace".includes(integrationQuery);
  const gitlabIntegrationMatches = !integrationQuery || "gitlab development issue tracker search projects".includes(integrationQuery);
  const jiraIntegrationMatches = !integrationQuery || "jira atlassian development issue tracker project search".includes(integrationQuery);
  const anyIntegrationMatches = githubIntegrationMatches || notionIntegrationMatches || linearIntegrationMatches || slackIntegrationMatches || gitlabIntegrationMatches || jiraIntegrationMatches;
  const connectWithToken = async () => {
    const token = accessToken.trim();
    if (!token || busy) return;
    setBusy(true);
    setError("");
    try {
      const connected = await api.connectGitHub(token);
      setStatus(connected);
      setAccessToken("");
      await load();
    } catch (e: any) {
      setError(e.message || "Could not connect GitHub with this token.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await api.disconnectGitHub();
      setStatus({ connected: false, login: null });
      setRepos([]);
    } catch (e: any) {
      setError(e.message || "Could not disconnect GitHub.");
    } finally {
      setBusy(false);
    }
  };

  const openSkillDetail = (skill: SkillSummary) => {
    onNavigate(`#/integrations/skills/${encodeURIComponent(skill.id)}`);
  };

  const renderSkillSection = (
    title: string,
    sectionSkills: SkillSummary[],
    emptyTitle: string,
    emptyDescription: string,
    emptyIcon: "built-in" | "installed",
  ) => (
    <section className="space-y-3" aria-label={`${title} skills`}>
      <h2 className="text-lg font-medium">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {sectionSkills.map((skill) => (
          <DirectoryItemCard
            key={skill.id}
            title={skill.name}
            description={skill.description}
            icon={<SkillArtwork skill={skill} />}
            variant="ghost"
            onOpen={() => openSkillDetail(skill)}
            ariaLabel={`Open ${skill.name} skill details`}
            actions={!skill.built_in && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void removeSkill(skill)}
                disabled={skillsBusy}
                title={`Remove ${skill.name}`}
                aria-label={`Remove ${skill.name}`}
              >
                <Trash2 />
              </Button>
            )}
          />
        ))}
        {!sectionSkills.length && (
          <Empty className="border border-border sm:col-span-2">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                {emptyIcon === "built-in" ? <Sparkles /> : <Upload />}
              </EmptyMedia>
              <EmptyTitle>{emptyTitle}</EmptyTitle>
              <EmptyDescription>{emptyDescription}</EmptyDescription>
            </EmptyHeader>
            {emptyIcon === "installed" && (
              <EmptyContent>
                <Button onClick={() => skillFileInput.current?.click()} disabled={skillsBusy}>
                  <Upload /> Add skill
                </Button>
              </EmptyContent>
            )}
          </Empty>
        )}
      </div>
    </section>
  );

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {activeTab !== "agents" && (
        <ToolbarActions>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void (activeTab === "skills" ? Promise.all([loadSkills(), loadAgents()]) : load())}
            disabled={activeTab === "skills" ? skillsBusy || skillsLoading || agentsLoading : busy}
            title={`Refresh ${activeTab}`}
            aria-label={`Refresh ${activeTab}`}
          >
            <RefreshCw />
          </Button>
        </ToolbarActions>
      )}

      <div className="loom-workspace-tabs" role="tablist" aria-label="Integrations">
        <button
          type="button"
          role="tab"
          id="integrations-tab"
          aria-selected={activeTab === "integrations"}
          aria-controls="integrations-panel"
          onClick={() => {
            setActiveTab("integrations");
            onNavigate("#/integrations");
          }}
          className={`loom-workspace-tab ${activeTab === "integrations" ? "is-selected" : ""}`}
        >
          Integrations
        </button>
        <button
          type="button"
          role="tab"
          id="skills-tab"
          aria-selected={activeTab === "skills"}
          aria-controls="skills-panel"
          onClick={() => {
            setActiveTab("skills");
            onNavigate("#/integrations/skills");
          }}
          className={`loom-workspace-tab ${activeTab === "skills" ? "is-selected" : ""}`}
        >
          Skills
        </button>
        <button
          type="button"
          role="tab"
          id="special-agents-tab"
          aria-selected={activeTab === "agents"}
          aria-controls="special-agents-panel"
          onClick={() => {
            setActiveTab("agents");
            onNavigate("#/integrations/agents");
          }}
          className={`loom-workspace-tab ${activeTab === "agents" ? "is-selected" : ""}`}
        >
          Agents
        </button>
      </div>

      <div
        id="integrations-panel"
        role="tabpanel"
        aria-labelledby="integrations-tab"
        hidden={activeTab !== "integrations"}
        className="min-h-0 flex-1 overflow-y-auto"
      >
          <div className="mx-auto w-full max-w-[1040px] space-y-6 px-6 py-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Integrations</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {connectedIntegrationsCount} {connectedIntegrationsCount === 1 ? "integration" : "integrations"} connected
              </p>
            </div>
          </div>

          <InputGroup className="h-[60px] max-w-[560px] rounded-full">
            <InputGroupAddon className="h-[60px] w-[52px] shrink-0 !ml-0 !mr-0 !p-0 justify-center">
              <Search className="size-4" />
            </InputGroupAddon>
            <InputGroupInput
              className="h-[60px] min-w-0 !pl-1 pr-4 text-sm"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Search integrations and repositories"
            />
          </InputGroup>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <section className="space-y-3" aria-label="Development integrations">
            <h2 className="text-lg font-medium">Development</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {githubIntegrationMatches && (
                <DirectoryItemCard
                  title="GitHub"
                  description="Inspect repositories and pull requests, then make approved changes."
                  icon={<GitHubLogo className="size-5 text-white dark:text-neutral-900" />}
                  iconClassName="bg-neutral-900 dark:bg-neutral-100"
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/github")}
                  ariaLabel="Open GitHub integration details"
                  actions={status?.connected && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void disconnect()}
                      disabled={busy}
                      title="Disconnect GitHub"
                      aria-label="Disconnect GitHub"
                    >
                      <Unplug />
                    </Button>
                  )}
                />
              )}
              {linearIntegrationMatches && (
                <DirectoryItemCard
                  title="Linear"
                  description={EXTERNAL_INTEGRATIONS.linear.summary}
                  icon={<ExternalIntegrationIcon service="linear" className="size-10" />}
                  iconClassName="bg-transparent"
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/linear")}
                  ariaLabel="Open Linear integration details"
                />
              )}
              {gitlabIntegrationMatches && (
                <DirectoryItemCard
                  title="GitLab"
                  description={EXTERNAL_INTEGRATIONS.gitlab.summary}
                  icon={<ExternalIntegrationIcon service="gitlab" className="size-10" />}
                  iconClassName="bg-transparent"
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/gitlab")}
                  ariaLabel="Open GitLab integration details"
                />
              )}
              {jiraIntegrationMatches && (
                <DirectoryItemCard
                  title="Jira"
                  description={EXTERNAL_INTEGRATIONS.jira.summary}
                  icon={<ExternalIntegrationIcon service="jira" className="size-10" />}
                  iconClassName="bg-transparent"
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/jira")}
                  ariaLabel="Open Jira integration details"
                />
              )}
            </div>
          </section>

          <section className="space-y-3" aria-label="Knowledge and communication integrations">
            <h2 className="text-lg font-medium">Knowledge & communication</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {notionIntegrationMatches && (
                <DirectoryItemCard
                  title="Notion"
                  description={EXTERNAL_INTEGRATIONS.notion.summary}
                  icon={<ExternalIntegrationIcon service="notion" className="size-10" />}
                  iconClassName="bg-transparent"
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/notion")}
                  ariaLabel="Open Notion integration details"
                />
              )}
              {slackIntegrationMatches && (
                <DirectoryItemCard
                  title="Slack"
                  description={EXTERNAL_INTEGRATIONS.slack.summary}
                  icon={<ExternalIntegrationIcon service="slack" className="size-10" />}
                  iconClassName="bg-transparent"
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/slack")}
                  ariaLabel="Open Slack integration details"
                />
              )}
            </div>
          </section>

          {!anyIntegrationMatches && (
            <Empty className="border border-border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Search /></EmptyMedia>
                <EmptyTitle>No integrations match that search</EmptyTitle>
                <EmptyDescription>Try GitHub, GitLab, Jira, Notion, Linear, Slack, or a repository name.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          </div>
      </div>

      <div
        id="skills-panel"
        role="tabpanel"
        aria-labelledby="skills-tab"
        hidden={activeTab !== "skills"}
        className="min-h-0 flex-1 overflow-y-auto"
      >
          <div className="mx-auto w-full max-w-[1040px] space-y-6 px-6 py-7">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Skills</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Install Markdown guidance and choose which Agents can use each skill.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">
                  {skills.filter((skill) => skill.built_in).length} built in · {skills.filter((skill) => !skill.built_in).length} installed
                </span>
                <Button onClick={() => skillFileInput.current?.click()} disabled={skillsBusy}>
                  <Upload /> Add skill
                </Button>
                <input
                  ref={skillFileInput}
                  type="file"
                  accept=".md,.markdown,text/markdown"
                  className="sr-only"
                  aria-label="Choose a Markdown skill file"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void selectSkillFile(file);
                  }}
                />
              </div>
            </div>

            {skillsError && (
              <Alert variant="destructive">
                <AlertDescription>{skillsError}</AlertDescription>
              </Alert>
            )}

            {pendingSkill && (
              <Card>
                <CardHeader>
                  <Button variant="ghost" size="sm" onClick={() => setPendingSkill(null)} disabled={skillsBusy}>
                    <ArrowLeft /> Skills
                  </Button>
                  <CardTitle>Review skill before installing</CardTitle>
                  <CardDescription>
                    {pendingSkill.source} will be saved on this computer and start enabled for every Agent.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <div className="text-sm font-medium">{pendingSkill.name}</div>
                    <p className="mt-1 text-sm text-muted-foreground">{pendingSkill.description}</p>
                  </div>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
                    {pendingSkill.instructions}
                  </pre>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setPendingSkill(null)} disabled={skillsBusy}>
                      Cancel
                    </Button>
                    <Button onClick={() => void installPendingSkill()} disabled={skillsBusy}>
                      {skillsBusy && <Loader2 className="animate-spin" />}
                      Install skill
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {skillsLoading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Loading skills…
              </div>
            ) : (
              <div className="space-y-6">
                {renderSkillSection(
                  "Built-in",
                  skills.filter((skill) => skill.built_in),
                  "No built-in skills",
                  "Skills included with the app will appear here.",
                  "built-in",
                )}
                {renderSkillSection(
                  "Installed",
                  skills.filter((skill) => !skill.built_in),
                  "No installed skills yet",
                  "Add a Markdown skill file to give your Agents shared guidance.",
                  "installed",
                )}
              </div>
            )}

            <p className="text-sm text-muted-foreground">
              Built-in skill edits and imported Markdown instructions are saved on this computer. Open a skill and use its Availability list to choose which Agents can use it. Files do not run scripts or install executable tools.
            </p>
          </div>
      </div>

      <div
        id="special-agents-panel"
        role="tabpanel"
        aria-labelledby="special-agents-tab"
        hidden={activeTab !== "agents"}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-[1040px] space-y-6 px-6 py-7">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Agents</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Browse Agents prepared for Loom features and integrations. Your personal Agents stay under Providers &amp; Agents.
              </p>
            </div>
          </header>
          <section className="space-y-3" aria-labelledby="custom-agents-heading">
            <div>
              <h2 id="custom-agents-heading" className="text-lg font-medium">Custom Agents</h2>
              <p className="mt-1 text-sm text-muted-foreground">Preconfigured Agents from Loom and integrations will appear here.</p>
            </div>
            <Empty className="border border-border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Store /></EmptyMedia>
                <EmptyTitle>No custom Agents yet</EmptyTitle>
                <EmptyDescription>There are no custom preconfigured Agents available yet.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </section>

          <section className="space-y-3" aria-labelledby="special-agents-heading">
            <div>
              <h2 id="special-agents-heading" className="text-lg font-medium">Special Agents</h2>
              <p className="mt-1 text-sm text-muted-foreground">Focused Agents included with Loom features.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {specialAgents.map((agent) => {
                const configured = agents.some((candidate) => candidate.id === agent.id && candidate.is_special);
                return (
                  <DirectoryItemCard
                    key={agent.id}
                    title={agent.name}
                    description={specialAgentSummary(agent)}
                    icon={<AgentAvatar name={agent.name} color={agent.color} avatarStyle={agent.avatar_style} size={38} />}
                    badges={<Badge variant={configured ? "secondary" : "outline"}>{configured ? "Configured" : "Set up"}</Badge>}
                    variant="ghost"
                    onOpen={() => onNavigate(`#/integrations/agents/${encodeURIComponent(agent.id)}`)}
                    ariaLabel={`${configured ? "Manage" : "Set up"} ${agent.name}`}
                  />
                );
              })}
            </div>
          </section>
        </div>
      </div>
      {detailOpen && (
        <div className="absolute inset-0 z-20 overflow-y-auto bg-background">
          <section className="min-h-full w-full">
            <div className="mx-auto max-w-[1040px] space-y-5 p-6 md:p-10">
              <Button variant="ghost" size="sm" onClick={() => onNavigate(detailBack.href)}>
                <ArrowLeft /> {detailBack.label}
              </Button>
              {githubDetailOpen ? (
                <>
                  <div>
                    <h2 className="text-2xl font-semibold">GitHub integration</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Connect an account so Loom Agents can inspect repositories, branches, files, and pull requests, create branches, commit file changes, open pull requests, and merge them after you approve each remote change.
                    </p>
                  </div>
                  <Card size="sm">
                    <CardHeader>
                      <CardTitle>Permissions</CardTitle>
                      <CardDescription>
                        For a fine-grained token, select only the repositories Loom should reach. Metadata: read allows repository discovery; Contents: read and write and Pull requests: read and write allow the corresponding provider MCP tools. Your token remains the upper limit. Loom asks you to approve every remote change before it runs.
                      </CardDescription>
                    </CardHeader>
                  </Card>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>Agents can read</CardTitle>
                        <CardDescription>Repositories, branches, UTF-8 text files, and pull requests allowed by the token.</CardDescription>
                      </CardHeader>
                    </Card>
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>Changes require approval</CardTitle>
                        <CardDescription>Loom can create branches, commit file changes, open pull requests, and merge. You approve each remote change before it runs.</CardDescription>
                      </CardHeader>
                    </Card>
                  </div>
                  {!status?.connected && (
                    <div className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground">
                      Not connected. Use a personal access token to connect.
                    </div>
                  )}
                  {status?.connected && (
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>Repositories</CardTitle>
                        <CardDescription>Up to 50 recently updated repositories</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <div className="mb-3 text-sm text-muted-foreground">{visibleRepos.length} repositories</div>
                        {visibleRepos.length ? (
                          <div className="space-y-2">
                            {visibleRepos.map((repo) => (
                              <a
                                key={repo.id}
                                href={repo.url || undefined}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 hover:bg-muted"
                              >
                                <GitHubLogo className="size-4 shrink-0 text-muted-foreground" />
                                <span className="min-w-0 flex-1 truncate text-sm">{repo.full_name}</span>
                                {repo.private && <Badge variant="outline">Private</Badge>}
                                {repo.default_branch && (
                                  <Badge variant="outline" className="hidden sm:inline-flex">{repo.default_branch}</Badge>
                                )}
                                <ExternalLink className="size-4 shrink-0 text-muted-foreground" />
                              </a>
                            ))}
                          </div>
                        ) : (
                          <Empty className="border border-border py-6">
                            <EmptyHeader>
                              <EmptyMedia variant="icon"><GitHubLogo /></EmptyMedia>
                              <EmptyTitle>{filter ? "No repositories match that search" : "No repositories available"}</EmptyTitle>
                              <EmptyDescription>
                                {filter ? "Try another search term." : "Repositories for this account will appear here."}
                              </EmptyDescription>
                            </EmptyHeader>
                          </Empty>
                        )}
                      </CardContent>
                    </Card>
                  )}
                  {status?.connected && (
                    <Button variant="outline" onClick={() => void disconnect()}>
                      Disconnect GitHub
                    </Button>
                  )}
                  {!status?.connected && (
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>Connect with a personal access token</CardTitle>
                        <CardDescription>
                          For fine-grained access, select the repositories Loom should reach and grant Metadata: read, Contents: read and write, and Pull requests: read and write. Loom only acts with the token's permissions and asks before each remote change.
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <form
                          className="space-y-3"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void connectWithToken();
                          }}
                        >
                          <label htmlFor="github-access-token" className="text-sm font-medium">Personal access token</label>
                          <Input
                            id="github-access-token"
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            value={accessToken}
                            onChange={(event) => setAccessToken(event.target.value)}
                            placeholder="github_pat_…"
                            aria-label="GitHub personal access token"
                            disabled={busy}
                          />
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <a
                              className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                              href="https://github.com/settings/personal-access-tokens/new"
                              target="_blank"
                              rel="noreferrer"
                            >
                              Create a fine-grained token on GitHub
                            </a>
                            <Button type="submit" disabled={!accessToken.trim() || busy}>
                              {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                              Connect token
                            </Button>
                          </div>
                        </form>
                      </CardContent>
                    </Card>
                  )}
                </>
              ) : externalDetailService ? (
                <ExternalIntegrationDetail service={externalDetailService} />
              ) : specialAgentDetailMatch ? (
                specialAgentDetail ? (
                  <div className="space-y-5">
                    <Card className="overflow-hidden border-primary/20 bg-gradient-to-br from-primary/10 via-background to-chart-5/10">
                      <CardContent className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-7">
                        <div className="grid size-28 shrink-0 place-items-center rounded-2xl border border-border/70 bg-background/55 shadow-inner backdrop-blur-xl">
                          <AgentAvatar
                            name={specialAgentDetail.name}
                            color={appearanceDraft?.color || specialAgentDetail.color}
                            avatarStyle={appearanceDraft?.avatarStyle || specialAgentDetail.avatar_style}
                            size={94}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="secondary">Desktop helper</Badge>
                            {specialAgentDetail.id === MEGATHREAD_AGENT_ID && <Badge variant="outline">Opt-in screen sessions</Badge>}
                            {specialAgentConfigured && <Badge variant="outline">Configured</Badge>}
                          </div>
                          <h2 className="mt-2 text-2xl font-semibold tracking-tight">{specialAgentDetail.name}</h2>
                          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                            {specialAgentSummary(specialAgentDetail)}
                          </p>
                        </div>
                        {specialAgentDetail.id === MEGATHREAD_AGENT_ID && specialAgentConfigured && (
                          <Button
                            className="shrink-0"
                            onClick={onToggleMegathreadPet}
                            disabled={!desktop}
                            title={!desktop ? "Loom Assistant is available in the Loom desktop app" : undefined}
                          >
                            <Monitor /> {megathreadPetOpen ? "Hide from screen" : "Show on screen"}
                          </Button>
                        )}
                      </CardContent>
                    </Card>

                    {specialSetupError && (
                      <Alert variant="destructive"><AlertDescription>{specialSetupError}</AlertDescription></Alert>
                    )}

                    {!specialAgentConfigured ? (
                      <Card>
                        <CardHeader>
                          <CardTitle>Set up {specialAgentDetail.name}</CardTitle>
                          <CardDescription>
                            Loom Assistant uses a configured provider and model for its replies. Set it up once, then adjust its appearance and review its details here.
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <Button onClick={() => void setupSpecialAgent()} disabled={specialSetupBusy}>
                            {specialSetupBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}
                            {specialSetupBusy ? "Setting up…" : "Set up Loom Assistant"}
                          </Button>
                        </CardContent>
                      </Card>
                    ) : (
                      <>
                        <div className="grid gap-3 md:grid-cols-2">
                          <Card size="sm">
                            <CardHeader>
                              <CardTitle className="flex items-center gap-2"><Monitor /> What it does</CardTitle>
                              <CardDescription>
                              Start a local screen session to share the latest changed frame. With desktop control enabled, Loom Assistant uses your normal cursor to click, double-click, drag, scroll, type, and press shortcuts in apps. Navigation and editing use the session grant; sensitive actions ask first. It does not read the OS accessibility tree or capture audio.
                              </CardDescription>
                            </CardHeader>
                          </Card>
                          <Card size="sm">
                            <CardHeader>
                              <CardTitle className="flex items-center gap-2"><Sparkles /> Reply style</CardTitle>
                              <CardDescription>
                                Successful routine actions can finish without a chat bubble. Questions, approvals, warnings, failures, and information requests still get a reply. The output cap is 1,536 tokens to avoid clipping tool calls.
                              </CardDescription>
                            </CardHeader>
                          </Card>
                          <Card size="sm">
                            <CardHeader>
                              <CardTitle className="flex items-center gap-2"><ShieldCheck /> Tools and safety</CardTitle>
                              <CardDescription>
                                Screen control requires an active session grant. Local Access is a separate host-shell grant, enabled by default for Loom Assistant and switchable in its details; commands run as your signed-in account. Loom still asks before destructive or sensitive operations.
                              </CardDescription>
                            </CardHeader>
                          </Card>
                          <Card size="sm">
                            <CardHeader>
                              <CardTitle className="flex items-center gap-2"><Palette /> Profile and history</CardTitle>
                              <CardDescription>
                                Loom Assistant keeps a separate profile and local conversation history. Its provider and model are shown above.
                              </CardDescription>
                            </CardHeader>
                          </Card>
                        </div>

                        {specialAgentDetail.id === MEGATHREAD_AGENT_ID && (
                          <Card size="sm">
                            <CardContent className="flex items-center justify-between gap-4 p-4">
                              <div className="min-w-0 space-y-1">
                                <h3 className="text-sm font-medium">Screen image input</h3>
                                <p className="text-xs leading-relaxed text-muted-foreground">
                                  Enable only if Loom Assistant’s configured model accepts images. Loom uses that provider and model; screen sessions do not use a separate vendor.
                                </p>
                              </div>
                              <Switch
                                aria-label="Allow Loom Assistant's configured model to receive screen images"
                                checked={specialAgentDetail.supports_images === true}
                                disabled={imageSupportBusy || !specialAgentConfigured}
                                onCheckedChange={(enabled) => void updateMegathreadImageSupport(specialAgentDetail, enabled)}
                              />
                            </CardContent>
                          </Card>
                        )}

                        {specialAgentDetail.id === MEGATHREAD_AGENT_ID && (
                          <Card size="sm">
                            <CardContent className="flex items-center justify-between gap-4 p-4">
                              <div className="min-w-0 space-y-1">
                                <h3 className="text-sm font-medium">Local Access (host shell)</h3>
                                <p className="text-xs leading-relaxed text-muted-foreground">
                                  Allows Loom Assistant to run commands and read or write files with your desktop account’s permissions. It is enabled by default and can be turned off here. Ordinary local work runs without per-call prompts; destructive, sensitive, and external side effects still ask. Managed processes stop when Loom closes.
                                </p>
                              </div>
                              <Switch
                                aria-label="Allow Loom Assistant Local Access to run commands and access files"
                                checked={specialAgentDetail.local_access_enabled === true}
                                disabled={localAccessBusy || !specialAgentConfigured || !desktop}
                                onCheckedChange={(enabled) => void updateMegathreadLocalAccess(specialAgentDetail, enabled)}
                              />
                            </CardContent>
                          </Card>
                        )}

                        <Card>
                          <CardHeader>
                            <CardTitle>Customize its appearance</CardTitle>
                            <CardDescription>Choose an avatar color and style. The preview updates immediately; save to use it throughout Loom, including Loom Assistant.</CardDescription>
                          </CardHeader>
                          <CardContent className="space-y-4">
                            {appearanceDraft && (
                              <AgentAvatarPicker
                                name={specialAgentDetail.name}
                                color={appearanceDraft.color}
                                avatarStyle={appearanceDraft.avatarStyle}
                                includeMegathreadStyle={specialAgentDetail.id === MEGATHREAD_AGENT_ID}
                                onColorChange={(color) => {
                                  setAppearanceDraft((current) => current ? { ...current, color } : current);
                                  setAppearanceSaved(false);
                                }}
                                onAvatarStyleChange={(avatarStyle) => {
                                  setAppearanceDraft((current) => current ? { ...current, avatarStyle } : current);
                                  setAppearanceSaved(false);
                                }}
                              />
                            )}
                            {appearanceError && <Alert variant="destructive"><AlertDescription>{appearanceError}</AlertDescription></Alert>}
                            <div className="flex flex-wrap items-center justify-end gap-3">
                              <span className="mr-auto text-sm text-muted-foreground" role="status" aria-live="polite">
                                {appearanceSaved ? "Appearance saved." : "Changes are saved to the Loom Assistant profile."}
                              </span>
                              <Button
                                onClick={() => void saveSpecialAgentAppearance(specialAgentDetail)}
                                disabled={appearanceBusy || !appearanceDraft || !specialAgentConfigured || (
                                  appearanceDraft.color === specialAgentDetail.color
                                  && appearanceDraft.avatarStyle === specialAgentDetail.avatar_style
                                )}
                              >
                                {appearanceBusy && <Loader2 className="animate-spin" />}
                                Save appearance
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                    These Loom Assistant settings are no longer available.
                  </div>
                )
              ) : skillsLoading ? (
                <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Loading skill details…
                </div>
              ) : skillDetail ? (
                <SkillDetailContent
                  skill={skillDetail}
                  agents={agents}
                  agentsLoading={agentsLoading}
                  agentsError={agentsError}
                  savingAgentIds={savingAgentIds}
                  onSaved={loadSkills}
                  onReset={() => resetBuiltinSkill(skillDetail.id)}
                  onToggleAvailability={(agent, enabled) =>
                    toggleSkillAvailability(skillDetail, agent, enabled)
                  }
                />
              ) : (
                <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                  This skill is no longer installed.
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
