
export type Conversation = {
  id: string;
  title: string;
  model?: string | null;
  system_prompt?: string | null;
  workspace?: string | null;
  created_at: number;
  updated_at: number;
  message_count: number;
  meta?: string | null;
  is_team?: boolean;
  team_icon?: string | null;
  team_color?: string | null;
  last_reply?: string | null;
};

export type TeamChatSettings = {
  icon: string;
  color: string;
  instructions: string;
  roster_ids: string[];
  lead_agent_id?: string | null;
  chat_only_memory: boolean;
};

export type Message = {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  created_at: number;
  meta?: string | null;
};

export type MemoryEntry = {
  id: string;
  scope: "global" | "team_chat";
  conversation_id: string;
  conversation_title: string | null;
  content: string;
  updated_at: number;
};

export type TeamAssignmentAgent = {
  id: string;
  name: string;
  color: string;
  avatar_style?: string;
  model?: string;
};

export type MessageMeta = {
  display?: string;
  agent_avatar_style?: string;
  assigned_agents?: TeamAssignmentAgent[];
  assignment_skill_id?: string;
  response_time_ms?: number;
  tool_activities?: McpToolActivity[];
  memory_saved?: boolean;
  [key: string]: any;
};

export type ConversationAttachment = {
  id: string;
  conversation_id: string;
  message_id: string;
  name: string;
  size: number;
  mime_type: string;
  created_at: number;
  available: boolean;
};

export type Provider = {
  id: string;
  name: string;
  base_url: string;
  has_key: boolean;
  models: string[];
  auth_mode?: "api_key" | "chatgpt";
};

export type ChatGPTAccount = {
  connected: boolean;
  email: string | null;
  provider_id: string;
};

export type ChatGPTUsageWindow = {
  used_percent?: number | null;
  limit_window_seconds?: number | null;
  window_minutes?: number | null;
  reset_after_seconds?: number | null;
  reset_at?: number | null;
};

export type ChatGPTUsageRateLimit = {
  allowed?: boolean | null;
  limit_reached?: boolean | null;
  primary_window?: ChatGPTUsageWindow | null;
  secondary_window?: ChatGPTUsageWindow | null;
};

export type ChatGPTUsage = {
  connected: boolean;
  plan_type?: string | null;
  ordinary_usage_allowed?: boolean | null;
  rate_limit?: ChatGPTUsageRateLimit | null;
  credits?: Record<string, unknown> | null;
  spend_control?: Record<string, unknown> | null;
  additional_rate_limits?: Array<Record<string, unknown>> | null;
  rate_limit_reset_credits?: Record<string, unknown> | null;
  rate_limit_reached_type?: Record<string, unknown> | null;
  checked_at?: number;
};

export type ChatGPTOAuthAttempt = {
  id: string;
  url: string;
  timeout_seconds: number;
};

export type ProviderOAuthAttempt = {
  id: string;
  url: string;
  timeout_seconds: number;
};

export type ProviderOAuthStatus = {
  status: "pending" | "connected" | "failed" | "expired";
  message?: string;
};

export type GoogleOAuthHandoff = {
  status: "pending" | "completed" | "expired";
  verifier?: string;
  account?: Account;
};

export type Agent = {
  id: string;
  name: string;
  provider_id: string;
  provider_name?: string;
  model: string;
  system_prompt: string;
  temperature?: number | null;
  color: string;
  avatar_style: string;
  show_reasoning: boolean;
  supports_images?: boolean;
  megathread_desktop_control_enabled?: boolean;
  disabled_skill_ids?: string[];
  local_access_enabled?: boolean;
  is_special?: boolean;
};

export type Settings = {
  temperature: number;
  max_tokens: number;
  system_prompt: string;
  workspace: string;
  default_agent_id: string;
  memory_enabled: boolean;
  enter_to_send: boolean;
  mcp_approval_mode: McpApprovalMode;
  link_open_mode: LinkOpenMode;
};

export type AppInfo = {
  name: string;
  version: string;
  build_number: string;
};

export type UpdateStatus = {
  phase: "idle" | "checking" | "downloading" | "installing" | "up_to_date" | "available" | "ready" | "restarting" | "error" | string;
  current_version: string;
  current_build_number: string;
  latest_version: string | null;
  latest_build_number: string | null;
  release_url: string | null;
  message: string;
  restart_available: boolean;
};

export type CrewBotServerInfo = {
  instance_id: string;
  name: string;
  headless: boolean;
  public_url: string | null;
  account_id: string | null;
  app_version: string;
};

export type ConnectedCrewBotServer = {
  instance_id: string;
  name: string;
  public_url: string;
  app_version: string;
  last_seen_at: string;
};

export type McpApprovalMode = "full_access" | "manual" | "balanced";

export type LinkOpenMode = "external" | "in_app";

export type BrowserTabState = {
  open: boolean;
  url: string;
  title: string;
  loading: boolean;
  error: string;
  local_preview?: boolean;
};

export type BrowserPreview = {
  url: string;
  title: string;
  description: string;
  text: string;
};

export type ScreenCaptureCapabilities = {
  supported: boolean;
  headless: boolean;
  platform: string;
  system_picker: boolean;
  audio: false;
  desktop_control: boolean;
  max_session_seconds: number;
  max_frame_width: number;
  max_frame_height: number;
};

export type ScreenCaptureTarget = { id: string; title: string; kind: "window" | "display" };

export type ScreenCaptureSession = {
  id: string;
  conversation_id: string | null;
  agent_ids: string[];
  state: "starting" | "active" | "stopping" | "stopped" | "error";
  frame_sequence: number;
  last_frame_at_ms: number | null;
  error: string | null;
  started_at_ms: number;
  desktop_control_enabled: boolean;
  capture_bounds?: { x: number; y: number; width: number; height: number } | null;
};

export type ScreenCaptureFrame = {
  sequence: number;
  captured_at_ms: number;
  width: number;
  height: number;
  data_url: string;
};

export type LocalProcessStatus =
  | { state: "running" }
  | { state: "exited"; code: number | null; success: boolean }
  | { state: "stopped" }
  | { state: "failed"; message: string };

export type LocalProcess = {
  id: string;
  label: string;
  command: string;
  cwd: string;
  owner_agent_id: string | null;
  owner_agent_name: string | null;
  pid: number | null;
  status: LocalProcessStatus;
  started_at_ms: number;
  ended_at_ms: number | null;
  elapsed_ms: number;
  output_bytes: number;
};

export type LocalProcessOutput = LocalProcess & {
  output: string;
  offset: number;
  next_offset: number;
  retained_from_offset: number;
  total_output_bytes: number;
  dropped: boolean;
};

export type BrowserHandoffAction = "done" | "completed" | "skip" | "deny";

export type BrowserHandoffRequest = {
  handoff_id: string;
  call_id: string;
  tool_name: string;
  agent_name: string;
  agent_id?: string;
  message: string;
  preview: BrowserPreview;
  expires_in_seconds: number;
  expires_at_ms: number;
  action?: BrowserHandoffAction | "expired";
  note?: string;
};

export type McpApprovalRequest = {
  approval_id: string;
  call_id: string;
  tool_name: string;
  tool_description?: string;
  arguments: Record<string, unknown>;
  agent_name: string;
  agent_id?: string;
  approval_mode: McpApprovalMode;
  read_only: boolean;
  requires_second_approval?: boolean;
  first_approval_received?: boolean;
  task_approval_label?: string;
  danger_reason?: string;
  expires_in_seconds: number;
  expires_at_ms: number;
  conversation_id?: string;
  message_id?: string;
  message?: Message;
  status?: "pending" | "approved" | "denied" | "expired" | "cancelled";
  allow_for_task?: boolean;
};

export type McpToolActivity = {
  call_id: string;
  tool_name: string;
  status: "running" | "completed" | "denied" | "failed" | "blocked";
  approval: "manual" | "balanced_auto" | "full_access" | "not_exposed" | "user_handoff" | "task_scope";
  read_only: boolean;
  agent_id?: string;
  elapsed_ms?: number | null;
};

export type AppState = {
  providers: Provider[];
  agents: Agent[];
  settings: Settings;
  home: string;
  data_dir: string;
};

export type Attachment = { path: string; name?: string };

export type Account = {
  id: string;
  email: string;
  email_verified?: boolean;
  created_at: number;
  name?: string;
  image?: string | null;
  profile_sync_available?: boolean;
  auth_source?: "crewbot" | "neon";
  linked_providers?: string[];
};

export type CloudInfo = {
  configured: boolean;
  status: string;
  url: string | null;
  message: string;
};

export type IntegrationAccountProfile = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
  workspace_id?: string | null;
  workspace_name?: string | null;
};
export type IntegrationStatus = { connected: boolean; login: string | null; connection_method?: "oauth" | "token" | "none"; profile?: IntegrationAccountProfile | null };
export type ExternalIntegrationName = "notion" | "linear" | "slack" | "gitlab" | "jira" | "asana" | "todoist" | "render" | "cloudflare" | "vercel" | "gmail" | "google_calendar" | "google_drive" | "google_docs" | "google_sheets" | "google_slides" | "google_chat" | "google_tasks" | "google_people" | "hubspot";
export type ExternalIntegrationStatus = {
  connected: boolean;
  account: string | null;
  connection_method?: "oauth" | "token" | "none";
  profile?: IntegrationAccountProfile | null;
};
export type IntegrationOAuthClientConfig = {
  configured: boolean;
  client_id?: string;
  client_metadata_url?: string;
  redirect_uri?: string;
  managed?: boolean;
};
export type IntegrationOAuthAttempt = { id: string; url: string; timeout_seconds: number };
export type IntegrationOAuthAccount = { id: string; account: string; profile?: IntegrationAccountProfile | null };
export type IntegrationOAuthStatus = { status: "pending" | "connected" | "failed" | "expired"; message?: string | null };
export type ExternalIntegrationSearch = {
  results?: Array<{ id?: string; title?: string; url?: string; last_edited_time?: string }>;
  issues?: Array<{ identifier?: string; title?: string; description?: string; url?: string; priority?: number; state?: { name?: string }; assignee?: { name?: string }; team?: { name?: string } }>;
  gitlab_issues?: Array<{ id?: number; title?: string; web_url?: string; state?: string; references?: { full?: string }; author?: { name?: string } }>;
  messages?: Array<{ text?: string; permalink?: string; user_name?: string; channel?: { name?: string }; ts?: string }>;
  jira_issues?: Array<{ key?: string; summary?: string; description?: string; url?: string; status?: string; assignee?: string; project?: string; updated?: string }>;
  asana_tasks?: Array<{ gid?: string; name?: string; notes?: string; permalink_url?: string; due_on?: string; completed?: boolean; assignee?: string; projects?: string[] }>;
  todoist_tasks?: Array<{ id?: string; content?: string; description?: string; url?: string; priority?: number; due?: { date?: string; string?: string; datetime?: string } }>;
};
export type GitHubOAuthStatus = { configured: boolean; client_id: string };
export type GitHubDevice = { device_code: string; user_code: string; verification_uri: string; expires_in: number; interval?: number };
export type GitHubRepo = {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  description: string | null;
  url: string | null;
  default_branch: string | null;
  updated_at: string | null;
};

export type SkillSummary = {
  id: string;
  name: string;
  description: string;
  source: string;
  built_in: boolean;
  instructions: string;
  metadata: Record<string, string>;
  installed_at: number | null;
  markdown?: string;
  customized?: boolean;
};

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init?.headers || {}),
      },
    });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message.trim() : "";
    throw new Error(
      `CrewBot could not reach its local service for ${url}.${reason ? ` ${reason}` : " Check that CrewBot is still running, then retry."}`,
    );
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new Error(data?.error || `request failed (${res.status})`);
  return data as T;
}

export const api = {
  appInfo: () => jsonFetch<AppInfo>("/api/app-info"),
  updateStatus: () => jsonFetch<UpdateStatus>("/api/app/update"),
  checkForUpdates: () => jsonFetch<UpdateStatus>("/api/app/update", { method: "POST" }),
  restartForUpdate: () => jsonFetch<UpdateStatus>("/api/app/update/restart", { method: "POST" }),
  serverInfo: () => jsonFetch<CrewBotServerInfo>("/api/server/info"),
  dataApiToken: () => jsonFetch<{ token: string }>("/api/auth/token"),
  state: () => jsonFetch<AppState>("/api/state"),
  signup: (email: string, password: string, name: string, image: string) => jsonFetch<{ account: Account }>("/api/auth/sign-up", {
    method: "POST",
    body: JSON.stringify({ email, password, name, image }),
  }),
  login: (email: string, password: string) => jsonFetch<{ account: Account }>("/api/auth/sign-in", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  }),
  logout: () => jsonFetch<{ ok: boolean }>("/api/auth/sign-out", {
    method: "POST",
    body: JSON.stringify({}),
  }),
  beginGoogleOAuthHandoff: (state: string) =>
    jsonFetch<{ ok: boolean }>("/api/auth/google/handoff", {
      method: "POST",
      body: JSON.stringify({ state }),
    }),
  startGoogleOAuth: (state: string) =>
    jsonFetch<{ url: string }>("/api/auth/google/start", {
      method: "POST",
      body: JSON.stringify({ state }),
    }),
  startGoogleOAuthLink: (state: string) =>
    jsonFetch<{ url: string }>("/api/auth/google/link", {
      method: "POST",
      body: JSON.stringify({ state }),
    }),
  completeGoogleOAuthHandoff: (state: string, verifier: string) =>
    jsonFetch<{ ok: boolean }>("/api/auth/google/handoff/complete", {
      method: "POST",
      body: JSON.stringify({ state, verifier }),
    }),
  googleOAuthHandoff: (state: string) =>
    jsonFetch<GoogleOAuthHandoff>(`/api/auth/google/handoff/${encodeURIComponent(state)}`),
  cancelGoogleOAuthHandoff: (state: string) =>
    jsonFetch<{ ok: boolean }>(`/api/auth/google/handoff/${encodeURIComponent(state)}`, {
      method: "DELETE",
    }),
  updateProfile: (name: string, image: string) =>
    jsonFetch<{ account: Account }>("/api/auth/profile", {
      method: "POST",
      body: JSON.stringify({ name, image }),
    }),
  me: async () => {
    const result = await jsonFetch<{ account: Account | null }>("/api/auth/session");
    if (!result.account) throw new Error("sign in to continue");
    const cloud = await jsonFetch<CloudInfo>("/api/account/cloud");
    return {
      account: result.account,
      cloud,
    };
  },
  cloudStatus: () => jsonFetch<CloudInfo>("/api/account/cloud"),
  cloudSync: () =>
    jsonFetch<{ ok: boolean }>("/api/account/cloud/sync", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  githubStatus: () => jsonFetch<IntegrationStatus>("/api/integrations/github"),
  githubOAuthStatus: () => jsonFetch<GitHubOAuthStatus>("/api/integrations/github/oauth"),
  githubDeviceStart: () => jsonFetch<GitHubDevice>("/api/integrations/github/device"),
  githubDevicePoll: (device_code: string) => jsonFetch<{ status: string; login?: string; interval?: number }>("/api/integrations/github/device", { method: "POST", body: JSON.stringify({ device_code }) }),
  exchangeGitHubCode: (code: string) => jsonFetch<IntegrationStatus>("/api/integrations/github/oauth", {
    method: "POST", body: JSON.stringify({ code }),
  }),
  connectGitHub: (token: string) =>
    jsonFetch<IntegrationStatus>("/api/integrations/github", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  disconnectGitHub: () =>
    jsonFetch<{ connected: boolean }>("/api/integrations/github", { method: "DELETE" }),
  githubRepositories: () =>
    jsonFetch<{ repositories: GitHubRepo[] }>("/api/integrations/github/repos"),
  externalIntegrationStatus: (service: ExternalIntegrationName) =>
    jsonFetch<ExternalIntegrationStatus>(`/api/integrations/${service}`),
  connectExternalIntegration: (service: ExternalIntegrationName, token: string, details?: { email?: string; site?: string; workspace_gid?: string }) =>
    jsonFetch<ExternalIntegrationStatus>(`/api/integrations/${service}`, {
      method: "POST",
      body: JSON.stringify({ token, ...details }),
    }),
  disconnectExternalIntegration: (service: ExternalIntegrationName) =>
    jsonFetch<{ connected: boolean }>(`/api/integrations/${service}`, { method: "DELETE" }),
  startIntegrationOAuth: (service: ExternalIntegrationName, addAccount = false) =>
    jsonFetch<IntegrationOAuthAttempt>("/api/integrations/oauth", {
      method: "POST", body: JSON.stringify({ service, add_account: addAccount }),
    }),
  integrationOAuthAccounts: (service: ExternalIntegrationName) =>
    jsonFetch<{ accounts: IntegrationOAuthAccount[] }>(`/api/integrations/oauth/accounts/${encodeURIComponent(service)}`),
  disconnectIntegrationOAuthAccount: (service: ExternalIntegrationName, accountId: string) =>
    jsonFetch<{ connected: boolean }>(`/api/integrations/oauth/accounts/${encodeURIComponent(service)}/${encodeURIComponent(accountId)}`, { method: "DELETE" }),
  integrationOAuthClientConfig: (service: ExternalIntegrationName) =>
    jsonFetch<IntegrationOAuthClientConfig>(`/api/integrations/oauth/config/${encodeURIComponent(service)}`),
  saveIntegrationOAuthClientConfig: (service: ExternalIntegrationName, client_id: string, client_secret: string, client_metadata_url?: string) =>
    jsonFetch<IntegrationOAuthClientConfig>(`/api/integrations/oauth/config/${encodeURIComponent(service)}`, {
      method: "POST", body: JSON.stringify({ client_id, client_secret, client_metadata_url }),
    }),
  integrationOAuthStatus: (id: string) =>
    jsonFetch<IntegrationOAuthStatus>(`/api/integrations/oauth/${encodeURIComponent(id)}`),
  cancelIntegrationOAuth: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/integrations/oauth/${encodeURIComponent(id)}`, { method: "DELETE" }),
  searchExternalIntegration: (service: ExternalIntegrationName, query: string) =>
    jsonFetch<ExternalIntegrationSearch>(`/api/integrations/${service}/search`, {
      method: "POST",
      body: JSON.stringify({ query }),
    }),
  skills: () => jsonFetch<{ skills: SkillSummary[] }>("/api/skills"),
  installSkill: (payload: {
    name: string;
    description: string;
    instructions: string;
    source: string;
    metadata: Record<string, string>;
  }) => jsonFetch<{ skill: SkillSummary }>("/api/skills", {
    method: "POST",
    body: JSON.stringify(payload),
  }),
  removeSkill: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/skills/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  updateBuiltinSkill: (id: string, markdown: string) =>
    jsonFetch<{ skill: SkillSummary }>(`/api/skills/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ markdown }),
    }),
  saveSettings: (payload: Record<string, unknown>) =>
    jsonFetch<{ ok: boolean }>("/api/settings", { method: "POST", body: JSON.stringify(payload) }),
  listMemories: () => jsonFetch<{ memories: MemoryEntry[] }>("/api/memories"),
  updateMemory: (memory: Pick<MemoryEntry, "id" | "scope" | "conversation_id"> & { content: string }) =>
    jsonFetch<{ ok: boolean }>("/api/memories", { method: "PUT", body: JSON.stringify(memory) }),
  deleteMemory: (memory: Pick<MemoryEntry, "id" | "scope" | "conversation_id">) =>
    jsonFetch<{ ok: boolean }>("/api/memories", { method: "DELETE", body: JSON.stringify(memory) }),
  decideMcpApproval: (id: string, approved: boolean, allowForTask = false, confirmed = false) =>
    jsonFetch<{ ok: boolean; second_confirmation_required?: boolean }>(`/api/mcp/approvals/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ approved, allow_for_task: allowForTask, confirmed }),
    }),
  pendingMcpApprovals: () =>
    jsonFetch<{ requests: McpApprovalRequest[] }>("/api/mcp/approvals"),
  browserState: () => jsonFetch<{ tab: BrowserTabState }>("/api/browser/state"),
  openBrowser: (url: string) =>
    jsonFetch<{ tab: BrowserTabState }>("/api/browser/open", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  navigateBrowser: (url: string) =>
    jsonFetch<{ tab: BrowserTabState }>("/api/browser/navigate", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  layoutBrowser: (payload: { visible: boolean; x: number; y: number; width: number; height: number; focus?: boolean }) =>
    jsonFetch<{ ok: boolean }>("/api/browser/layout", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  browserHistory: (action: "back" | "forward" | "reload") =>
    jsonFetch<{ ok: boolean }>("/api/browser/history", {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  closeBrowser: () =>
    jsonFetch<{ ok: boolean }>("/api/browser/close", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  openBrowserExternal: (url: string) =>
    jsonFetch<{ ok: boolean }>("/api/browser/open-external", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  browserPreview: () => jsonFetch<{ preview: BrowserPreview }>("/api/browser/preview"),
  localProcesses: () => jsonFetch<{ processes: LocalProcess[] }>("/api/local-access/processes"),
  startLocalProcess: (payload: {
    command: string;
    cwd?: string;
    label?: string;
    owner_agent_id?: string;
  }) => jsonFetch<LocalProcess>("/api/local-access/processes", {
    method: "POST",
    body: JSON.stringify(payload),
  }),
  localProcessOutput: (id: string, offset = 0) =>
    jsonFetch<LocalProcessOutput>(
      `/api/local-access/processes/${encodeURIComponent(id)}?offset=${Math.max(0, offset)}`,
    ),
  sendLocalProcessInput: (id: string, text: string) =>
    jsonFetch<{ id: string; bytes_written: number }>(
      `/api/local-access/processes/${encodeURIComponent(id)}/input`,
      { method: "POST", body: JSON.stringify({ text }) },
    ),
  stopLocalProcess: (id: string, force = false) =>
    jsonFetch<LocalProcess>(
      `/api/local-access/processes/${encodeURIComponent(id)}/stop?force=${force ? "true" : "false"}`,
      { method: "POST" },
    ),
  stopAllLocalProcesses: () =>
    jsonFetch<{ stopped: number; processes: LocalProcess[] }>("/api/local-access/processes/stop-all", {
      method: "POST",
    }),
  pendingBrowserHandoffs: () =>
    jsonFetch<{ requests: BrowserHandoffRequest[] }>("/api/browser/handoffs"),
  decideBrowserHandoff: (id: string, action: BrowserHandoffAction, note: string) =>
    jsonFetch<{ ok: boolean }>(`/api/browser/handoffs/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ action, note }),
    }),

  providers: () => jsonFetch<{ providers: Provider[] }>("/api/providers"),
  chatGptAccount: () => jsonFetch<ChatGPTAccount>("/api/providers/chatgpt/status"),
  chatGptUsage: () => jsonFetch<ChatGPTUsage>("/api/providers/chatgpt/usage"),
  startChatGptOAuth: () => jsonFetch<ChatGPTOAuthAttempt>("/api/providers/chatgpt/oauth", { method: "POST" }),
  chatGptOAuthStatus: (id: string) =>
    jsonFetch<ProviderOAuthStatus>(`/api/providers/chatgpt/oauth/${encodeURIComponent(id)}`),
  cancelChatGptOAuth: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/providers/chatgpt/oauth/${encodeURIComponent(id)}`, { method: "DELETE" }),
  disconnectChatGpt: () => jsonFetch<{ connected: boolean }>("/api/providers/chatgpt", { method: "DELETE" }),
  startProviderOAuth: (payload: { provider_id?: string; name?: string }) =>
    jsonFetch<ProviderOAuthAttempt>("/api/providers/oauth", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  providerOAuthStatus: (id: string) =>
    jsonFetch<ProviderOAuthStatus>(`/api/providers/oauth/${encodeURIComponent(id)}`),
  cancelProviderOAuth: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/providers/oauth/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  createProvider: (payload: { name: string; base_url: string; api_key?: string }) =>
    jsonFetch<{ provider: Provider }>("/api/providers", { method: "POST", body: JSON.stringify(payload) }),
  updateProvider: (id: string, payload: Record<string, unknown>) =>
    jsonFetch<{ ok: boolean }>(`/api/providers/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteProvider: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/providers/${id}`, { method: "DELETE" }),
  providerModels: (id: string) =>
    jsonFetch<{ models: string[]; live: boolean; error?: string }>(`/api/providers/${id}/models`, {
      method: "POST",
    }),
  probeModels: (payload: { base_url: string; api_key?: string }) =>
    jsonFetch<{ models: string[]; live: boolean; error?: string }>("/api/providers/probe", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  agents: () => jsonFetch<{ agents: Agent[] }>("/api/agents"),
  screenCaptureCapabilities: () => jsonFetch<ScreenCaptureCapabilities>("/api/screen-capture/capabilities"),
  screenCaptureTargets: () => jsonFetch<{ targets: ScreenCaptureTarget[]; system_picker: boolean }>("/api/screen-capture/targets"),
  startScreenCaptureSession: (payload: { conversation_id?: string | null; agent_ids: string[]; target_id?: string | null; desktop_control_enabled?: boolean }) =>
    jsonFetch<{ session: ScreenCaptureSession }>("/api/screen-capture/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  screenCaptureSession: (id: string, afterFrameSequence?: number) =>
    jsonFetch<{ session: ScreenCaptureSession; frame: ScreenCaptureFrame | null }>(
      `/api/screen-capture/sessions/${encodeURIComponent(id)}${afterFrameSequence === undefined ? "" : `?after_frame_sequence=${afterFrameSequence}`}`,
    ),
  stopScreenCaptureSession: (id: string) =>
    jsonFetch<{ session: ScreenCaptureSession }>(`/api/screen-capture/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  ensureMegathreadAgent: () => jsonFetch<{ agent: Agent; provider_name: string }>("/api/megathread", {
    method: "POST",
    body: JSON.stringify({}),
  }),
  megathreadHistory: () => jsonFetch<{
    conversation_id: string | null;
    messages: { role: "user" | "assistant"; content: string }[];
  }>("/api/megathread/history"),
  createAgent: (payload: Record<string, unknown>) =>
    jsonFetch<{ agent: Agent }>("/api/agents", { method: "POST", body: JSON.stringify(payload) }),
  updateAgent: (id: string, payload: Record<string, unknown>) =>
    jsonFetch<{ ok: boolean }>(`/api/agents/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteAgent: (id: string) => jsonFetch<{ ok: boolean }>(`/api/agents/${id}`, { method: "DELETE" }),

  conversations: (q?: string) =>
    jsonFetch<{ conversations: Conversation[] }>(
      `/api/conversations${q ? `?q=${encodeURIComponent(q)}` : ""}`,
    ),
  conversation: (id: string) =>
    jsonFetch<{ conversation: Conversation; messages: Message[]; team_settings?: TeamChatSettings | null }>(`/api/conversations/${id}`),
  conversationAttachments: (id: string) =>
    jsonFetch<{ attachments: ConversationAttachment[] }>(`/api/conversations/${encodeURIComponent(id)}/attachments`),
  conversationAttachmentUrl: (id: string, attachmentId: string) =>
    `/api/conversations/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`,
  create: (payload: { title?: string; agent_id?: string; workspace?: string; direct_agent_chat?: boolean }) =>
    jsonFetch<{ conversation: Conversation }>("/api/conversations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (id: string, payload: Record<string, unknown>) =>
    jsonFetch<{ ok: boolean }>(`/api/conversations/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  remove: (id: string) => jsonFetch<{ ok: boolean }>(`/api/conversations/${id}`, { method: "DELETE" }),
  clearYarnChat: (id: string, keepSharedMemory: boolean) =>
    jsonFetch<{ ok: boolean; shared_memory_kept: boolean }>(`/api/conversations/${id}/clear`, {
      method: "POST",
      body: JSON.stringify({ keep_shared_memory: keepSharedMemory }),
    }),
  deleteMessage: (cid: string, mid: string) =>
    jsonFetch<{ ok: boolean }>(`/api/conversations/${cid}/messages/${mid}`, { method: "DELETE" }),

  listDir: (path?: string) =>
    jsonFetch<{
      path: string;
      parent: string | null;
      entries: { name: string; path: string; is_dir: boolean; size: number; hidden: boolean }[];
    }>(`/api/fs/list${path ? `?path=${encodeURIComponent(path)}` : ""}`),
  readFile: (path: string) =>
    jsonFetch<{ path: string; name: string; content: string; size: number; truncated: boolean }>(
      `/api/fs/read?path=${encodeURIComponent(path)}`,
    ),
  home: () => jsonFetch<{ home: string; data_dir: string; cwd: string }>("/api/fs/home"),
};

export type StreamEvent = {
  type: string;
  assigned_agents?: TeamAssignmentAgent[];
  agent?: TeamAssignmentAgent;
  [key: string]: any;
};

/** POST a payload and parse the SSE frames into events. */
export async function postStream(
  url: string,
  payload: Record<string, unknown>,
  onEvent: (ev: StreamEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = `request failed (${res.status})`;
    try {
      const j = await res.json();
      if (j?.error) msg = j.error;
    } catch {}
    onEvent({ type: "error", message: msg });
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let sawDone = false;
  const dispatchFrame = (frame: string) => {
    for (const line of frame.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      try {
        const event = JSON.parse(raw) as StreamEvent;
        if (event.type === "done") sawDone = true;
        onEvent(event);
      } catch {
        // Ignore comments and malformed keepalive frames, but preserve the
        // transport error below when a final reply event never arrives.
      }
    }
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, idx).replace(/\r$/, "");
      buf = buf.slice(idx + 2);
      dispatchFrame(frame);
    }
  }
  buf += decoder.decode();
  if (buf.trim()) dispatchFrame(buf);
  if (!signal?.aborted && !sawDone) {
    onEvent({ type: "error", message: "The response stream ended before CrewBot received a complete reply." });
  }
}

export const streamChat = (
  payload: Record<string, unknown>,
  onEvent: (ev: StreamEvent) => void,
  signal?: AbortSignal,
) => postStream("/api/chat", payload, onEvent, signal);

export const streamTeam = (
  payload: Record<string, unknown>,
  onEvent: (ev: StreamEvent) => void,
  signal?: AbortSignal,
) => postStream("/api/team-chat", payload, onEvent, signal);

export type MegathreadChatPayload = {
  conversation_id?: string | null;
  content: string;
  image?: string;
  screen_session_id?: string;
};

export const streamMegathread = (
  payload: MegathreadChatPayload,
  onEvent: (ev: StreamEvent) => void,
  signal?: AbortSignal,
) => postStream("/api/megathread/chat", payload, onEvent, signal);
