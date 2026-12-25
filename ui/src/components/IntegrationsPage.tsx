import { useEffect, useMemo, useRef, useState } from "react";
import { emit } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  UserRound,
  UsersRound,
  type LucideIcon,
} from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { Agent, api, ExternalIntegrationName, ExternalIntegrationSearch, ExternalIntegrationStatus, GitHubDevice, GitHubRepo, IntegrationAccountProfile, IntegrationOAuthAccount, IntegrationStatus, SkillSummary } from "../api";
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
  needsAsanaWorkspace?: boolean;
  supportsOAuth?: boolean;
  oauthClientSetup?: boolean;
  googleWorkspaceOAuth?: boolean;
  oauthMetadataSetup?: boolean;
  supportsToken?: boolean;
  searchSupported?: boolean;
  searchPlaceholder?: string;
}> = {
  notion: {
    name: "Notion",
    summary: "Find and update pages in a workspace shared with your Notion integration.",
    permissions: "Link your Notion account with its hosted MCP service, or use an internal integration token for the local search and action APIs. Share the pages or parent pages CrewBot should access. Agent changes require approval in CrewBot.",
    supportsOAuth: true,
    tokenLabel: "Internal integration secret",
    placeholder: "ntn_… or secret_…",
    helpUrl: "https://www.notion.so/profile/integrations",
    helpLabel: "Manage Notion integrations",
  },
  linear: {
    name: "Linear",
    summary: "Search issues and use Linear's provider MCP tools from your Agents.",
    permissions: "Link your Linear account with its hosted MCP service, or use a Linear API key. The connection inherits your account permissions; CrewBot asks before any remote change.",
    supportsOAuth: true,
    tokenLabel: "Linear API key",
    placeholder: "lin_api_…",
    helpUrl: "https://linear.app/settings/api",
    helpLabel: "Manage Linear API keys",
  },
  slack: {
    name: "Slack",
    summary: "Search messages and send, edit, or delete messages available to your Slack app.",
    permissions: "Link your Slack account through its hosted MCP service or use a Slack token. Message access and changes follow your app, account, channel membership, and workspace policies. Agent changes require approval in CrewBot.",
    supportsOAuth: true,
    oauthClientSetup: true,
    tokenLabel: "Slack user token",
    placeholder: "xoxp-…",
    helpUrl: "https://docs.slack.dev/ai/slack-mcp-server/connect-to-harnesses/",
    helpLabel: "Set up Slack MCP OAuth",
  },
  gitlab: {
    name: "GitLab",
    summary: "Search, create, edit, close, reopen, and delete issues in projects available to your GitLab account.",
    permissions: "Link your GitLab account with its hosted MCP service, or use a personal access token with api and read_user scopes. CrewBot exposes allowlisted issue actions, and every Agent change requires approval.",
    supportsOAuth: true,
    tokenLabel: "GitLab personal access token",
    placeholder: "glpat-…",
    helpUrl: "https://gitlab.com/-/user_settings/personal_access_tokens",
    helpLabel: "Manage GitLab access tokens",
  },
  jira: {
    name: "Jira",
    summary: "Search, create, edit, transition, and delete issues in your Jira Cloud site.",
    permissions: "Link your Atlassian account with its hosted MCP service, or connect with an API token, account email, and Jira Cloud site. Your Jira permissions determine which changes are allowed; Agent changes require approval in CrewBot.",
    supportsOAuth: true,
    tokenLabel: "Atlassian API token",
    placeholder: "Paste your API token",
    helpUrl: "https://id.atlassian.com/manage-profile/security/api-tokens",
    helpLabel: "Manage Atlassian API tokens",
    needsJiraDetails: true,
  },
  asana: {
    name: "Asana",
    summary: "Search, create, edit, complete, reopen, and delete tasks in an Asana workspace you can access.",
    permissions: "Link your Asana account through its hosted MCP service or use a personal access token. CrewBot can only make changes your Asana account is allowed to make, and asks before every Agent change. Asana's task-search endpoint may require a premium workspace.",
    supportsOAuth: true,
    oauthClientSetup: true,
    tokenLabel: "Asana personal access token",
    placeholder: "Paste your personal access token",
    helpUrl: "https://developers.asana.com/docs/connecting-mcp-clients-to-asanas-v2-server",
    helpLabel: "Set up Asana MCP OAuth",
    needsAsanaWorkspace: true,
  },
  todoist: {
    name: "Todoist",
    summary: "Find, create, edit, complete, reopen, and delete tasks using Todoist's API.",
    permissions: "Link your Todoist account with its hosted MCP service, or use a Todoist API token. CrewBot uses filters such as today, overdue, or priority 1. Every Agent change requires approval in CrewBot.",
    supportsOAuth: true,
    tokenLabel: "Todoist API token",
    placeholder: "Paste your API token",
    helpUrl: "https://developer.todoist.com/api/v1/",
    helpLabel: "View Todoist API guide",
    searchPlaceholder: "today, overdue, priority 1…",
  },
  render: {
    name: "Render",
    summary: "Use Render's official MCP tools to inspect and manage your services, deploys, and infrastructure.",
    permissions: "Connect a Render API key. CrewBot uses Render's official MCP server with the key's workspace permissions; remote changes still require your approval in chat.",
    tokenLabel: "Render API key",
    placeholder: "rnd_…",
    helpUrl: "https://render.com/docs/api-keys",
    helpLabel: "Manage Render API keys",
    searchSupported: false,
  },
  cloudflare: {
    name: "Cloudflare",
    summary: "Use Cloudflare's official MCP tools for your account and infrastructure.",
    permissions: "Link your Cloudflare account through its hosted MCP service, or use an API token with only the permissions you need. CrewBot asks before remote changes.",
    supportsOAuth: true,
    tokenLabel: "Cloudflare API token",
    placeholder: "Paste an API token",
    helpUrl: "https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/",
    helpLabel: "Cloudflare MCP connection guide",
    searchSupported: false,
  },
  vercel: {
    name: "Vercel",
    summary: "Use Vercel's official MCP tools for projects, deployments, and account resources.",
    permissions: "Link your Vercel account with OAuth. Vercel requires CrewBot's public HTTPS Client ID Metadata Document URL, which you provide below; the document must list CrewBot's callback URL. CrewBot asks before remote changes.",
    supportsOAuth: true,
    supportsToken: false,
    oauthMetadataSetup: true,
    searchSupported: false,
    tokenLabel: "Vercel API token",
    placeholder: "API token connection is not supported",
    helpUrl: "https://vercel.com/docs/agent-resources/vercel-mcp",
    helpLabel: "Vercel MCP connection guide",
  },
  gmail: {
    name: "Gmail",
    summary: "Search mail, read threads, organize labels, and manage drafts with your Google account.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose only the Gmail scopes you need. CrewBot uses Gmail's self-mode MCP endpoint, which omits tools that require a separate interactive approval prompt; email and draft changes still follow CrewBot's approval controls.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_calendar: {
    name: "Google Calendar",
    summary: "Find events, check availability, and manage calendar schedules.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Calendar scopes you need. CrewBot uses Calendar's self-mode MCP endpoint, with access limited by the scopes you grant; calendar changes follow CrewBot's approval controls.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_drive: {
    name: "Google Drive",
    summary: "Find and read files in Google Drive, and manage accessible Drive items.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Drive scopes you need. CrewBot uses Drive's self-mode MCP endpoint; access follows the scopes and account permissions you grant.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_docs: {
    name: "Google Docs",
    summary: "Read and update documents that your Google account can access.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Docs scopes you need. CrewBot uses the Docs self-mode MCP endpoint and requests access through Google scopes.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_sheets: {
    name: "Google Sheets",
    summary: "Read spreadsheets and update cell values and sheet contents.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Sheets scopes you need. CrewBot uses the Sheets self-mode MCP endpoint; access follows the scopes and account permissions you grant.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_slides: {
    name: "Google Slides",
    summary: "Read presentations and make updates to slides you can access.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Slides scopes you need. CrewBot uses the Slides self-mode MCP endpoint and limits access to granted scopes.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_chat: {
    name: "Google Chat",
    summary: "Search conversations and messages, and work with spaces your account can access.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Google Chat scopes you need. CrewBot uses Chat's self-mode MCP endpoint; message access and changes follow your scopes and account permissions.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_tasks: {
    name: "Google Tasks",
    summary: "Review and manage personal task lists with your Google account.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Tasks scopes you need. CrewBot uses Tasks' self-mode MCP endpoint, with access limited by your Google account and granted scopes.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  google_people: {
    name: "Google Contacts",
    summary: "Look up your Google profile and search contacts or your organization directory.",
    permissions: "Connect your Google account through CrewBot's managed sign-in and choose the Contacts scopes you need. Access is limited by the People API scopes you grant and your account permissions.",
    supportsOAuth: true,
    googleWorkspaceOAuth: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Connect your Google account",
    helpUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    helpLabel: "Set up Google Workspace MCP",
    searchSupported: false,
  },
  hubspot: {
    name: "HubSpot",
    summary: "Connect CRM records and sales activity through HubSpot's hosted MCP server.",
    permissions: "Create a HubSpot MCP Auth App and enter its client ID and secret. CrewBot connects to HubSpot's official remote MCP server; access follows the HubSpot account and scopes you authorize. Review tool permissions before connecting.",
    supportsOAuth: true,
    oauthClientSetup: true,
    supportsToken: false,
    tokenLabel: "OAuth only",
    placeholder: "Configure HubSpot OAuth first",
    helpUrl: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/integrate-with-the-remote-hubspot-mcp-server",
    helpLabel: "Set up HubSpot MCP",
    searchSupported: false,
  },
};

const EXTERNAL_INTEGRATION_ICON_TONES: Record<ExternalIntegrationName, string> = {
  notion: "bg-white text-black dark:bg-white dark:text-black",
  linear: "bg-[#5E6AD2] text-white",
  slack: "bg-white text-[#611f69] dark:bg-white",
  gitlab: "bg-[#fc6d26] text-white",
  jira: "bg-[#1868db] text-white",
  asana: "bg-[#f06a6a] text-white",
  todoist: "bg-[#e44332] text-white",
  render: "bg-white text-neutral-950 dark:bg-neutral-100 dark:text-neutral-950",
  cloudflare: "bg-[#f48120] text-white",
  vercel: "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950",
  gmail: "bg-white text-[#4285f4] dark:bg-white",
  google_calendar: "bg-white text-[#4285f4] dark:bg-white",
  google_drive: "bg-white text-[#4285f4] dark:bg-white",
  google_docs: "bg-white text-[#4285f4] dark:bg-white",
  google_sheets: "bg-white text-[#188038] dark:bg-white",
  google_slides: "bg-white text-[#fbbc04] dark:bg-white",
  google_chat: "bg-white text-[#34a853] dark:bg-white",
  google_tasks: "bg-white text-[#4285f4] dark:bg-white",
  google_people: "bg-white text-[#4285f4] dark:bg-white",
  hubspot: "bg-[#ff7a59] text-white",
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
      {service === "asana" && <><circle cx="12" cy="5.5" r="4" fill="currentColor"/><circle cx="5.5" cy="17.5" r="4" fill="currentColor"/><circle cx="18.5" cy="17.5" r="4" fill="currentColor"/></>}
      {service === "todoist" && <g fill="currentColor"><circle cx="5" cy="6.5" r="1.4" /><rect x="9" y="5.5" width="10" height="2" rx="1" /><circle cx="5" cy="12" r="1.4" /><rect x="9" y="11" width="10" height="2" rx="1" /><circle cx="5" cy="17.5" r="1.4" /><rect x="9" y="16.5" width="10" height="2" rx="1" /></g>}
      {service === "render" && <><path fill="currentColor" d="M5 3h8.2c4.4 0 7 2.4 7 6.1 0 2.7-1.5 4.8-4.2 5.7L20.3 21h-5.5l-3.8-5.6H9.7V21H5V3Zm4.7 4v4.5h3.2c1.6 0 2.5-.8 2.5-2.3 0-1.4-.9-2.2-2.5-2.2H9.7Z" /></>}
      {service === "cloudflare" && <><path fill="currentColor" d="M7.2 18.3h10.5c2.4 0 4.3-1.7 4.3-4 0-2.1-1.7-3.8-3.9-4-.7-3.3-3.5-5.6-6.8-5.6-3.2 0-5.8 2.1-6.7 5.1C2.5 10 1 11.7 1 13.8c0 2.5 2.3 4.5 5.2 4.5h1Z" /></>}
      {service === "vercel" && <><path fill="currentColor" d="M12 2 23 21H1L12 2Z" /></>}
      {service === "gmail" && <g>
        <path fill="#EA4335" d="M3 5.9 12 12.6l9-6.7c.2-.1.3-.2.3-.2-.2-1.2-1.5-1.7-2.5-.9L12 10 5.2 4.8c-1-.8-2.3-.3-2.5.9.1 0 .2.1.3.2Z" />
        <path fill="#4285F4" d="M3 6.1v12.2h3.4V8.7L3.2 6.2A1 1 0 0 0 3 6.1Z" />
        <path fill="#34A853" d="M17.6 8.7v9.6H21V6.1a1 1 0 0 0-.2.1l-3.2 2.5Z" />
        <path fill="#FBBC04" d="M6.4 8.7v9.6H12v-3.8l-5.6-4.2V8.7Z" />
        <path fill="#C5221F" d="M12 14.5v3.8h5.6V8.7L12 12.9v1.6Z" />
      </g>}
      {service === "google_calendar" && <g>
        <rect x="3" y="4" width="18" height="17" rx="3" fill="#fff" />
        <path fill="#4285F4" d="M6 3h2v4H6zM16 3h2v4h-2z" />
        <path fill="#EA4335" d="M3 8h18v2H3z" />
        <path fill="#34A853" d="M3 18h18v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <path fill="#FBBC04" d="M19 4h2v15h-2z" />
        <path fill="#4285F4" d="M3 10h2v9H3z" />
        <text x="12" y="16.8" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#4285F4">31</text>
      </g>}
      {service === "google_drive" && <g>
        <path fill="#00832D" d="M8.2 3h5.1l8.1 14h-5.1z" />
        <path fill="#FFBA00" d="M8.2 3 2 13.8l2.6 4.5 6.2-10.8z" />
        <path fill="#2684FC" d="M4.6 18.3h12.5l2.6-4.5H7.2z" />
        <path fill="#00AC47" d="m13.3 3 8.1 14-2.6 4.5-8.1-14z" opacity=".92" />
      </g>}
      {service === "google_docs" && <g>
        <path fill="#4285F4" d="M5 2h9l5 5v14a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
        <path fill="#A1C2FA" d="M14 2v4a1 1 0 0 0 1 1h4z" />
        <path stroke="#fff" strokeWidth="1.4" strokeLinecap="round" d="M7 11h9M7 14h9M7 17h7" />
      </g>}
      {service === "google_sheets" && <g>
        <path fill="#188038" d="M5 2h9l5 5v14a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
        <path fill="#81C995" d="M14 2v4a1 1 0 0 0 1 1h4z" />
        <path stroke="#fff" strokeWidth="1.2" d="M7 10h9v8H7zM7 13h9M10 10v8M13 10v8" />
      </g>}
      {service === "google_slides" && <g>
        <path fill="#F9AB00" d="M5 2h9l5 5v14a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
        <path fill="#FDE293" d="M14 2v4a1 1 0 0 0 1 1h4z" />
        <rect x="6.5" y="10" width="10" height="7" rx=".7" fill="none" stroke="#fff" strokeWidth="1.3" />
        <path stroke="#fff" strokeWidth="1.2" d="M11.5 17v2M9 19h5" />
      </g>}
      {service === "google_chat" && <g>
        <path fill="#34A853" d="M3 5.5A2.5 2.5 0 0 1 5.5 3H18a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6l-5.5 4v-4H5.5A2.5 2.5 0 0 1 3 14.5z" />
        <path fill="#4285F4" d="M6 7h12v2H6zM6 11h8v2H6z" />
        <path fill="#FBBC04" d="M18 3a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3V3Z" />
        <path fill="#EA4335" d="M9.5 18H12l-5.5 4v-4z" />
      </g>}
      {service === "google_tasks" && <g>
        <rect x="3" y="3" width="18" height="18" rx="5" fill="#4285F4" />
        <path d="m7.2 12.2 3 3 6.8-7" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </g>}
      {service === "google_people" && <g>
        <circle cx="12" cy="12" r="10" fill="#4285F4" />
        <circle cx="12" cy="9" r="3.2" fill="#fff" />
        <path fill="#fff" d="M5.8 19a6.2 6.2 0 0 1 12.4 0 9.7 9.7 0 0 1-12.4 0Z" />
        <path fill="#34A853" d="M20.5 6.8a10 10 0 0 1 1.2 7.3l-3.1-1.2 1.9-6.1Z" />
        <path fill="#FBBC04" d="M3.1 17.8a10 10 0 0 1-.9-5.7l3.2.7-2.3 5Z" />
      </g>}
      {service === "hubspot" && <><circle cx="7" cy="12" r="3.4" fill="currentColor"/><circle cx="17.7" cy="7" r="2.4" fill="currentColor"/><circle cx="17.4" cy="17.4" r="2.1" fill="currentColor"/><path d="M9.8 10.4 15.4 7.8M9.6 13.8l5.6 2.5M17.6 9.6v5.4" stroke="currentColor" strokeWidth="1.7" fill="none"/><circle cx="19.8" cy="3.8" r="1" fill="currentColor"/></>}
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
  if (service === "asana") return (response.asana_tasks || []).map((item) => ({
    id: item.gid || item.permalink_url || item.name || "asana-task",
    title: item.name || "Untitled task",
    subtitle: [item.completed ? "Completed" : "Open", item.assignee, item.due_on && `Due ${item.due_on}`, item.projects?.join(", ")].filter(Boolean).join(" · ") || "Asana task",
    url: item.permalink_url,
  }));
  if (service === "todoist") return (response.todoist_tasks || []).map((item) => ({
    id: item.id || item.url || item.content || "todoist-task",
    title: item.content || "Untitled task",
    subtitle: [item.due?.string || item.due?.date, item.priority && `Priority ${item.priority}`].filter(Boolean).join(" · ") || item.description || "Todoist task",
    url: item.url,
  }));
  return (response.messages || []).map((item) => ({
    id: item.ts || item.permalink || item.text || "slack-message",
    title: item.text || "Slack message",
    subtitle: [item.channel?.name && `#${item.channel.name}`, item.user_name].filter(Boolean).join(" · ") || "Slack message",
    url: item.permalink,
  }));
}

function IntegrationAccountCard({
  provider,
  account,
  profile,
  connectionMethod,
}: {
  provider: string;
  account: string | null;
  profile?: IntegrationAccountProfile | null;
  connectionMethod?: "oauth" | "token" | "none";
}) {
  const displayName = profile?.name?.trim() || account?.trim() || `${provider} account`;
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase())
    .join("");
  const hasProviderIdentity = Boolean(profile?.name || profile?.email || profile?.avatar_url || profile?.id);
  const accountId = provider === "Linear" ? profile?.workspace_id : profile?.id;
  const accountIdLabel = provider === "Linear" && profile?.workspace_id ? "Workspace ID" : "Account ID";

  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
      <Avatar size="lg" className="border border-border/60">
        <AvatarImage src={profile?.avatar_url || undefined} alt={`${displayName} profile photo`} />
        <AvatarFallback>{initials || <UserRound className="size-5" />}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="truncate text-sm font-medium">{displayName}</p>
          <Badge variant="outline" className="text-[10px]">
            {connectionMethod === "oauth" ? "Hosted account" : "API token"}
          </Badge>
        </div>
        {profile?.email && <p className="mt-0.5 truncate text-xs text-muted-foreground">{profile.email}</p>}
        {account && account.trim() !== displayName && <p className="mt-0.5 truncate text-xs text-muted-foreground">{account}</p>}
        {accountId && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{accountIdLabel} · {accountId}</p>}
        {!profile?.email && !profile?.avatar_url && connectionMethod === "token" && (
          <p className="mt-1 text-xs text-muted-foreground">
            {hasProviderIdentity
              ? "Email or photo details are unavailable for this connection."
              : "No profile details were returned for this API token."}
          </p>
        )}
      </div>
    </div>
  );
}

function ExternalIntegrationDetail({ service, onNavigate }: { service: ExternalIntegrationName; onNavigate: (path: string) => void }) {
  const definition = EXTERNAL_INTEGRATIONS[service];
  const [status, setStatus] = useState<ExternalIntegrationStatus | null>(null);
  const [oauthAccounts, setOauthAccounts] = useState<IntegrationOAuthAccount[]>([]);
  const [oauthAccountError, setOauthAccountError] = useState("");
  const [token, setToken] = useState("");
  const [jiraEmail, setJiraEmail] = useState("");
  const [jiraSite, setJiraSite] = useState("");
  const [asanaWorkspace, setAsanaWorkspace] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReturnType<typeof toIntegrationResults>>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthAttemptId, setOauthAttemptId] = useState("");
  const [oauthSecondsLeft, setOauthSecondsLeft] = useState(0);
  const [oauthNote, setOauthNote] = useState("");
  const [oauthClientId, setOauthClientId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [oauthMetadataUrl, setOauthMetadataUrl] = useState("");
  const [oauthRedirectUri, setOauthRedirectUri] = useState("");
  const [oauthClientConfigured, setOauthClientConfigured] = useState(false);
  const [oauthClientSaving, setOauthClientSaving] = useState(false);
  const [showLinearAddAccountGuide, setShowLinearAddAccountGuide] = useState(false);
  const oauthCancelled = useRef(false);
  const oauthAttemptIdRef = useRef("");
  const hasOAuthAccount = oauthAccounts.length > 0 || status?.connection_method === "oauth";

  const refresh = async () => {
    setLoading(true);
    try {
      const nextStatus = await api.externalIntegrationStatus(service);
      setStatus(nextStatus);
      if (definition.supportsOAuth) {
        try {
          const accountResponse = await api.integrationOAuthAccounts(service);
          setOauthAccounts(accountResponse.accounts);
          setOauthAccountError("");
        } catch {
          setOauthAccounts([]);
          setOauthAccountError("CrewBot could not load the linked account list. You can still connect another account.");
        }
      } else {
        setOauthAccounts([]);
        setOauthAccountError("");
      }
      if (definition.oauthClientSetup || definition.oauthMetadataSetup || definition.googleWorkspaceOAuth) {
        const clientConfig = await api.integrationOAuthClientConfig(service);
        setOauthClientId(clientConfig.client_id || "");
        setOauthMetadataUrl(clientConfig.client_metadata_url || "");
        setOauthRedirectUri(clientConfig.redirect_uri || "");
        setOauthClientConfigured(clientConfig.configured);
      } else {
        setOauthClientId("");
        setOauthMetadataUrl("");
        setOauthRedirectUri("");
        setOauthClientConfigured(false);
      }
    } catch (cause: any) {
      setError(cause.message || `Could not load ${definition.name} status.`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setStatus(null);
    setError("");
    setOauthNote("");
    setResults([]);
    setHasSearched(false);
    setToken("");
    void refresh();
    return () => {
      oauthCancelled.current = true;
      if (oauthAttemptIdRef.current) {
        void api.cancelIntegrationOAuth(oauthAttemptIdRef.current).catch(() => undefined);
      }
    };
  }, [service]);

  const connectWithOAuth = async (addAccount = false) => {
    if (!definition.supportsOAuth || oauthBusy || busy || ((definition.oauthClientSetup || definition.oauthMetadataSetup || definition.googleWorkspaceOAuth) && !oauthClientConfigured)) return;
    const nativeWindow = isTauri();
    const browserWindow = nativeWindow ? null : window.open("about:blank", "_blank");
    let attemptId = "";
    oauthCancelled.current = false;
    setOauthBusy(true);
    setError("");
    setOauthNote("Opening the service sign-in page…");
    try {
      const attempt = await api.startIntegrationOAuth(service, addAccount);
      attemptId = attempt.id;
      oauthAttemptIdRef.current = attempt.id;
      setOauthAttemptId(attempt.id);
      setOauthSecondsLeft(attempt.timeout_seconds);
      if (nativeWindow) {
        await invoke("open_external_url", { url: attempt.url });
      } else if (browserWindow) {
        browserWindow.location.href = attempt.url;
      } else {
        throw new Error(`The browser blocked the sign-in window.${definition.supportsToken !== false ? " You can connect with an API token below." : " Allow pop-ups for CrewBot and try again."}`);
      }

      setOauthNote(service === "linear" && addAccount
        ? "Linear may reuse the current workspace session. Switch workspaces in Linear before continuing; CrewBot will reject a duplicate and keep existing links."
        : "Complete sign-in in your browser. This request expires automatically.");
      const deadline = Date.now() + attempt.timeout_seconds * 1000;
      while (!oauthCancelled.current && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        if (oauthCancelled.current) break;
        const result = await api.integrationOAuthStatus(attempt.id);
        if (result.status === "connected") {
          setOauthNote("Account linked.");
          oauthAttemptIdRef.current = "";
          setOauthAttemptId("");
          await refresh();
          return;
        }
        if (result.status === "failed" || result.status === "expired") {
          throw new Error(result.message || `Service sign-in did not complete.${definition.supportsToken !== false ? " You can connect with an API token below." : " Try signing in again."}`);
        }
        setOauthSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      }
      if (oauthCancelled.current) return;
      await api.cancelIntegrationOAuth(attempt.id).catch(() => undefined);
      oauthAttemptIdRef.current = "";
      throw new Error(`Service sign-in timed out.${definition.supportsToken !== false ? " You can connect with an API token below." : " Try signing in again."}`);
    } catch (cause: any) {
      if (browserWindow && !browserWindow.closed) browserWindow.close();
      if (attemptId) await api.cancelIntegrationOAuth(attemptId).catch(() => undefined);
      if (!oauthCancelled.current) {
        const message = (typeof cause === "string" ? cause : cause?.message) || `Could not link ${definition.name}.`;
        if (service === "linear" && addAccount) await refresh();
        setError(message);
        setOauthNote("");
      }
    } finally {
      oauthAttemptIdRef.current = "";
      setOauthAttemptId("");
      setOauthBusy(false);
    }
  };

  const startAccountLink = () => {
    if (service === "linear" && hasOAuthAccount) {
      setShowLinearAddAccountGuide(true);
      return;
    }
    if (definition.googleWorkspaceOAuth && !oauthClientConfigured) {
      onNavigate("#/integrations");
      return;
    }
    if ((definition.oauthClientSetup || definition.oauthMetadataSetup) && !oauthClientConfigured) {
      const inputId = definition.oauthMetadataSetup
        ? `${service}-oauth-metadata-url`
        : `${service}-oauth-client-id`;
      const setupInput = document.getElementById(inputId);
      setOauthNote(`Complete the ${definition.name} browser sign-in setup above before linking an account.`);
      setupInput?.scrollIntoView({ behavior: "smooth", block: "center" });
      (setupInput as HTMLInputElement | null)?.focus({ preventScroll: true });
      return;
    }
    void connectWithOAuth(hasOAuthAccount);
  };

  const cancelOAuth = async () => {
    oauthCancelled.current = true;
    const attemptId = oauthAttemptId;
    oauthAttemptIdRef.current = "";
    setOauthAttemptId("");
    setOauthNote("Sign-in cancelled.");
    if (attemptId) await api.cancelIntegrationOAuth(attemptId).catch(() => undefined);
  };

  const saveOAuthClient = async () => {
    if (definition.oauthMetadataSetup && (!oauthMetadataUrl.trim() || oauthClientSaving)) return;
    if (definition.oauthClientSetup && (!oauthClientId.trim() || !oauthClientSecret || oauthClientSaving)) return;
    if (!definition.oauthClientSetup && !definition.oauthMetadataSetup) return;
    setOauthClientSaving(true);
    setError("");
    try {
      const saved = await api.saveIntegrationOAuthClientConfig(
        service,
        definition.oauthMetadataSetup ? "" : oauthClientId.trim(),
        definition.oauthMetadataSetup ? "" : oauthClientSecret,
        definition.oauthMetadataSetup ? oauthMetadataUrl.trim() : undefined,
      );
      setOauthClientId(saved.client_id || "");
      setOauthMetadataUrl(saved.client_metadata_url || "");
      setOauthRedirectUri(saved.redirect_uri || "");
      setOauthClientConfigured(saved.configured);
      setOauthClientSecret("");
      setOauthNote(definition.oauthMetadataSetup
        ? "Client metadata URL saved. CrewBot is ready to link this account."
        : "OAuth app saved. CrewBot is ready to link this account.");
    } catch (cause: any) {
      setError(cause.message || `Could not save the ${definition.name} OAuth app.`);
    } finally {
      setOauthClientSaving(false);
    }
  };

  const connect = async () => {
    if (!token.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const details = service === "jira"
        ? { email: jiraEmail.trim(), site: jiraSite.trim() }
        : service === "asana"
          ? { workspace_gid: asanaWorkspace.trim() }
          : undefined;
      setStatus(await api.connectExternalIntegration(service, token.trim(), details));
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
      for (const account of oauthAccounts) {
        await api.disconnectIntegrationOAuthAccount(service, account.id);
      }
      await api.disconnectExternalIntegration(service);
      setStatus({ connected: false, account: null });
      setOauthAccounts([]);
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
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <ExternalIntegrationIcon service={service} />
            <h2 className="text-2xl font-semibold">{definition.name}</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{definition.summary}</p>
        </div>
        {status?.connected && !loading && (
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => void disconnect()} disabled={busy || oauthBusy}>
            {busy ? <Loader2 className="animate-spin" /> : <Unplug />} Disconnect
          </Button>
        )}
      </div>
      {error && <Alert variant="destructive"><AlertDescription>
        {status?.connected && status.connection_method !== "oauth" && error.startsWith("Could not start OAuth linking:")
          ? <>OAuth linking could not start, but your API-token connection remains active. {error}</>
          : error}
      </AlertDescription></Alert>}
      <Card size="sm">
        <CardHeader>
          <CardTitle>Access</CardTitle>
          <CardDescription>{definition.permissions}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {definition.supportsOAuth && <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={startAccountLink} disabled={loading || busy || oauthBusy}>
              {oauthBusy ? <Loader2 className="animate-spin" /> : <ExternalLink />}
              {oauthBusy
                ? `Waiting for ${definition.name}`
                : definition.googleWorkspaceOAuth && !oauthClientConfigured
                  ? "Set up Google Workspace sign-in"
                  : (definition.oauthClientSetup || definition.oauthMetadataSetup) && !oauthClientConfigured
                    ? `Set up ${definition.name} browser sign-in`
                  : hasOAuthAccount
                    ? `Connect another ${definition.name} account`
                    : `Connect with ${definition.name}`}
            </Button>
            {hasOAuthAccount && <p className="text-xs text-muted-foreground">All linked accounts are available to every Agent. Remote changes still require your approval.</p>}
            {oauthBusy && <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span>{oauthNote} {oauthSecondsLeft > 0 ? `(${oauthSecondsLeft}s)` : ""}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => void cancelOAuth()} disabled={!oauthAttemptId}>Cancel</Button>
            </div>}
            {!oauthBusy && oauthNote && <p className="text-xs text-muted-foreground">{oauthNote}</p>}
          </div>}
          {service === "render" && <div className="rounded-lg border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground" role="note">
            CrewBot cannot start Render browser sign-in until Render approves a CrewBot OAuth client. Use a Render API key below; CrewBot stores it locally and sends it only to Render’s official MCP server.
          </div>}
          {definition.oauthMetadataSetup && <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3">
            <div>
              <div className="text-sm font-medium">Vercel browser sign-in setup</div>
              <p className="mt-1 text-xs text-muted-foreground">Vercel needs a public HTTPS Client ID Metadata Document hosted on a domain you control. Publish the JSON with CrewBot’s callback URL below, paste its URL here, and save it to enable browser sign-in. CrewBot stores only this public URL.</p>
            </div>
            <div className="space-y-2">
              <label htmlFor={`${service}-oauth-metadata-url`} className="text-xs font-medium">Client ID Metadata Document URL</label>
              <Input id={`${service}-oauth-metadata-url`} type="url" value={oauthMetadataUrl} onChange={(event) => setOauthMetadataUrl(event.target.value)} autoComplete="url" spellCheck={false} placeholder="https://your-domain.example/.well-known/oauth-client.json" disabled={oauthClientSaving || oauthBusy} />
              <label htmlFor={`${service}-oauth-redirect`} className="text-xs font-medium">Callback URL to include in the document</label>
              <Input id={`${service}-oauth-redirect`} value={oauthRedirectUri} readOnly className="font-mono text-xs" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <a className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" href={definition.helpUrl} target="_blank" rel="noreferrer">
                {definition.helpLabel} <ExternalLink className="size-3" />
              </a>
              <Button type="button" size="sm" variant="outline" onClick={() => void saveOAuthClient()} disabled={!oauthMetadataUrl.trim() || oauthClientSaving || oauthBusy}>
                {oauthClientSaving ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {oauthClientConfigured ? "Update metadata URL" : "Save metadata URL"}
              </Button>
            </div>
          </div>}
          {definition.oauthClientSetup && <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3">
            <div>
              <div className="text-sm font-medium">OAuth app setup</div>
              <p className="mt-1 text-xs text-muted-foreground">{definition.name} requires an app you register with the service. CrewBot stores these credentials in its owner-only local config and does not return the secret after saving.</p>
            </div>
            <div className="space-y-2">
              <label htmlFor={`${service}-oauth-client-id`} className="text-xs font-medium">OAuth client ID</label>
              <Input id={`${service}-oauth-client-id`} value={oauthClientId} onChange={(event) => setOauthClientId(event.target.value)} autoComplete="off" spellCheck={false} placeholder="Client ID" disabled={oauthClientSaving || oauthBusy} />
              <label htmlFor={`${service}-oauth-client-secret`} className="text-xs font-medium">OAuth client secret</label>
              <Input id={`${service}-oauth-client-secret`} type="password" value={oauthClientSecret} onChange={(event) => setOauthClientSecret(event.target.value)} autoComplete="new-password" spellCheck={false} placeholder={oauthClientConfigured ? "Saved. Enter a new secret to replace it." : "Client secret"} disabled={oauthClientSaving || oauthBusy} />
              <label htmlFor={`${service}-oauth-redirect`} className="text-xs font-medium">Allowed redirect URL</label>
              <Input id={`${service}-oauth-redirect`} value={oauthRedirectUri} readOnly className="font-mono text-xs" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <a className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" href={definition.helpUrl} target="_blank" rel="noreferrer">
                {definition.helpLabel} <ExternalLink className="size-3" />
              </a>
              <Button type="button" size="sm" variant="outline" onClick={() => void saveOAuthClient()} disabled={!oauthClientId.trim() || !oauthClientSecret || oauthClientSaving || oauthBusy}>
                {oauthClientSaving ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {oauthClientConfigured ? "Update OAuth app" : "Save OAuth app"}
              </Button>
            </div>
          </div>}
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="animate-spin" /> Checking connection…</div>
          ) : status?.connected ? (
            <div className="space-y-3">
              {oauthAccounts.length > 0 ? (
                <div className="space-y-2">
                  {oauthAccounts.map((account) => (
                    <div key={account.id} className="flex min-w-0 items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <IntegrationAccountCard
                          provider={definition.name}
                          account={account.account}
                          profile={account.profile}
                          connectionMethod="oauth"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void api.disconnectIntegrationOAuthAccount(service, account.id).then(() => refresh()).catch((cause: any) => setError(cause?.message || `Could not disconnect this ${definition.name} account.`))}
                        disabled={busy || oauthBusy}
                        aria-label={`Disconnect ${account.account}`}
                      >
                        <Unplug /> Disconnect
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <IntegrationAccountCard
                  provider={definition.name}
                  account={status.account}
                  profile={status.profile}
                  connectionMethod={status.connection_method}
                />
              )}
              {oauthAccountError && status.connection_method === "oauth" && (
                <p className="text-xs text-muted-foreground">{oauthAccountError}</p>
              )}
              {showLinearAddAccountGuide && service === "linear" && (
                <div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3 text-sm" role="status">
                  <p className="font-medium">Switch to the workspace you want to add</p>
                  <p className="text-xs text-muted-foreground">
                    Linear may reuse the workspace from its current sign-in. Open Linear, switch to the target workspace, then continue here. CrewBot checks the returned workspace and discards duplicate attempts without changing existing links.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" href="https://linear.app" target="_blank" rel="noreferrer">
                      Open Linear <ExternalLink className="size-3" />
                    </a>
                    <span className="flex-1" />
                    <Button type="button" size="sm" variant="ghost" onClick={() => setShowLinearAddAccountGuide(false)}>Cancel</Button>
                    <Button type="button" size="sm" onClick={() => { setShowLinearAddAccountGuide(false); void connectWithOAuth(true); }}>Continue to Linear</Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
            {definition.supportsOAuth && <div className="space-y-2">
              {definition.supportsToken !== false && <div className="flex items-center gap-3 py-1 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or use an API token<span className="h-px flex-1 bg-border" /></div>}
            </div>}
            {definition.supportsToken !== false ? <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
              {definition.needsJiraDetails && <>
                <label htmlFor="jira-integration-email" className="text-sm font-medium">Atlassian account email</label>
                <Input id="jira-integration-email" type="email" autoComplete="email" value={jiraEmail} onChange={(event) => setJiraEmail(event.target.value)} placeholder="you@example.com" disabled={busy} />
                <label htmlFor="jira-integration-site" className="text-sm font-medium">Jira Cloud site</label>
                <Input id="jira-integration-site" value={jiraSite} onChange={(event) => setJiraSite(event.target.value)} placeholder="your-workspace.atlassian.net" disabled={busy} />
              </>}
              {definition.needsAsanaWorkspace && <>
                <label htmlFor="asana-integration-workspace" className="text-sm font-medium">Asana workspace ID</label>
                <Input id="asana-integration-workspace" value={asanaWorkspace} onChange={(event) => setAsanaWorkspace(event.target.value)} placeholder="Workspace ID from the Asana URL" disabled={busy} />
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
                <Button type="submit" disabled={!token.trim() || (definition.needsJiraDetails && (!jiraEmail.trim() || !jiraSite.trim())) || (definition.needsAsanaWorkspace && !asanaWorkspace.trim()) || busy || oauthBusy}>
                  {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Connect
                </Button>
              </div>
            </form>
            : !definition.supportsOAuth && <p className="text-sm text-muted-foreground">This integration has no connection method configured.</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {status?.connected && status.connection_method !== "oauth" && definition.searchSupported !== false && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>Search {definition.name}</CardTitle>
            <CardDescription>Search results open in the source service. Agents can also make supported changes after you approve them in chat.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}>
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={definition.searchPlaceholder || `Search ${definition.name}…`} aria-label={service === "todoist" ? "Todoist filter" : `Search ${definition.name}`} />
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
      {status?.connected && status.connection_method === "oauth" && (
        <Card size="sm">
          <CardContent className="pt-5 text-sm text-muted-foreground">
            CrewBot Agents use {definition.name}’s official MCP tools with this account connection. Remote changes still ask for approval in chat.
          </CardContent>
        </Card>
      )}
    </div>
  );
}

const MEGATHREAD_AGENT_ID = "crewbot-megathread";
const MEGATHREAD_REQUIRED_SKILLS = new Set(["mcp-integrations-tool-use", "browser-control"]);
const MEGATHREAD_FALLBACK: Agent = {
  id: MEGATHREAD_AGENT_ID,
  name: "CrewBot Assistant",
  provider_id: "",
  provider_name: "Not configured",
  model: "",
  system_prompt: "",
  color: "#218da8",
  avatar_style: "circle",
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
              Enable this host capability per Agent. It allows file and command access with your desktop account’s permissions, starting from the conversation’s project folder. CrewBot Assistant enables it by default during setup and runs ordinary local work without per-call prompts in every approval mode; you can switch it off in CrewBot Assistant’s details. Other Agents follow their approval mode. Destructive, sensitive, and external side effects still require approval. CrewBot exposes only basic OS details, not desktop control. Headless mode does not offer local access.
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
                                Required for CrewBot Assistant’s safe tool use, so it cannot be turned off.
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
                            title={required ? "Required for CrewBot Assistant’s safe tool use" : undefined}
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
              {skill.built_in ? skill.customized ? "Local override saved" : "Included with CrewBot" : formatInstalledDate(skill.installed_at)}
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
    asana: { connected: false, account: null },
    todoist: { connected: false, account: null },
    render: { connected: false, account: null },
    cloudflare: { connected: false, account: null },
    vercel: { connected: false, account: null },
    gmail: { connected: false, account: null },
    google_calendar: { connected: false, account: null },
    google_drive: { connected: false, account: null },
    google_docs: { connected: false, account: null },
    google_sheets: { connected: false, account: null },
    google_slides: { connected: false, account: null },
    google_chat: { connected: false, account: null },
    google_tasks: { connected: false, account: null },
    google_people: { connected: false, account: null },
    hubspot: { connected: false, account: null },
  });
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [githubOAuthConfigured, setGitHubOAuthConfigured] = useState(false);
  const [githubDevice, setGitHubDevice] = useState<GitHubDevice | null>(null);
  const [githubDeviceBusy, setGitHubDeviceBusy] = useState(false);
  const githubDeviceCancelled = useRef(false);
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
  const externalDetailMatch = routeHash.match(/^#\/integrations\/(notion|linear|slack|gitlab|jira|asana|todoist|render|cloudflare|vercel|gmail|google_calendar|google_drive|google_docs|google_sheets|google_slides|google_chat|google_tasks|google_people|hubspot)$/);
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
    if (/^#\/integrations\/(notion|linear|slack|gitlab|jira|asana|todoist|render|cloudflare|vercel|gmail|google_calendar|google_drive|google_docs|google_sheets|google_slides|google_chat|google_tasks|google_people|hubspot)$/.test(routeHash) || routeHash === "#/integrations/github") setActiveTab("integrations");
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
          ? specialAgentDetail ? `${specialAgentDetail.name} settings` : "CrewBot Assistant settings"
        : activeTab === "skills" ? "Skills" : activeTab === "agents" ? "Agents" : "Integrations";
    onPageTitleChange(title);
  }, [activeTab, externalDetailService, githubDetailOpen, routeHash, skillDetail?.name, specialAgentDetail?.name, onPageTitleChange]);

  const load = async () => {
    try {
      const [next, oauth, notionStatus, linearStatus, slackStatus, gitlabStatus, jiraStatus, asanaStatus, todoistStatus, renderStatus, cloudflareStatus, vercelStatus, gmailStatus, googleCalendarStatus, googleDriveStatus, googleDocsStatus, googleSheetsStatus, googleSlidesStatus, googleChatStatus, googleTasksStatus, googlePeopleStatus, hubspotStatus] = await Promise.all([
        api.githubStatus(),
        api.githubOAuthStatus(),
        api.externalIntegrationStatus("notion"),
        api.externalIntegrationStatus("linear"),
        api.externalIntegrationStatus("slack"),
        api.externalIntegrationStatus("gitlab"),
        api.externalIntegrationStatus("jira"),
        api.externalIntegrationStatus("asana"),
        api.externalIntegrationStatus("todoist"),
        api.externalIntegrationStatus("render"),
        api.externalIntegrationStatus("cloudflare"),
        api.externalIntegrationStatus("vercel"),
        api.externalIntegrationStatus("gmail"),
        api.externalIntegrationStatus("google_calendar"),
        api.externalIntegrationStatus("google_drive"),
        api.externalIntegrationStatus("google_docs"),
        api.externalIntegrationStatus("google_sheets"),
        api.externalIntegrationStatus("google_slides"),
        api.externalIntegrationStatus("google_chat"),
        api.externalIntegrationStatus("google_tasks"),
        api.externalIntegrationStatus("google_people"),
        api.externalIntegrationStatus("hubspot"),
      ]);
      setStatus(next);
      setGitHubOAuthConfigured(oauth.configured);
      setExternalStatuses({
        notion: notionStatus,
        linear: linearStatus,
        slack: slackStatus,
        gitlab: gitlabStatus,
        jira: jiraStatus,
        asana: asanaStatus,
        todoist: todoistStatus,
        render: renderStatus,
        cloudflare: cloudflareStatus,
        vercel: vercelStatus,
        gmail: gmailStatus,
        google_calendar: googleCalendarStatus,
        google_drive: googleDriveStatus,
        google_docs: googleDocsStatus,
        google_sheets: googleSheetsStatus,
        google_slides: googleSlidesStatus,
        google_chat: googleChatStatus,
        google_tasks: googleTasksStatus,
        google_people: googlePeopleStatus,
        hubspot: hubspotStatus,
      });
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
      setSpecialSetupError(e.message || "Could not set up CrewBot Assistant.");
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
        await emit("crewbot-megathread-appearance", {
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
      setSpecialSetupError(reason?.message || "Could not update CrewBot Assistant's image input setting.");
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
      setSpecialSetupError(reason?.message || "Could not update CrewBot Assistant's Local Access setting.");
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
  const connectedBadge = (connected: boolean) =>
    connected ? <Badge variant="secondary" className="shrink-0">Connected</Badge> : undefined;
  const githubIntegrationMatches =
    !integrationQuery ||
    "github development browse and search repositories available to your github account".includes(integrationQuery) ||
    (Boolean(status?.connected) && visibleRepos.length > 0);
  const notionIntegrationMatches = !integrationQuery || "notion knowledge pages search workspace".includes(integrationQuery);
  const linearIntegrationMatches = !integrationQuery || "linear development issue tracker search issues".includes(integrationQuery);
  const slackIntegrationMatches = !integrationQuery || "slack communication messages search workspace".includes(integrationQuery);
  const gitlabIntegrationMatches = !integrationQuery || "gitlab development issue tracker search projects".includes(integrationQuery);
  const jiraIntegrationMatches = !integrationQuery || "jira atlassian development issue tracker project search".includes(integrationQuery);
  const asanaIntegrationMatches = !integrationQuery || "asana tasks project management workspace".includes(integrationQuery);
  const todoistIntegrationMatches = !integrationQuery || "todoist tasks personal productivity filter".includes(integrationQuery);
  const renderIntegrationMatches = !integrationQuery || "render cloud hosting development deploy deployment services infrastructure".includes(integrationQuery);
  const cloudflareIntegrationMatches = !integrationQuery || "cloudflare cloud workers dns domains security infrastructure".includes(integrationQuery);
  const vercelIntegrationMatches = !integrationQuery || "vercel cloud hosting development deploy deployment projects infrastructure".includes(integrationQuery);
  const gmailIntegrationMatches = !integrationQuery || "gmail email inbox messages mail drafts google workspace".includes(integrationQuery);
  const googleCalendarIntegrationMatches = !integrationQuery || "google calendar events schedule availability meetings".includes(integrationQuery);
  const googleDriveIntegrationMatches = !integrationQuery || "google drive files storage documents folders".includes(integrationQuery);
  const googleDocsIntegrationMatches = !integrationQuery || "google docs documents writing".includes(integrationQuery);
  const googleSheetsIntegrationMatches = !integrationQuery || "google sheets spreadsheet cells data".includes(integrationQuery);
  const googleSlidesIntegrationMatches = !integrationQuery || "google slides presentations decks".includes(integrationQuery);
  const googleChatIntegrationMatches = !integrationQuery || "google chat communication conversations messages".includes(integrationQuery);
  const googleTasksIntegrationMatches = !integrationQuery || "google tasks personal productivity to do".includes(integrationQuery);
  const googlePeopleIntegrationMatches = !integrationQuery || "google contacts people directory address book".includes(integrationQuery);
  const hubspotIntegrationMatches = !integrationQuery || "hubspot crm sales contacts companies deals".includes(integrationQuery);
  const anyIntegrationMatches = githubIntegrationMatches || notionIntegrationMatches || linearIntegrationMatches || slackIntegrationMatches || gitlabIntegrationMatches || jiraIntegrationMatches || asanaIntegrationMatches || todoistIntegrationMatches || renderIntegrationMatches || cloudflareIntegrationMatches || vercelIntegrationMatches || gmailIntegrationMatches || googleCalendarIntegrationMatches || googleDriveIntegrationMatches || googleDocsIntegrationMatches || googleSheetsIntegrationMatches || googleSlidesIntegrationMatches || googleChatIntegrationMatches || googleTasksIntegrationMatches || googlePeopleIntegrationMatches || hubspotIntegrationMatches;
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

  const connectGitHubWithAccount = async () => {
    if (!githubOAuthConfigured || githubDeviceBusy || busy) return;
    const browserWindow = isTauri() ? null : window.open("about:blank", "_blank");
    githubDeviceCancelled.current = false;
    setGitHubDeviceBusy(true);
    setError("");
    try {
      const device = await api.githubDeviceStart();
      setGitHubDevice(device);
      if (isTauri()) {
        await invoke("open_external_url", { url: device.verification_uri });
      } else if (browserWindow) {
        browserWindow.location.href = device.verification_uri;
      } else {
        throw new Error("The browser blocked the sign-in window. You can connect with a personal access token below.");
      }

      const deadline = Date.now() + device.expires_in * 1000;
      let interval = Math.max(1, device.interval || 5);
      while (!githubDeviceCancelled.current && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, interval * 1000));
        if (githubDeviceCancelled.current) break;
        const result = await api.githubDevicePoll(device.device_code);
        if (result.status === "connected") {
          setGitHubDevice(null);
          await load();
          return;
        }
        if (result.status === "slow_down") interval = Math.max(interval + 5, result.interval || 0);
        else if (result.status !== "authorization_pending") throw new Error("GitHub sign-in was not completed. Try again or use a personal access token.");
      }
      if (!githubDeviceCancelled.current) throw new Error("GitHub sign-in timed out. Try again or use a personal access token.");
    } catch (cause: any) {
      if (browserWindow && !browserWindow.closed) browserWindow.close();
      if (!githubDeviceCancelled.current) setError(cause.message || "Could not link GitHub.");
    } finally {
      setGitHubDeviceBusy(false);
      setGitHubDevice(null);
    }
  };

  const cancelGitHubAccountLink = () => {
    githubDeviceCancelled.current = true;
    setGitHubDevice(null);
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

      <div className="crewbot-workspace-tabs-wrap">
        <div className="crewbot-workspace-tabs" role="tablist" aria-label="Integrations">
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
            className={`crewbot-workspace-tab ${activeTab === "integrations" ? "is-selected" : ""}`}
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
            className={`crewbot-workspace-tab ${activeTab === "skills" ? "is-selected" : ""}`}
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
            className={`crewbot-workspace-tab ${activeTab === "agents" ? "is-selected" : ""}`}
          >
            Agents
          </button>
        </div>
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

          <InputGroup className="!h-[40px] !min-h-[40px] max-w-[560px] rounded-full">
            <InputGroupAddon className="!h-[40px] w-[52px] shrink-0 !ml-0 !mr-0 !p-0 justify-center">
              <Search className="size-4" />
            </InputGroupAddon>
            <InputGroupInput
              className="!h-[40px] min-w-0 !pl-1 pr-4 text-sm"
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
                  badges={connectedBadge(Boolean(status?.connected))}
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
                  badges={connectedBadge(externalStatuses.linear.connected)}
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
                  badges={connectedBadge(externalStatuses.gitlab.connected)}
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
                  badges={connectedBadge(externalStatuses.jira.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/jira")}
                  ariaLabel="Open Jira integration details"
                />
              )}
              {renderIntegrationMatches && (
                <DirectoryItemCard
                  title="Render"
                  description={EXTERNAL_INTEGRATIONS.render.summary}
                  icon={<ExternalIntegrationIcon service="render" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.render.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/render")}
                  ariaLabel="Open Render integration details"
                />
              )}
              {vercelIntegrationMatches && (
                <DirectoryItemCard
                  title="Vercel"
                  description={EXTERNAL_INTEGRATIONS.vercel.summary}
                  icon={<ExternalIntegrationIcon service="vercel" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.vercel.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/vercel")}
                  ariaLabel="Open Vercel integration details"
                />
              )}
            </div>
          </section>

          <section className="space-y-3" aria-label="Task management integrations">
            <h2 className="text-lg font-medium">Task management</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {asanaIntegrationMatches && (
                <DirectoryItemCard
                  title="Asana"
                  description={EXTERNAL_INTEGRATIONS.asana.summary}
                  icon={<ExternalIntegrationIcon service="asana" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.asana.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/asana")}
                  ariaLabel="Open Asana integration details"
                />
              )}
              {todoistIntegrationMatches && (
                <DirectoryItemCard
                  title="Todoist"
                  description={EXTERNAL_INTEGRATIONS.todoist.summary}
                  icon={<ExternalIntegrationIcon service="todoist" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.todoist.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/todoist")}
                  ariaLabel="Open Todoist integration details"
                />
              )}
              {googleTasksIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_tasks.name}
                  description={EXTERNAL_INTEGRATIONS.google_tasks.summary}
                  icon={<ExternalIntegrationIcon service="google_tasks" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_tasks.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_tasks")}
                  ariaLabel="Open Google Tasks integration details"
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
                  badges={connectedBadge(externalStatuses.notion.connected)}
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
                  badges={connectedBadge(externalStatuses.slack.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/slack")}
                  ariaLabel="Open Slack integration details"
                />
              )}
              {googleChatIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_chat.name}
                  description={EXTERNAL_INTEGRATIONS.google_chat.summary}
                  icon={<ExternalIntegrationIcon service="google_chat" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_chat.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_chat")}
                  ariaLabel="Open Google Chat integration details"
                />
              )}
              {gmailIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.gmail.name}
                  description={EXTERNAL_INTEGRATIONS.gmail.summary}
                  icon={<ExternalIntegrationIcon service="gmail" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.gmail.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/gmail")}
                  ariaLabel="Open Gmail integration details"
                />
              )}
              {googleCalendarIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_calendar.name}
                  description={EXTERNAL_INTEGRATIONS.google_calendar.summary}
                  icon={<ExternalIntegrationIcon service="google_calendar" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_calendar.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_calendar")}
                  ariaLabel="Open Google Calendar integration details"
                />
              )}
            </div>
          </section>

          <section className="space-y-3" aria-label="Files and documents integrations">
            <h2 className="text-lg font-medium">Files & documents</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {googleDriveIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_drive.name}
                  description={EXTERNAL_INTEGRATIONS.google_drive.summary}
                  icon={<ExternalIntegrationIcon service="google_drive" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_drive.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_drive")}
                  ariaLabel="Open Google Drive integration details"
                />
              )}
              {googleDocsIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_docs.name}
                  description={EXTERNAL_INTEGRATIONS.google_docs.summary}
                  icon={<ExternalIntegrationIcon service="google_docs" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_docs.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_docs")}
                  ariaLabel="Open Google Docs integration details"
                />
              )}
              {googleSheetsIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_sheets.name}
                  description={EXTERNAL_INTEGRATIONS.google_sheets.summary}
                  icon={<ExternalIntegrationIcon service="google_sheets" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_sheets.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_sheets")}
                  ariaLabel="Open Google Sheets integration details"
                />
              )}
              {googleSlidesIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_slides.name}
                  description={EXTERNAL_INTEGRATIONS.google_slides.summary}
                  icon={<ExternalIntegrationIcon service="google_slides" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_slides.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_slides")}
                  ariaLabel="Open Google Slides integration details"
                />
              )}
            </div>
          </section>

          <section className="space-y-3" aria-label="Contacts and CRM integrations">
            <h2 className="text-lg font-medium">Contacts & CRM</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {googlePeopleIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.google_people.name}
                  description={EXTERNAL_INTEGRATIONS.google_people.summary}
                  icon={<ExternalIntegrationIcon service="google_people" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.google_people.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/google_people")}
                  ariaLabel="Open Google Contacts integration details"
                />
              )}
              {hubspotIntegrationMatches && (
                <DirectoryItemCard
                  title={EXTERNAL_INTEGRATIONS.hubspot.name}
                  description={EXTERNAL_INTEGRATIONS.hubspot.summary}
                  icon={<ExternalIntegrationIcon service="hubspot" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.hubspot.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/hubspot")}
                  ariaLabel="Open HubSpot integration details"
                />
              )}
            </div>
          </section>

          <section className="space-y-3" aria-label="Cloud infrastructure integrations">
            <h2 className="text-lg font-medium">Cloud infrastructure</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {cloudflareIntegrationMatches && (
                <DirectoryItemCard
                  title="Cloudflare"
                  description={EXTERNAL_INTEGRATIONS.cloudflare.summary}
                  icon={<ExternalIntegrationIcon service="cloudflare" className="size-10" />}
                  iconClassName="bg-transparent"
                  badges={connectedBadge(externalStatuses.cloudflare.connected)}
                  variant="ghost"
                  onOpen={() => onNavigate("#/integrations/cloudflare")}
                  ariaLabel="Open Cloudflare integration details"
                />
              )}
            </div>
          </section>

          {!anyIntegrationMatches && (
            <Empty className="border border-border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Search /></EmptyMedia>
                <EmptyTitle>No integrations match that search</EmptyTitle>
                <EmptyDescription>Try a service or category such as email, calendar, files, documents, tasks, contacts, CRM, development, or cloud.</EmptyDescription>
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
                Browse Agents prepared for CrewBot features and integrations. Your personal Agents stay under Providers &amp; Agents.
              </p>
            </div>
          </header>
          <section className="space-y-3" aria-labelledby="custom-agents-heading">
            <div>
              <h2 id="custom-agents-heading" className="text-lg font-medium">Custom Agents</h2>
              <p className="mt-1 text-sm text-muted-foreground">Preconfigured Agents from CrewBot and integrations will appear here.</p>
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
              <p className="mt-1 text-sm text-muted-foreground">Focused Agents included with CrewBot features.</p>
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
                      Connect an account so CrewBot Agents can inspect repositories, branches, files, and pull requests, create branches, commit file changes, open pull requests, and merge them after you approve each remote change.
                    </p>
                  </div>
                  <Card size="sm">
                    <CardHeader>
                      <CardTitle>Permissions</CardTitle>
                      <CardDescription>
                        Account linking uses the access you approve in GitHub. For a fine-grained token, select only the repositories CrewBot should reach. Metadata: read allows repository discovery; Contents: read and write and Pull requests: read and write allow the corresponding provider MCP tools. CrewBot asks you to approve every remote change before it runs.
                      </CardDescription>
                    </CardHeader>
                  </Card>
                  {status?.connected && (
                    <IntegrationAccountCard
                      provider="GitHub"
                      account={status.login}
                      profile={status.profile}
                      connectionMethod={status.connection_method}
                    />
                  )}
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
                        <CardDescription>CrewBot can create branches, commit file changes, open pull requests, and merge. You approve each remote change before it runs.</CardDescription>
                      </CardHeader>
                    </Card>
                  </div>
                  {githubOAuthConfigured && <Card size="sm">
                    <CardHeader>
                      <CardTitle>{status?.connection_method === "oauth" ? "GitHub account linked" : "Link a GitHub account"}</CardTitle>
                      <CardDescription>
                        {status?.connection_method === "oauth"
                          ? `Connected as ${status.login || "your GitHub account"}. You can renew the account link here.`
                          : "Authorize CrewBot in GitHub with a one-time device code. This works without entering an API key."}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <Button type="button" variant="outline" onClick={() => void connectGitHubWithAccount()} disabled={busy || githubDeviceBusy}>
                        {githubDeviceBusy ? <Loader2 className="animate-spin" /> : <ExternalLink />}
                        {githubDeviceBusy ? "Waiting for GitHub" : status?.connection_method === "token" ? "Switch to account sign-in" : status?.connection_method === "oauth" ? "Reconnect GitHub" : "Continue with GitHub"}
                      </Button>
                      {githubDevice && <div className="rounded-lg border border-border p-3 text-sm">
                        <p>Enter this code on GitHub:</p>
                        <p className="my-2 font-mono text-xl font-semibold tracking-widest">{githubDevice.user_code}</p>
                        <a className="underline underline-offset-4" href={githubDevice.verification_uri} target="_blank" rel="noreferrer">Open GitHub device sign-in</a>
                        <Button className="ml-3" type="button" variant="ghost" size="sm" onClick={cancelGitHubAccountLink}>Cancel</Button>
                      </div>}
                    </CardContent>
                  </Card>}
                  {!status?.connected && (
                    <div className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground">
                      Not connected yet. Link your GitHub account or use a personal access token.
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
                          {githubOAuthConfigured
                            ? "Use a personal access token if you need a specific repository permission set or account linking is unavailable."
                            : "Account linking is not configured in this build, so connect a personal access token."}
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
                <ExternalIntegrationDetail service={externalDetailService} onNavigate={onNavigate} />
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
                            title={!desktop ? "CrewBot Assistant is available in the CrewBot desktop app" : undefined}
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
                            CrewBot Assistant uses a configured provider and model for its replies. Set it up once, then adjust its appearance and review its details here.
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <Button onClick={() => void setupSpecialAgent()} disabled={specialSetupBusy}>
                            {specialSetupBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}
                            {specialSetupBusy ? "Setting up…" : "Set up CrewBot Assistant"}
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
                              Start a local screen session to share the latest changed frame. With desktop control enabled, CrewBot Assistant uses your normal cursor to click, double-click, drag, scroll, type, and press shortcuts in apps. Navigation and editing use the session grant; sensitive actions ask first. It does not read the OS accessibility tree or capture audio.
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
                                Screen control requires an active session grant. Local Access is a separate host-shell grant, enabled by default for CrewBot Assistant and switchable in its details; commands run as your signed-in account. CrewBot still asks before destructive or sensitive operations.
                              </CardDescription>
                            </CardHeader>
                          </Card>
                          <Card size="sm">
                            <CardHeader>
                              <CardTitle className="flex items-center gap-2"><Palette /> Profile and history</CardTitle>
                              <CardDescription>
                                CrewBot Assistant keeps a separate profile and local conversation history. Its provider and model are shown above.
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
                                  Enable only if CrewBot Assistant’s configured model accepts images. CrewBot uses that provider and model; screen sessions do not use a separate vendor.
                                </p>
                              </div>
                              <Switch
                                aria-label="Allow CrewBot Assistant's configured model to receive screen images"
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
                                  Allows CrewBot Assistant to run commands and read or write files with your desktop account’s permissions. It is enabled by default and can be turned off here. Ordinary local work runs without per-call prompts; destructive, sensitive, and external side effects still ask. Managed processes stop when CrewBot closes.
                                </p>
                              </div>
                              <Switch
                                aria-label="Allow CrewBot Assistant Local Access to run commands and access files"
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
                          <CardDescription>Choose a face color and shape. The preview updates immediately; save to use it throughout CrewBot, including CrewBot Assistant.</CardDescription>
                          </CardHeader>
                          <CardContent className="space-y-4">
                            {appearanceDraft && (
                              <AgentAvatarPicker
                                name={specialAgentDetail.name}
                                color={appearanceDraft.color}
                                avatarStyle={appearanceDraft.avatarStyle}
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
                                {appearanceSaved ? "Appearance saved." : "Changes are saved to the CrewBot Assistant profile."}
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
                    These CrewBot Assistant settings are no longer available.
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
