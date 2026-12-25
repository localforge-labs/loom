import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  Check,
  Clock3,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Unplug,
} from "@/components/ui/icons";
import { Agent, api, AppState, Provider } from "../api";
import AgentIdentity from "./AgentIdentity";
import AgentAvatar from "./AgentAvatar";
import AgentAvatarPicker from "./AgentAvatarPicker";
import {
  DEFAULT_AGENT_AVATAR_STYLE,
  DEFAULT_AGENT_FACE_COLOR,
  normalizeFaceColor,
} from "./agentAvatars";
import DirectoryItemCard from "./DirectoryItemCard";
import ConfirmationDialog from "./ConfirmationDialog";

type ProviderPreset = {
  id: string;
  name: string;
  baseUrl: string;
  mark: string;
  color: string;
  icon?: string;
  invertOnDark?: boolean;
};

const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", mark: "O", color: "#10a37f", icon: "openai" },
  { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com/v1", mark: "A", color: "#d97757", icon: "anthropic" },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", mark: "G", color: "#4285f4", icon: "gemini" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", mark: "R", color: "#6c5ce7", icon: "openrouter" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", mark: "G", color: "#f55036", icon: "groq" },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/openai/v1", mark: "M", color: "#f2a900", icon: "mistral" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com", mark: "D", color: "#4d6bfe", icon: "deepseek" },
  { id: "together", name: "Together AI", baseUrl: "https://api.together.xyz/v1", mark: "T", color: "#1686e8", icon: "together" },
  { id: "fireworks", name: "Fireworks AI", baseUrl: "https://api.fireworks.ai/inference/v1", mark: "F", color: "#f26b3a", icon: "fireworks" },
  { id: "cerebras", name: "Cerebras", baseUrl: "https://api.cerebras.ai/v1", mark: "C", color: "#f15a24", icon: "cerebras" },
  { id: "xai", name: "xAI", baseUrl: "https://api.x.ai/v1", mark: "x", color: "#111827", icon: "x", invertOnDark: true },
  { id: "ollama", name: "Ollama", baseUrl: "http://127.0.0.1:11434/v1", mark: "O", color: "#222222", icon: "ollama", invertOnDark: true },
  { id: "lm-studio", name: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1", mark: "LM", color: "#626873", icon: "lmstudio", invertOnDark: true },
  { id: "perplexity", name: "Perplexity", baseUrl: "https://api.perplexity.ai", mark: "P", color: "#20808d", icon: "perplexity" },
];

type Mode =
  | { kind: "list" }
  | { kind: "provider-catalog" }
  | { kind: "openai-detail" }
  | { kind: "provider-detail"; id: string }
  | { kind: "agent-detail"; id: string }
  | { kind: "provider"; id?: string; presetId?: string }
  | { kind: "agent"; id?: string };

export default function ProvidersPage({
  state,
  onRefresh,
  onOpenAgent,
  routeHash,
  onNavigate,
  onPageTitleChange,
  createYarnRequested = false,
  onCreateYarnRequestHandled,
}: {
  state: AppState | null;
  onRefresh: () => Promise<void>;
  onOpenAgent: (agent: Agent) => void;
  routeHash: string;
  onNavigate: (path: string) => void;
  onPageTitleChange: (title: string) => void;
  createYarnRequested?: boolean;
  onCreateYarnRequestHandled: () => void;
}) {
  const lastCreateYarnRequest = useRef(false);
  const activeTab: "providers" | "agents" = routeHash === "#/agents" || routeHash === "#/yarns" ? "agents" : "providers";
  const [mode, setMode] = useState<Mode>(() =>
    createYarnRequested ? { kind: "agent" } : { kind: "list" },
  );

  useEffect(() => {
    if (createYarnRequested && !lastCreateYarnRequest.current) {
      setMode({ kind: "agent" });
      onCreateYarnRequestHandled();
    }
    lastCreateYarnRequest.current = createYarnRequested;
  }, [createYarnRequested, onCreateYarnRequestHandled]);

  useEffect(() => {
    const title = mode.kind === "list"
      ? activeTab === "agents" ? "Agents" : "Providers"
      : mode.kind === "provider-catalog"
        ? "Add provider"
        : mode.kind === "openai-detail"
          ? "OpenAI"
          : mode.kind === "provider-detail"
            ? state?.providers.find((provider) => provider.id === mode.id)?.name || "Provider details"
            : mode.kind === "agent-detail"
              ? state?.agents.find((agent) => agent.id === mode.id)?.name || "Agent details"
              : mode.kind === "provider"
                ? mode.id ? "Edit provider" : "Add provider"
                : mode.id ? "Edit Agent" : "Add Agent";
    onPageTitleChange(title);
  }, [activeTab, mode, onPageTitleChange, state]);

  if (!state) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="animate-spin" /> Loading…
      </div>
    );
  }

  const openAiPreset = PROVIDER_PRESETS.find((preset) => preset.id === "openai")!;
  const openAiApiProvider = state.providers.find((provider) =>
    provider.auth_mode !== "chatgpt" && matchesPreset(provider, openAiPreset));
  const codexProvider = state.providers.find((provider) => provider.auth_mode === "chatgpt");
  const otherProviders = state.providers.filter((provider) =>
    provider.auth_mode !== "chatgpt" && !matchesPreset(provider, openAiPreset));

  return (
    <div className="flex h-full min-h-0 flex-col">
      {mode.kind === "list" && (
        <div className="crewbot-workspace-tabs-wrap">
          <div className="crewbot-workspace-tabs" role="tablist" aria-label="Providers and agents">
            <button
              type="button"
              role="tab"
              id="providers-tab"
              aria-selected={activeTab === "providers"}
              aria-controls="providers-panel"
              onClick={() => onNavigate("#/providers")}
              className={`crewbot-workspace-tab ${activeTab === "providers" ? "is-selected" : ""}`}
            >
              Providers
            </button>
            <button
              type="button"
              role="tab"
              id="agents-tab"
              aria-selected={activeTab === "agents"}
              aria-controls="agents-panel"
              onClick={() => onNavigate("#/agents")}
              className={`crewbot-workspace-tab ${activeTab === "agents" ? "is-selected" : ""}`}
            >
              Agents
            </button>
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1040px] space-y-6 px-6 py-7">
          {mode.kind === "list" && (
            <ListView
              state={state}
              onEdit={setMode}
              onOpenAgent={onOpenAgent}
              activeTab={activeTab}
            />
          )}
          {mode.kind === "provider-catalog" && (
            <ProviderCatalog
              providers={otherProviders}
              openAiItem={(
                <OpenAiProviderItem
                  apiProvider={openAiApiProvider}
                  codexProvider={codexProvider}
                  onOpen={() => setMode({ kind: "openai-detail" })}
                />
              )}
              onSelect={(presetId, configuredProvider) =>
                setMode(configuredProvider
                  ? { kind: "provider-detail", id: configuredProvider.id }
                  : { kind: "provider", presetId })
              }
              onCustom={() => setMode({ kind: "provider" })}
              onCancel={() => setMode({ kind: "list" })}
            />
          )}
          {mode.kind === "provider" && (
            <ProviderForm
              provider={state.providers.find((p) => p.id === mode.id)}
              preset={PROVIDER_PRESETS.find((item) => item.id === mode.presetId)}
              backLabel={mode.id ? "Provider details" : "Available providers"}
              onDone={async () => {
                await onRefresh();
                const editedProvider = state.providers.find((p) => p.id === mode.id);
                setMode(mode.id && editedProvider && matchesPreset(editedProvider, openAiPreset)
                  ? { kind: "openai-detail" }
                  : mode.id ? { kind: "provider-detail", id: mode.id } : { kind: "list" });
              }}
              onCancel={() => {
                const editedProvider = state.providers.find((p) => p.id === mode.id);
                setMode(mode.id && editedProvider && matchesPreset(editedProvider, openAiPreset)
                  ? { kind: "openai-detail" }
                  : mode.id ? { kind: "provider-detail", id: mode.id } : { kind: "provider-catalog" });
              }}
            />
          )}
          {mode.kind === "agent" && (
            <AgentForm
              agent={state.agents.find((a) => a.id === mode.id)}
              megathreadOnly={mode.id === "crewbot-megathread"}
              providers={state.providers}
              defaultProvider={state.providers[0]?.id}
              backLabel={mode.id ? "Agent details" : "Agents"}
              onDone={async () => {
                await onRefresh();
                setMode(mode.id ? { kind: "agent-detail", id: mode.id } : { kind: "list" });
              }}
              onCancel={() => setMode(mode.id ? { kind: "agent-detail", id: mode.id } : { kind: "list" })}
            />
          )}
          {mode.kind === "openai-detail" && (
            <OpenAiProviderDetail
              apiProvider={openAiApiProvider}
              agents={state.agents.filter((agent) =>
                agent.provider_id === openAiApiProvider?.id || agent.provider_id === codexProvider?.id)}
              onBack={() => setMode({ kind: "list" })}
              onRefresh={onRefresh}
              onOpenAgent={onOpenAgent}
            />
          )}
          {mode.kind === "provider-detail" && (() => {
            const provider = state.providers.find((item) => item.id === mode.id);
            if (!provider) return null;
            return (
              <ProviderDetail
                provider={provider}
                agents={state.agents.filter((agent) => agent.provider_id === provider.id)}
                onBack={() => setMode({ kind: "list" })}
                onEdit={() => setMode({ kind: "provider", id: provider.id })}
                onRefresh={onRefresh}
                onDelete={async () => {
                  await api.deleteProvider(provider.id);
                  setMode({ kind: "list" });
                  await onRefresh();
                }}
                onDisconnect={provider.auth_mode === "chatgpt" ? async () => {
                  await api.disconnectChatGpt();
                  setMode({ kind: "list" });
                  await onRefresh();
                } : undefined}
                onOpenAgent={onOpenAgent}
              />
            );
          })()}
          {mode.kind === "agent-detail" && (() => {
            const agent = state.agents.find((item) => item.id === mode.id);
            if (!agent) return null;
            return (
              <AgentDetail
                agent={agent}
                provider={state.providers.find((provider) => provider.id === agent.provider_id)}
                onBack={() => setMode({ kind: "list" })}
                onEdit={() => setMode({ kind: "agent", id: agent.id })}
                onOpenAgent={() => onOpenAgent(agent)}
                onDelete={async () => {
                  await api.deleteAgent(agent.id);
                  setMode({ kind: "list" });
                  await onRefresh();
                }}
              />
            );
          })()}
        </div>
      </div>
    </div>
  );
}

function ChatGPTPlanCard({ onRefresh }: {
  onRefresh: () => Promise<void>;
}) {
  const [account, setAccount] = useState<{ connected: boolean; email: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const attemptIdRef = useRef("");
  const stoppedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void api.chatGptAccount().then((value) => {
      if (alive) setAccount(value);
    }).catch((cause) => {
      if (alive) setError(getErrorMessage(cause) || "Could not read the ChatGPT connection status.");
    });
    return () => {
      alive = false;
      stoppedRef.current = true;
      const id = attemptIdRef.current;
      attemptIdRef.current = "";
      if (id) void api.cancelChatGptOAuth(id).catch(() => undefined);
    };
  }, []);

  const connect = async () => {
    let phase = "starting the local OpenAI sign-in request";
    setBusy(true);
    setError("");
    setMessage("Opening ChatGPT sign-in…");
    stoppedRef.current = false;
    try {
      const attempt = await api.startChatGptOAuth();
      attemptIdRef.current = attempt.id;
      phase = "opening OpenAI sign-in in your default browser";
      await invoke("open_external_url", { url: attempt.url });
      setMessage("Finish sign-in in your browser. CrewBot will update when it completes.");
      phase = "waiting for the browser sign-in to finish";
      const deadline = Date.now() + attempt.timeout_seconds * 1000;
      while (!stoppedRef.current && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        if (stoppedRef.current) return;
        phase = "checking the local sign-in status";
        const result = await api.chatGptOAuthStatus(attempt.id);
        if (result.status === "connected") {
          attemptIdRef.current = "";
          const connectedAccount = await api.chatGptAccount();
          setAccount(connectedAccount);
          phase = "loading available OpenAI models";
          const models = await api.providerModels(connectedAccount.provider_id);
          setMessage(models.live
            ? `ChatGPT plan connected. CrewBot found ${models.models.length} available models.`
            : `ChatGPT plan connected. Refresh models to retry: ${models.error || "the model list was unavailable"}`);
          await onRefresh();
          return;
        }
        if (result.status === "failed" || result.status === "expired") {
          throw new Error(result.message || "ChatGPT sign-in did not complete.");
        }
      }
      if (!stoppedRef.current) throw new Error("ChatGPT sign-in timed out. Start again to reconnect.");
    } catch (cause) {
      if (!stoppedRef.current) {
        const reason = getErrorMessage(cause);
        const localServiceFailure = /could not reach its local service|load failed/i.test(reason);
        setError(localServiceFailure && phase === "starting the local OpenAI sign-in request"
          ? "CrewBot could not reach its local sign-in service. Restart CrewBot and try again."
          : reason === "Load failed"
          ? `CrewBot could not complete the sign-in while ${phase}. Check that CrewBot is running and that your default browser can open the OpenAI sign-in page, then retry.`
          : reason
            ? `Could not connect OpenAI while ${phase}: ${reason}`
            : `Could not connect OpenAI while ${phase}.`);
        setMessage("");
      }
    } finally {
      const id = attemptIdRef.current;
      attemptIdRef.current = "";
      if (id) void api.cancelChatGptOAuth(id).catch(() => undefined);
      if (!stoppedRef.current) setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.disconnectChatGpt();
      setAccount({ connected: false, email: null });
      await onRefresh();
      setDisconnectOpen(false);
    } catch (cause) {
      setError(getErrorMessage(cause) || "Could not disconnect the ChatGPT plan.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted">
              <ProviderMark baseUrl="https://api.openai.com/v1" />
            </div>
            <div>
              <h3 className="font-medium">ChatGPT plan</h3>
              <p className="mt-1 text-sm text-muted-foreground">Connect your ChatGPT plan to use its supported models in CrewBot.</p>
            </div>
          </div>
          {account?.connected ? (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setDisconnectOpen(true)}>
              {busy ? <Loader2 className="animate-spin" /> : <Unplug />} Disconnect
            </Button>
          ) : (
            <Button size="sm" disabled={!isTauri() || busy} onClick={() => void connect()}>
              {busy ? <Loader2 className="animate-spin" /> : <ExternalLink />} Connect ChatGPT
            </Button>
          )}
        </div>
        <div className="space-y-1 text-sm">
          {account?.email && <p className="text-muted-foreground">Connected as {account.email}</p>}
          {account?.connected && <Badge variant="secondary"><Check /> Plan connected</Badge>}
          {message && <p role="status" className="text-muted-foreground">{message}</p>}
          {error && <p role="alert" className="text-destructive">{error}</p>}
        </div>
      </CardContent>
      {disconnectOpen && (
        <ConfirmationDialog
          title="Disconnect ChatGPT plan?"
          description="CrewBot will remove the saved plan authorization on this computer. Agents using this provider will stop connecting until you sign in again."
          confirmLabel="Disconnect"
          busy={busy}
          error={error}
          onCancel={() => setDisconnectOpen(false)}
          onConfirm={() => void disconnect()}
        />
      )}
    </Card>
  );
}

function OpenAiProviderItem({
  apiProvider,
  codexProvider,
  onOpen,
}: {
  apiProvider?: Provider;
  codexProvider?: Provider;
  onOpen: () => void;
}) {
  return (
    <DirectoryItemCard
      title="OpenAI"
      description="Configure API access or connect your ChatGPT plan"
      icon={<ProviderMark baseUrl="https://api.openai.com/v1" />}
      badges={(
        <div className="flex flex-wrap gap-1.5">
          {apiProvider?.has_key && <Badge variant="secondary"><Check /> API key</Badge>}
          {codexProvider && <Badge variant="secondary"><Check /> Plan connected</Badge>}
        </div>
      )}
      onOpen={onOpen}
      ariaLabel="Open OpenAI settings"
      variant="ghost"
    />
  );
}

function OpenAiApiConnection({
  provider,
  onRefresh,
}: {
  provider?: Provider;
  onRefresh: () => Promise<void>;
}) {
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const test = async () => {
    setTesting(true);
    setError("");
    setStatus("");
    try {
      const result = provider && !apiKey.trim()
        ? await api.providerModels(provider.id)
        : await api.probeModels({
          base_url: provider?.base_url || "https://api.openai.com/v1",
          api_key: apiKey.trim() || undefined,
        });
      setStatus(result.live ? `Connected. ${result.models.length} models found.` : result.error || "No model response was returned.");
    } catch (cause) {
      setError(getErrorMessage(cause) || "Could not test the OpenAI API key.");
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!provider && !apiKey.trim()) {
      setError("Enter an API key to connect OpenAI API access.");
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (provider) {
        await api.updateProvider(provider.id, {
          name: provider.name,
          base_url: provider.base_url,
          api_key: apiKey.trim() || undefined,
        });
      } else {
        await api.createProvider({ name: "OpenAI", base_url: "https://api.openai.com/v1", api_key: apiKey.trim() });
      }
      setApiKey("");
      setStatus("OpenAI API access saved on this computer.");
      await onRefresh();
    } catch (cause) {
      setError(getErrorMessage(cause) || "Could not save OpenAI API access.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted"><KeyRound /></div>
            <div>
              <h3 className="font-medium">OpenAI API</h3>
              <p className="mt-1 text-sm text-muted-foreground">Use API platform billing with an API key.</p>
            </div>
          </div>
          <Badge variant={provider?.has_key ? "secondary" : "outline"}>
            {provider?.has_key ? "Key saved" : "Not connected"}
          </Badge>
        </div>
        <div className="space-y-2">
          <Label htmlFor="openai-api-key">API key</Label>
          <Input
            id="openai-api-key"
            type="password"
            autoComplete="new-password"
            placeholder={provider?.has_key ? "Enter a new key to replace the saved key" : "sk-…"}
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") void save(); }}
          />
          <p className="text-xs text-muted-foreground">The key stays in CrewBot’s local configuration. ChatGPT plan access is managed separately below.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void save()} disabled={busy || testing}>
            {busy ? <Loader2 className="animate-spin" /> : <KeyRound />} {provider?.has_key ? "Update API key" : "Save API key"}
          </Button>
          <Button variant="outline" onClick={() => void test()} disabled={testing || busy || (!provider && !apiKey.trim())}>
            {testing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Test connection
          </Button>
        </div>
        {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}

function OpenAiProviderDetail({
  apiProvider,
  agents,
  onBack,
  onRefresh,
  onOpenAgent,
}: {
  apiProvider?: Provider;
  agents: Agent[];
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenAgent: (agent: Agent) => void;
}) {
  return (
    <section className="space-y-5" aria-labelledby="openai-detail-heading">
      <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft /> Providers</Button>
      <div className="flex items-center gap-3">
        <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-muted"><ProviderMark baseUrl="https://api.openai.com/v1" /></div>
        <div>
          <h2 id="openai-detail-heading" className="text-xl font-semibold tracking-tight">OpenAI</h2>
          <p className="mt-1 text-sm text-muted-foreground">Choose API access or use plan-supported models with your ChatGPT account.</p>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <OpenAiApiConnection provider={apiProvider} onRefresh={onRefresh} />
        <ChatGPTPlanCard onRefresh={onRefresh} />
      </div>
      {agents.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-medium">Agents using OpenAI</h3>
          <div className="flex flex-wrap gap-2">
            {agents.map((agent) => (
              <AgentIdentity key={agent.id} agent={agent} onOpenAgent={onOpenAgent} variant="chip" />
            ))}
          </div>
        </section>
      )}
    </section>
  );
}

function ListView({
  state,
  onEdit,
  onOpenAgent,
  activeTab,
}: {
  state: AppState;
  onEdit: (m: Mode) => void;
  onOpenAgent: (agent: Agent) => void;
  activeTab: "providers" | "agents";
}) {
  const agentsByProvider = useMemo(() => {
    const map: Record<string, Agent[]> = {};
    for (const a of state.agents) (map[a.provider_id] ||= []).push(a);
    return map;
  }, [state.agents]);

  const otherProviders = state.providers.filter((provider) =>
    provider.auth_mode !== "chatgpt" && !matchesPreset(provider, PROVIDER_PRESETS.find((preset) => preset.id === "openai")!));
  const openAiApiProvider = state.providers.find((provider) =>
    provider.auth_mode !== "chatgpt" && matchesPreset(provider, PROVIDER_PRESETS.find((preset) => preset.id === "openai")!));
  const codexProvider = state.providers.find((provider) => provider.auth_mode === "chatgpt");
  const connectedProviders = otherProviders.filter((provider) => provider.has_key);
  const providersNeedingKey = otherProviders.filter((provider) => !provider.has_key);

  const renderProviderCard = (provider: Provider, connected: boolean) => (
    <DirectoryItemCard
      key={provider.id}
      title={provider.name}
      description={provider.base_url}
      icon={<ProviderMark baseUrl={provider.base_url} />}
      badges={connected
        ? <Badge variant="secondary"><Check /> {provider.auth_mode === "chatgpt" ? "Plan connected" : "Key saved"}</Badge>
        : <Badge variant="outline">Needs API key</Badge>}
      onOpen={() => onEdit({ kind: "provider-detail", id: provider.id })}
      ariaLabel={`Open details for ${provider.name}`}
      variant="ghost"
      footer={agentsByProvider[provider.id]?.length ? (
        <div className="flex flex-wrap gap-1.5">
          {agentsByProvider[provider.id].map((agent) => (
            <AgentIdentity
              key={agent.id}
              agent={agent}
              onOpenAgent={onOpenAgent}
              variant="chip"
            />
          ))}
        </div>
      ) : null}
    />
  );

  return (
    <>
      {activeTab === "providers" && (
        <div id="providers-panel" role="tabpanel" aria-labelledby="providers-tab" className="space-y-6">
          <ProviderCatalog
            providers={otherProviders}
            openAiItem={(
              <OpenAiProviderItem
                apiProvider={openAiApiProvider}
                codexProvider={codexProvider}
                onOpen={() => onEdit({ kind: "openai-detail" })}
              />
            )}
            onSelect={(presetId, configuredProvider) =>
              onEdit(configuredProvider
                ? { kind: "provider-detail", id: configuredProvider.id }
                : { kind: "provider", presetId })
            }
            onCustom={() => onEdit({ kind: "provider" })}
          />
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-medium">Connected providers</h2>
                <p className="mt-1 text-sm text-muted-foreground">Providers with an API key saved in CrewBot.</p>
              </div>
            </div>
            {connectedProviders.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {connectedProviders.map((provider) => renderProviderCard(provider, true))}
              </div>
            ) : (
              <Empty className="border border-border">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Server /></EmptyMedia>
                  <EmptyTitle>No connected providers</EmptyTitle>
                  <EmptyDescription>Add a provider and save its API key to connect it.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </section>
          {providersNeedingKey.length > 0 && (
            <section className="space-y-3">
              <div>
                <h2 className="text-lg font-medium">Needs setup</h2>
                <p className="mt-1 text-sm text-muted-foreground">Add an API key before using these endpoints.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {providersNeedingKey.map((provider) => renderProviderCard(provider, false))}
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === "agents" && (
        <section id="agents-panel" role="tabpanel" aria-labelledby="agents-tab" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">Agents</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              An Agent pairs a name with a model and instructions. Chat with one Agent, or bring up to four together as a team.
            </p>
          </div>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => onEdit({ kind: "agent" })}
            disabled={state.providers.length === 0}
            title={state.providers.length === 0 ? "Add a provider first" : "Add Agent"}
            aria-label="Add Agent"
          >
            <Plus />
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {state.agents.length === 0 && (
            <Empty className="border border-border sm:col-span-2">
              <EmptyHeader>
                <EmptyMedia variant="icon"><AgentAvatar name="Agent" size={20} /></EmptyMedia>
                <EmptyTitle>No Agents yet</EmptyTitle>
                <EmptyDescription>Add a provider first, then create an Agent.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {state.agents.map((a) => {
            const model = a.model.replace(/^[^/]+\//, "");
            return (
              <DirectoryItemCard
                key={a.id}
                title={a.name}
                description={a.system_prompt || "No system prompt"}
                icon={(
                  <AgentAvatar
                    name={a.name}
                    color={a.color}
                    avatarStyle={a.avatar_style}
                    size={38}
                  />
                )}
                badges={(
                  <div className="flex flex-wrap gap-1.5">
                    {a.is_special && <Badge variant="secondary">Reserved</Badge>}
                    {model && <Badge variant="outline" className="max-w-[120px] truncate">{model}</Badge>}
                  </div>
                )}
                onOpen={() => onEdit({ kind: "agent-detail", id: a.id })}
                ariaLabel={`Open details for ${a.name}`}
                variant="ghost"
              />
            );
          })}
        </div>
        </section>
      )}
    </>
  );
}

function ProviderCatalog({
  providers,
  openAiItem,
  onSelect,
  onCustom,
  onCancel,
}: {
  providers: Provider[];
  openAiItem: ReactNode;
  onSelect: (presetId: string, configuredProvider?: Provider) => void;
  onCustom: () => void;
  onCancel?: () => void;
}) {
  return (
    <section className="space-y-3">
      {onCancel && (
        <Button variant="ghost" size="sm" onClick={onCancel}>
          <ArrowLeft /> Providers
        </Button>
      )}
      <div>
        <h2 className="text-lg font-medium">Available providers</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose a provider to prefill its API address, or add a compatible endpoint of your own.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {openAiItem}
        {PROVIDER_PRESETS.filter((preset) => preset.id !== "openai").map((preset) => {
          const installed = providers.find((provider) => matchesPreset(provider, preset));
          return (
            <DirectoryItemCard
              key={preset.id}
              title={preset.name}
              description={installed ? `${installed.name} is already configured` : "Use the preconfigured API address"}
              badges={installed ? <Badge variant="secondary">Installed</Badge> : undefined}
              icon={<ProviderMark baseUrl={preset.baseUrl} />}
              onOpen={() => onSelect(preset.id, installed)}
              ariaLabel={installed ? `Open details for ${preset.name} provider` : `Set up ${preset.name}`}
              variant="ghost"
            />
          );
        })}
        <DirectoryItemCard
          title="Custom provider"
          description="Enter a name and API address"
          icon={<Server />}
          onOpen={onCustom}
          ariaLabel="Set up a custom provider"
          variant="ghost"
        />
      </div>
    </section>
  );
}

function ProviderMark({ baseUrl }: { baseUrl: string }) {
  const preset = PROVIDER_PRESETS.find((item) => canonicalUrl(item.baseUrl) === canonicalUrl(baseUrl));

  if (!preset) return <Server />;
  return (
    <span
      aria-hidden="true"
      className="provider-mark grid size-7 place-items-center rounded-lg text-xs font-semibold leading-none"
      data-invert-on-dark={preset.invertOnDark ? "true" : undefined}
      style={{
        color: preset.color,
        backgroundColor: `color-mix(in srgb, ${preset.color} 12%, var(--background))`,
      }}
    >
      {preset.icon ? (
        <span
          className="size-5"
          style={{
            backgroundColor: "currentColor",
            maskImage: `url(/provider-icons/${preset.icon}.svg)`,
            maskPosition: "center",
            maskRepeat: "no-repeat",
            maskSize: "contain",
            WebkitMaskImage: `url(/provider-icons/${preset.icon}.svg)`,
            WebkitMaskPosition: "center",
            WebkitMaskRepeat: "no-repeat",
            WebkitMaskSize: "contain",
          }}
        />
      ) : (
        preset.mark
      )}
    </span>
  );
}

function canonicalUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.protocol.toLowerCase()}//${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return value.trim().replace(/\/+$/, "").toLowerCase();
  }
}

function matchesPreset(provider: Provider, preset: ProviderPreset): boolean {
  return canonicalUrl(provider.base_url) === canonicalUrl(preset.baseUrl);
}

function supportsHostedSignIn(value: string): boolean {
  return canonicalUrl(value) === canonicalUrl("https://openrouter.ai/api/v1");
}

function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function getErrorMessage(error: unknown): string {
  if (typeof error === "string") return error.trim();
  if (error instanceof Error) return error.message.trim();
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message.trim();
  }
  return "";
}

function ProviderDetail({
  provider,
  agents,
  onBack,
  onEdit,
  onRefresh,
  onDelete,
  onDisconnect,
  onOpenAgent,
}: {
  provider: Provider;
  agents: Agent[];
  onBack: () => void;
  onEdit: () => void;
  onRefresh: () => Promise<void>;
  onDelete: () => Promise<void>;
  onDisconnect?: () => Promise<void>;
  onOpenAgent: (agent: Agent) => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState("");

  const refreshModels = async () => {
    setRefreshing(true);
    setRefreshNote("");
    setRefreshError("");
    try {
      const result = await api.providerModels(provider.id);
      await onRefresh();
      setRefreshNote(result.live ? `Found ${result.models.length} models.` : result.error || "The provider did not return a model list.");
    } catch (error) {
      setRefreshError(getErrorMessage(error) || "Could not refresh this provider's model list.");
    } finally {
      setRefreshing(false);
    }
  };

  const deleteProvider = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await onDelete();
    } catch (error) {
      setDeleteError(getErrorMessage(error) || "Could not delete this provider. Try again.");
      setDeleting(false);
    }
  };

  return (
    <>
      <section className="space-y-5" aria-labelledby="provider-detail-heading">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> Providers
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-muted">
              <ProviderMark baseUrl={provider.base_url} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="provider-detail-heading" className="text-xl font-semibold tracking-tight">{provider.name}</h2>
                <Badge variant={provider.has_key ? "secondary" : "outline"}>
                  {provider.auth_mode === "chatgpt" ? "Plan connected" : provider.has_key ? "Key saved" : "Needs API key"}
                </Badge>
              </div>
              <p className="mt-1 break-all text-sm text-muted-foreground">{provider.base_url}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void refreshModels()} disabled={refreshing}>
              {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Refresh models
            </Button>
            {provider.auth_mode === "chatgpt" ? (
              <Button variant="outline" onClick={() => { setDisconnectError(""); setDisconnectOpen(true); }}>
                <Unplug /> Disconnect
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={onEdit}><Pencil /> Edit</Button>
                <Button variant="destructive" onClick={() => { setDeleteError(""); setConfirmOpen(true); }}>
                  <Trash2 /> Delete
                </Button>
              </>
            )}
          </div>
        </div>
        {refreshNote && <p role="status" className="text-sm text-muted-foreground">{refreshNote}</p>}
        {refreshError && <p role="alert" className="text-sm text-destructive">{refreshError}</p>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardContent className="space-y-4">
              <div>
                <h3 className="text-sm font-medium">Connection</h3>
                <p className="mt-1 text-sm text-muted-foreground">CrewBot uses this compatible endpoint for requests from its Agents.</p>
              </div>
              <div className="space-y-1">
                <Label>API address</Label>
                <p className="break-all text-sm">{provider.base_url}</p>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Credential</span>
                <span>{provider.auth_mode === "chatgpt" ? "ChatGPT account authorization" : provider.has_key ? "Saved on this computer" : "No key saved"}</span>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-3">
              <div>
                <h3 className="text-sm font-medium">Available models</h3>
                <p className="mt-1 text-sm text-muted-foreground">{provider.models.length} {provider.models.length === 1 ? "model" : "models"} saved in CrewBot.</p>
              </div>
              {provider.models.length > 0 ? (
                <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
                  {provider.models.map((model) => <Badge key={model} variant="outline" className="max-w-full truncate">{model}</Badge>)}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No model list has been loaded yet. Refresh models to check this endpoint.</p>
              )}
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="space-y-3">
              <div>
                <h3 className="text-sm font-medium">Agents using this provider</h3>
                <p className="mt-1 text-sm text-muted-foreground">These Agents will be removed if you delete this provider.</p>
              </div>
              {agents.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {agents.map((agent) => (
                    <AgentIdentity key={agent.id} agent={agent} onOpenAgent={onOpenAgent} variant="chip" />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No Agents currently use this provider.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </section>
      {confirmOpen && (
        <ConfirmationDialog
          title={`Delete ${provider.name}?`}
          description="This removes the provider and its saved API key. Any Agents that use it will also be removed. Their chat history and files remain saved."
          confirmLabel="Delete provider"
          busy={deleting}
          error={deleteError}
          onCancel={() => { if (!deleting) setConfirmOpen(false); }}
          onConfirm={() => void deleteProvider()}
        />
      )}
      {disconnectOpen && (
        <ConfirmationDialog
          title="Disconnect ChatGPT plan?"
          description="CrewBot will remove the saved plan authorization on this computer. Agents using this provider will stop connecting until you sign in again."
          confirmLabel="Disconnect"
          busy={disconnecting}
          error={disconnectError}
          onCancel={() => setDisconnectOpen(false)}
          onConfirm={() => {
            setDisconnecting(true);
            void (async () => {
              try {
                await onDisconnect?.();
              } catch (cause) {
                setDisconnectError(getErrorMessage(cause) || "Could not disconnect the ChatGPT plan.");
              } finally {
                setDisconnecting(false);
                setDisconnectOpen(false);
              }
            })();
          }}
        />
      )}
    </>
  );
}

function AgentDetail({
  agent,
  provider,
  onBack,
  onEdit,
  onOpenAgent,
  onDelete,
}: {
  agent: Agent;
  provider?: Provider;
  onBack: () => void;
  onEdit: () => void;
  onOpenAgent: () => void;
  onDelete: () => Promise<void>;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const deleteAgent = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await onDelete();
    } catch (error) {
      setDeleteError(getErrorMessage(error) || "Could not delete this Agent. Try again.");
      setDeleting(false);
    }
  };

  return (
    <>
      <section className="space-y-5" aria-labelledby="agent-detail-heading">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> Agents
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <AgentAvatar name={agent.name} color={agent.color} avatarStyle={agent.avatar_style} size={48} />
            <div className="min-w-0">
              <h2 id="agent-detail-heading" className="text-xl font-semibold tracking-tight">{agent.name}</h2>
              <p className="mt-1 break-all text-sm text-muted-foreground">{provider?.name || "Provider unavailable"} · {agent.model}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onOpenAgent}><MessageSquare /> Open chat</Button>
            {agent.id === "crewbot-megathread" && (
              <Button variant="outline" onClick={onEdit}><Pencil /> Model settings</Button>
            )}
            {!agent.is_special && (
              <>
                <Button variant="outline" onClick={onEdit}><Pencil /> Edit</Button>
                <Button variant="destructive" onClick={() => { setDeleteError(""); setConfirmOpen(true); }}>
                  <Trash2 /> Delete Agent
                </Button>
              </>
            )}
          </div>
        </div>
        {agent.is_special && agent.id === "crewbot-megathread" && (
          <p className="text-sm text-muted-foreground">
            Choose the provider and model CrewBot Assistant uses. Its name and desktop behavior stay managed by CrewBot.
          </p>
        )}
        {agent.is_special && agent.id !== "crewbot-megathread" && (
          <p className="text-sm text-muted-foreground">
            This reserved Agent cannot join teams or be deleted. Open its chat to choose a provider and model in Agent settings.
          </p>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardContent className="space-y-3">
              <h3 className="text-sm font-medium">Model and behavior</h3>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Provider</span><span className="truncate">{provider?.name || "Unavailable"}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Model</span><span className="max-w-[65%] truncate">{agent.model}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Temperature</span><span>{(agent.temperature ?? 0.7).toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Reasoning</span><span>{agent.show_reasoning ? "Shown when available" : "Hidden"}</span>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-3">
              <h3 className="text-sm font-medium">Instructions</h3>
              {agent.system_prompt.trim() ? (
                <p className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed">{agent.system_prompt}</p>
              ) : (
                <p className="text-sm text-muted-foreground">This Agent has no custom instructions.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </section>
      {confirmOpen && (
        <ConfirmationDialog
          title={`Delete ${agent.name}?`}
          description="This permanently removes the Agent and its one-to-one chat history. Team chats stay saved, and CrewBot removes this Agent from team rosters."
          confirmLabel="Delete Agent"
          busy={deleting}
          error={deleteError}
          onCancel={() => { if (!deleting) setConfirmOpen(false); }}
          onConfirm={() => void deleteAgent()}
        />
      )}
    </>
  );
}

function ProviderForm({
  provider,
  preset,
  backLabel,
  onDone,
  onCancel,
}: {
  provider?: Provider;
  preset?: ProviderPreset;
  backLabel: string;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(provider?.name || preset?.name || "");
  const [baseUrl, setBaseUrl] = useState(provider?.base_url || preset?.baseUrl || "");
  const [apiKey, setApiKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [testNote, setTestNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthAttemptId, setOauthAttemptId] = useState("");
  const [oauthSecondsLeft, setOauthSecondsLeft] = useState(0);
  const [oauthNote, setOauthNote] = useState("");
  const [oauthError, setOauthError] = useState("");
  const oauthCancelled = useRef(false);
  const oauthAttemptIdRef = useRef("");
  const supportsBrowserSignIn = supportsHostedSignIn(baseUrl);

  useEffect(() => () => {
    oauthCancelled.current = true;
    if (oauthAttemptIdRef.current) {
      void api.cancelProviderOAuth(oauthAttemptIdRef.current).catch(() => undefined);
    }
  }, []);

  const connectProviderAccount = async () => {
    const nativeWindow = isTauri();
    const browserWindow = nativeWindow ? null : window.open("about:blank", "_blank");
    let attemptId = "";
    oauthCancelled.current = false;
    setOauthBusy(true);
    setOauthError("");
    setOauthNote("Opening the provider sign-in page…");

    try {
      const attempt = await api.startProviderOAuth({
        provider_id: provider?.id,
        name: name.trim() || "Connected provider",
      });
      attemptId = attempt.id;
      oauthAttemptIdRef.current = attempt.id;
      setOauthAttemptId(attempt.id);
      setOauthSecondsLeft(attempt.timeout_seconds);
      if (nativeWindow) {
        await invoke("open_external_url", { url: attempt.url });
      } else if (browserWindow) {
        browserWindow.location.href = attempt.url;
      } else {
        throw new Error("The browser blocked the sign-in window. Enter an API key below instead.");
      }

      setOauthNote("Complete sign-in in your browser. This request will expire automatically.");
      const deadline = Date.now() + attempt.timeout_seconds * 1000;
      while (!oauthCancelled.current && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        if (oauthCancelled.current) break;
        const status = await api.providerOAuthStatus(attempt.id);
        if (status.status === "connected") {
          setOauthNote("Account connected.");
          oauthAttemptIdRef.current = "";
          setOauthAttemptId("");
          await onDone();
          return;
        }
        if (status.status === "failed" || status.status === "expired") {
          throw new Error(status.message || "Browser sign-in did not complete. Enter an API key below instead.");
        }
        setOauthSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      }
      if (oauthCancelled.current) return;
      await api.cancelProviderOAuth(attempt.id).catch(() => undefined);
      oauthAttemptIdRef.current = "";
      throw new Error("Browser sign-in timed out. Enter an API key below and save it.");
    } catch (e: unknown) {
      if (browserWindow && !browserWindow.closed) browserWindow.close();
      if (attemptId) await api.cancelProviderOAuth(attemptId).catch(() => undefined);
      if (!oauthCancelled.current) {
        setOauthError(getErrorMessage(e) || "Browser sign-in failed. Enter an API key below instead.");
        setOauthNote("");
      }
    } finally {
      oauthAttemptIdRef.current = "";
      setOauthAttemptId("");
      setOauthBusy(false);
    }
  };

  const cancelProviderLogin = async () => {
    oauthCancelled.current = true;
    const attemptId = oauthAttemptId;
    oauthAttemptIdRef.current = "";
    setOauthAttemptId("");
    setOauthNote("Browser sign-in cancelled. You can use an API key below.");
    if (attemptId) await api.cancelProviderOAuth(attemptId).catch(() => undefined);
  };

  const test = async () => {
    setTesting(true);
    setTestNote("");
    try {
      const res = provider
        ? await api.providerModels(provider.id)
        : await api.probeModels({ base_url: baseUrl, api_key: apiKey || undefined });
      setTestNote(res.live ? `Connected, ${res.models.length} models found` : res.error || "No answer");
    } catch (e: any) {
      setTestNote(e.message);
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      if (provider) {
        await api.updateProvider(provider.id, { name, base_url: baseUrl, api_key: apiKey || undefined });
      } else {
        await api.createProvider({ name, base_url: baseUrl, api_key: apiKey });
      }
      await onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={onCancel}>
        <ArrowLeft /> {backLabel}
      </Button>
      <Card>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="provider-name">Name</Label>
            <Input id="provider-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="My provider" />
          </div>
          {preset ? (
            <div className="space-y-2">
              <Label htmlFor="provider-base-url">API address</Label>
              <Input id="provider-base-url" value={baseUrl} readOnly spellCheck={false} />
              <p className="text-sm text-muted-foreground">
                This preset fills in the compatible API address. Choose Custom provider to enter another one.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="provider-base-url">API address</Label>
              <Input
                id="provider-base-url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://your-provider.example/v1"
                spellCheck={false}
              />
              <p className="text-sm text-muted-foreground">
                Enter the compatible API address supplied by your service.
              </p>
            </div>
          )}
          {supportsBrowserSignIn ? (
            <div className="space-y-3 rounded-md border border-border p-3">
              <div className="space-y-1">
                <p className="text-sm font-medium">Connect account in your browser</p>
                <p className="text-sm text-muted-foreground">
                  OpenRouter will ask you to approve CrewBot and create a key for this app. The key is saved on this computer. If the browser handoff fails, you can add an API key below.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={() => void connectProviderAccount()} disabled={oauthBusy || saving}>
                  {oauthBusy ? <Loader2 className="animate-spin" /> : <KeyRound />}
                  {oauthBusy ? "Waiting for sign-in" : "Connect account"}
                </Button>
                {oauthBusy && (
                  <Button variant="ghost" onClick={() => void cancelProviderLogin()}>
                    Cancel sign-in
                  </Button>
                )}
              </div>
              {oauthBusy && (
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Clock3 className="size-4" />
                  Sign-in expires in {formatCountdown(oauthSecondsLeft)}. The API key option remains below.
                </p>
              )}
              {oauthNote && <p className="text-sm text-muted-foreground">{oauthNote}</p>}
              {oauthError && <p className="text-sm text-destructive">{oauthError}</p>}
            </div>
          ) : (preset || provider) ? (
            <p className="text-sm text-muted-foreground">Browser sign-in is supported only when a provider offers CrewBot a secure key-link flow. Create an API key in this provider’s dashboard and paste it below.</p>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="provider-api-key">API key{supportsBrowserSignIn ? " fallback" : ""}</Label>
            <Input
              id="provider-api-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={provider?.has_key ? "•••••••• (leave empty to keep)" : "paste the key for this provider"}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              onClick={test}
              disabled={testing || (!provider && !baseUrl.trim())}
            >
              {testing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Test connection
            </Button>
            {testNote && (
              <span className="text-sm text-muted-foreground">{testNote}</span>
            )}
          </div>
        </CardContent>
      </Card>
      {error && <div className="text-sm text-destructive">{error}</div>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          onClick={save}
          disabled={saving || !name.trim() || !baseUrl.trim()}
        >
          {saving && <Loader2 className="animate-spin" />} Save provider
        </Button>
      </div>
    </div>
  );
}

function AgentForm({
  agent,
  megathreadOnly = false,
  providers,
  defaultProvider,
  backLabel,
  onDone,
  onCancel,
}: {
  agent?: Agent;
  megathreadOnly?: boolean;
  providers: Provider[];
  defaultProvider?: string;
  backLabel: string;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(agent?.name || "");
  const [providerId, setProviderId] = useState(agent?.provider_id || defaultProvider || "");
  const [model, setModel] = useState(agent?.model || "");
  const [prompt, setPrompt] = useState(agent?.system_prompt || "");
  const [temperature, setTemperature] = useState<number>(agent?.temperature ?? 0.7);
  const [color, setColor] = useState(normalizeFaceColor(agent?.color || DEFAULT_AGENT_FACE_COLOR));
  const [avatarStyle, setAvatarStyle] = useState(agent?.avatar_style || DEFAULT_AGENT_AVATAR_STYLE);
  const [showReasoning, setShowReasoning] = useState(agent?.show_reasoning ?? false);
  const [saving, setSaving] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [models, setModels] = useState<string[]>(providers.find((p) => p.id === providerId)?.models || []);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const loadModels = async () => {
    if (!providerId) return;
    setLoadingModels(true);
    setNote("");
    try {
      const res = await api.providerModels(providerId);
      setModels(res.models);
      setNote(res.live ? `${res.models.length} models` : res.error || "No models");
      if (!model && res.models.length) setModel(res.models[0]);
    } catch (e: any) {
      setNote(e.message);
    } finally {
      setLoadingModels(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError("");
    const payload = megathreadOnly ? {
      provider_id: providerId,
      model,
    } : {
      name,
      provider_id: providerId,
      model,
      system_prompt: prompt,
      temperature,
      color,
      avatar_style: avatarStyle,
      show_reasoning: showReasoning,
    };
    try {
      if (agent) await api.updateAgent(agent.id, payload);
      else await api.createAgent(payload);
      await onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={onCancel}>
        <ArrowLeft /> {backLabel}
      </Button>
      <Card>
        <CardContent className="space-y-4">
          {megathreadOnly && (
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">CrewBot Assistant model</h2>
              <p className="text-sm text-muted-foreground">Choose the provider and model used for desktop-assistance replies.</p>
            </div>
          )}

          {!megathreadOnly && (
            <>
              <AgentAvatarPicker
                name={name}
                color={color}
                avatarStyle={avatarStyle}
                onColorChange={setColor}
                onAvatarStyleChange={setAvatarStyle}
              />
              <div className="space-y-2">
                <Label htmlFor="agent-name">Name</Label>
                <Input id="agent-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Researcher" />
              </div>
            </>
          )}

          <div className="space-y-2">
            <Label htmlFor="agent-provider">Provider</Label>
            <Select value={providerId} onValueChange={(value) => {
              if (!value) return;
              setProviderId(value);
              setModel("");
              setModels(providers.find((item) => item.id === value)?.models || []);
              setNote("");
            }}>
              <SelectTrigger id="agent-provider" className="w-full">
                <SelectValue>
                  {providers.find((p) => p.id === providerId)?.name || "Select provider"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {providers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="agent-model">Model</Label>
            <div className="flex gap-2">
              <Input
                id="agent-model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="model id"
                spellCheck={false}
                list="model-options"
              />
              <datalist id="model-options">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <Button
                variant="outline"
                size="icon"
                onClick={loadModels}
                disabled={loadingModels || !providerId}
                title="Load the model list from the provider"
                aria-label="Load the model list from the provider"
              >
                {loadingModels ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              </Button>
            </div>
            {note && <p className="text-sm text-muted-foreground">{note}</p>}
          </div>

          {!megathreadOnly && <div className="space-y-2">
            <Label htmlFor="agent-prompt">System prompt</Label>
            <Textarea
              id="agent-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="Optional. How this Agent should behave."
            />
          </div>}

          {!megathreadOnly && <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="agent-reasoning">Show reasoning</Label>
              <p className="text-sm text-muted-foreground">
                Display reasoning returned by this model alongside its final response, when available.
              </p>
            </div>
            <Switch id="agent-reasoning" checked={showReasoning} onCheckedChange={setShowReasoning} />
          </div>}

          {!megathreadOnly && <div className="space-y-2 sm:max-w-sm">
            <div className="space-y-2">
              <Label htmlFor="agent-temperature">
                Temperature <span className="text-muted-foreground">{temperature.toFixed(2)}</span>
              </Label>
              <Slider
                id="agent-temperature"
                min={0}
                max={1.5}
                step={0.05}
                value={[temperature]}
                onValueChange={(value) =>
                  setTemperature(Array.isArray(value) ? value[0] : value)
                }
              />
            </div>
          </div>}
        </CardContent>
      </Card>
      {error && <div className="text-sm text-destructive">{error}</div>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          onClick={save}
          disabled={saving || (!megathreadOnly && !name.trim()) || !model.trim() || !providerId}
        >
          {saving && <Loader2 className="animate-spin" />} {megathreadOnly ? "Save model settings" : "Save Agent"}
        </Button>
      </div>
    </div>
  );
}
