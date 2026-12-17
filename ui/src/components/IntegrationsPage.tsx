import { useEffect, useMemo, useRef, useState } from "react";
import { emit } from "@tauri-apps/api/event";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
  Loader2,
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
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Agent, api, GitHubDevice, GitHubRepo, IntegrationStatus, SkillSummary } from "../api";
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

const MEGATHREAD_AGENT_ID = "loom-megathread";
const MEGATHREAD_REQUIRED_SKILLS = new Set(["mcp-integrations-tool-use", "browser-control"]);
const MEGATHREAD_FALLBACK: Agent = {
  id: MEGATHREAD_AGENT_ID,
  name: "Megathread",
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
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.09 3.29 9.4 7.86 10.93.58.1.79-.25.79-.56v-2.03c-3.2.7-3.87-1.36-3.87-1.36-.53-1.33-1.3-1.68-1.3-1.68-1.06-.72.08-.71.08-.71 1.18.08 1.8 1.21 1.8 1.21 1.04 1.78 2.73 1.27 3.4.97.1-.76.4-1.27.72-1.57-2.55-.29-5.23-1.28-5.23-5.69 0-1.26.45-2.29 1.2-3.1-.12-.3-.52-1.47.11-3.06 0 0 .98-.31 3.2 1.18a11.1 11.1 0 0 1 5.83 0c2.22-1.5 3.2-1.18 3.2-1.18.64 1.59.24 2.76.12 3.06.75.81 1.2 1.84 1.2 3.1 0 4.42-2.68 5.39-5.24 5.68.41.36.77 1.07.77 2.16v3.2c0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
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
            Choose which Yarns can use this {skill.built_in ? "built-in" : "installed"} skill. Changes apply to the next reply.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {skill.id === "internet-access" && (
            <p className="mb-4 rounded-lg border border-border/70 bg-muted/35 px-3 py-2.5 text-sm text-muted-foreground">
              Enabled Yarns can search the public web and read public webpages. Search queries go to DuckDuckGo, and page requests contact the destination site. In Balanced and Manual modes, the approval card can grant Internet access for the current Yarn reply only.
            </p>
          )}
          {skill.id === "local-access" && (
            <p className="mb-4 rounded-lg border border-border/70 bg-muted/35 px-3 py-2.5 text-sm text-muted-foreground">
              Enable this host capability per Yarn. It allows file and command access with your desktop account’s permissions, starting from the conversation’s project folder. Megathread enables it by default during setup and runs ordinary local work without per-call prompts in every approval mode; you can switch it off in Megathread’s details. Other Yarns follow their approval mode. Destructive, sensitive, and external side effects still require approval. Loom exposes only basic OS details, not desktop control. Headless mode does not offer local access.
            </p>
          )}
          {agentsLoading ? (
            <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading Yarns…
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
                  No Yarns yet. Create one in Providers &amp; Yarns to control skill availability.
                </p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    {enabledAgentCount} of {agents.length} {agents.length === 1 ? "Yarn" : "Yarns"} can use this skill.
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
                            <div className="truncate text-xs text-muted-foreground">
                              {[agent.provider_name, agent.model].filter(Boolean).join(" · ")}
                            </div>
                            {required && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Required for Megathread’s safe tool use, so it cannot be turned off.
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
                            title={required ? "Required for Megathread’s safe tool use" : undefined}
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
                  ? "Changes are saved as a local override and included in the guidance of Yarns that have this skill enabled."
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
    routeHash === "#/integrations/agents" || routeHash.startsWith("#/integrations/agents/") ? "agents" : routeHash === "#/integrations/skills" ? "skills" : "integrations",
  );
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [filter, setFilter] = useState("");
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [device, setDevice] = useState<GitHubDevice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [oauthError, setOauthError] = useState("");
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
  const detailOpen = githubDetailOpen || !!skillDetailMatch || !!specialAgentDetailMatch;
  const detailBack = githubDetailOpen
    ? { label: "Integrations", href: "#/integrations" }
    : skillDetailMatch
      ? { label: "Skills", href: "#/integrations/skills" }
      : { label: "Special Yarns", href: "#/integrations/agents" };

  useEffect(() => {
    if (routeHash === "#/integrations/agents" || routeHash.startsWith("#/integrations/agents/")) setActiveTab("agents");
    else if (routeHash === "#/integrations/skills") setActiveTab("skills");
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
      : skillDetailMatch
        ? skillDetail?.name || "Skill details"
        : specialAgentDetailMatch
          ? specialAgentDetail ? `${specialAgentDetail.name} settings` : "Megathread settings"
        : activeTab === "skills" ? "Skills" : activeTab === "agents" ? "Yarns" : "Integrations";
    onPageTitleChange(title);
  }, [activeTab, githubDetailOpen, routeHash, skillDetail?.name, specialAgentDetail?.name, onPageTitleChange]);

  const load = async () => {
    try {
      const next = await api.githubStatus();
      setStatus(next);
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
      setAgentsError(e.message || "Could not load Yarns.");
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
      setSpecialSetupError(e.message || "Could not set up Megathread.");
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
      setSpecialSetupError(reason?.message || "Could not update Megathread's image input setting.");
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
      setSpecialSetupError(reason?.message || "Could not update Megathread's Local Access setting.");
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
    void api.githubOAuthStatus().then((result) => setOauthConfigured(result.configured)).catch(() => setOauthConfigured(false));
    const params = new URLSearchParams(window.location.search);
    const oauthProblem = params.get("error_description") || params.get("error");
    if (oauthProblem) {
      setOauthError(oauthProblem);
      window.history.replaceState(null, "", `${window.location.pathname}#/integrations/github`);
    }
    const code = params.get("code");
    const returnedState = params.get("state");
    if (code) {
      setBusy(true);
      const expectedState = sessionStorage.getItem("loom_github_oauth_state");
      sessionStorage.removeItem("loom_github_oauth_state");
      if (!expectedState || returnedState !== expectedState) {
        setError("GitHub authorization could not be verified. Please try connecting again.");
        setBusy(false);
      } else {
        api.exchangeGitHubCode(code).then(() => {
          window.history.replaceState(null, "", `${window.location.pathname}#/integrations/github`);
          void load();
        }).catch((e: any) => setError(e.message || "Could not finish GitHub authorization.")).finally(() => setBusy(false));
      }
    }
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

  useEffect(() => {
    if (!device) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await api.githubDevicePoll(device.device_code);
        if (stopped) return;
        if (result.status === "connected") {
          setDevice(null);
          setStatus({ connected: true, login: result.login || null });
          await load();
          return;
        }
        if (result.status !== "authorization_pending" && result.status !== "slow_down") {
          setError("GitHub authorization expired. Start again to connect.");
          setDevice(null);
          return;
        }
        timer = setTimeout(poll, Math.max(5, result.interval || device.interval || 5) * 1000);
      } catch (e: any) {
        if (!stopped) { setError(e.message || "Could not check GitHub authorization."); setDevice(null); }
      }
    };
    timer = setTimeout(poll, Math.max(5, device.interval || 5) * 1000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [device]);

  const visibleRepos = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return repos;
    return repos.filter((repo) =>
      `${repo.full_name} ${repo.description || ""}`.toLowerCase().includes(query),
    );
  }, [repos, filter]);
  const integrationQuery = filter.trim().toLowerCase();
  const githubIntegrationMatches =
    !integrationQuery ||
    "github development browse and search repositories available to your github account".includes(integrationQuery) ||
    (Boolean(status?.connected) && visibleRepos.length > 0);

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const flow = await api.githubDeviceStart();
      setDevice(flow);
      window.open(flow.verification_uri, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      setError(e.message || "Could not connect GitHub.");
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

      <div className="flex h-11 shrink-0 items-stretch gap-1 border-b border-border px-3" role="tablist" aria-label="Workshop">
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
          className={`border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeTab === "integrations" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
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
          className={`border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeTab === "skills" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          Skills
        </button>
        <button
          type="button"
          role="tab"
          id="special-yarns-tab"
          aria-selected={activeTab === "agents"}
          aria-controls="special-yarns-panel"
          onClick={() => {
            setActiveTab("agents");
            onNavigate("#/integrations/agents");
          }}
          className={`border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeTab === "agents" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          Yarns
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
              <p className="mt-1 text-sm text-muted-foreground">Connect services to use their data in your workspace.</p>
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Check className="size-4" />
              {status?.connected ? "1 integration connected" : "No integrations connected"}
            </div>
          </div>

          <InputGroup className="max-w-[440px]">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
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
          {oauthError && (
            <Alert variant="destructive">
              <AlertDescription>GitHub authorization was not completed: {oauthError}</AlertDescription>
            </Alert>
          )}

          <section className="space-y-3" aria-label="Development integrations">
            <h2 className="text-lg font-medium">Development</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {githubIntegrationMatches ? (
                <DirectoryItemCard
                  title="GitHub"
                  description="Browse and search repository details from your GitHub account."
                  icon={<GitHubLogo />}
                  variant="ghost"
                  badges={status?.connected && <Badge variant="secondary"><Check /> Connected</Badge>}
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
              ) : (
                <Empty className="border border-border sm:col-span-2">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Search /></EmptyMedia>
                    <EmptyTitle>No integrations or repositories match that search</EmptyTitle>
                    <EmptyDescription>Try another service, repository name, or category.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          </section>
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
                  Install Markdown guidance and choose which Yarns can use each skill.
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
                    {pendingSkill.source} will be saved on this computer and start enabled for every Yarn.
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
                  "Add a Markdown skill file to give your Yarns shared guidance.",
                  "installed",
                )}
              </div>
            )}

            <p className="text-sm text-muted-foreground">
              Built-in skill edits and imported Markdown instructions are saved on this computer. Open a skill and use its Availability list to choose which Yarns can use it. Files do not run scripts or install executable tools.
            </p>
          </div>
      </div>

      <div
        id="special-yarns-panel"
        role="tabpanel"
        aria-labelledby="special-yarns-tab"
        hidden={activeTab !== "agents"}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-[1040px] space-y-6 px-6 py-7">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Yarns</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Browse Yarns prepared for Loom features and integrations. Your personal Yarns stay under Providers &amp; Yarns.
              </p>
            </div>
          </header>
          <section className="space-y-3" aria-labelledby="custom-yarns-heading">
            <div>
              <h2 id="custom-yarns-heading" className="text-lg font-medium">Custom Yarns</h2>
              <p className="mt-1 text-sm text-muted-foreground">Preconfigured Yarns from Loom and integrations will appear here.</p>
            </div>
            <Empty className="border border-border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Store /></EmptyMedia>
                <EmptyTitle>No custom Yarns yet</EmptyTitle>
                <EmptyDescription>There are no custom preconfigured Yarns available yet.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </section>

          <section className="space-y-3" aria-labelledby="special-yarns-heading">
            <div>
              <h2 id="special-yarns-heading" className="text-lg font-medium">Special Yarns</h2>
              <p className="mt-1 text-sm text-muted-foreground">Focused Yarns included with Loom features.</p>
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
                      Connect your GitHub account to browse and search repository details from Loom. The repository browser shows up to 50 recently updated repositories with their names, privacy status, and default branches. Loom does not clone repositories or change their contents.
                    </p>
                  </div>
                  <Card size="sm">
                    <CardHeader>
                      <CardTitle>Permissions</CardTitle>
                      <CardDescription>
                        The connection requests GitHub's `read:user` and `repo` scopes. Loom currently uses them to list repositories; review or revoke access in your GitHub settings.
                      </CardDescription>
                    </CardHeader>
                  </Card>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>What appears here</CardTitle>
                        <CardDescription>Repository names, descriptions, visibility, default branches, and links.</CardDescription>
                      </CardHeader>
                    </Card>
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>What stays yours</CardTitle>
                        <CardDescription>GitHub remains the source of truth. Loom does not make commits or edit your repositories.</CardDescription>
                      </CardHeader>
                    </Card>
                  </div>
                  <div className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground">
                    {status?.connected ? `Connected as @${status.login}` : oauthConfigured ? "Not connected" : "OAuth setup is required before connecting."}
                  </div>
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
                  {device && (
                    <Card size="sm">
                      <CardContent>
                        <div className="text-sm font-medium">Enter this code on GitHub</div>
                        <div className="my-2 text-2xl font-semibold">{device.user_code}</div>
                        <a className="text-sm underline underline-offset-4" href={device.verification_uri} target="_blank" rel="noreferrer">
                          Open github.com/login/device
                        </a>
                      </CardContent>
                    </Card>
                  )}
                  {status?.connected ? (
                    <Button variant="outline" onClick={() => void disconnect()}>
                      Disconnect GitHub
                    </Button>
                  ) : (
                    <Button
                      disabled={!oauthConfigured || busy || !!device}
                      onClick={() => void connect()}
                    >
                      {device ? "Waiting for GitHub…" : "Continue to GitHub"}
                    </Button>
                  )}
                </>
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
                          {specialAgentConfigured && (
                            <p className="mt-3 text-xs text-muted-foreground">
                              {specialAgentDetail.provider_name || "Provider"} · {specialAgentDetail.model || "No model selected"}
                            </p>
                          )}
                        </div>
                        {specialAgentDetail.id === MEGATHREAD_AGENT_ID && specialAgentConfigured && (
                          <Button
                            className="shrink-0"
                            onClick={onToggleMegathreadPet}
                            disabled={!desktop}
                            title={!desktop ? "The floating pet is available in the Loom desktop app" : undefined}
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
                            Megathread uses a configured provider and model for its replies. Set it up once, then adjust its appearance and review its details here.
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <Button onClick={() => void setupSpecialAgent()} disabled={specialSetupBusy}>
                            {specialSetupBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}
                            {specialSetupBusy ? "Setting up…" : "Set up Megathread"}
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
                              Start a local screen session to share the latest changed frame. With desktop control enabled, Megathread uses your normal cursor to click, double-click, drag, scroll, type, and press shortcuts in apps. Navigation and editing use the session grant; sensitive actions ask first. It does not read the OS accessibility tree or capture audio.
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
                                Screen control requires an active session grant. Local Access is a separate host-shell grant, enabled by default for Megathread and switchable in its details; commands run as your signed-in account. Loom still asks before destructive or sensitive operations.
                              </CardDescription>
                            </CardHeader>
                          </Card>
                          <Card size="sm">
                            <CardHeader>
                              <CardTitle className="flex items-center gap-2"><Palette /> Profile and history</CardTitle>
                              <CardDescription>
                                Megathread keeps a separate profile and local conversation history. Its provider and model are shown above.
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
                                  Enable only if Megathread’s configured model accepts images. Loom uses that provider and model; screen sessions do not use a separate vendor.
                                </p>
                              </div>
                              <Switch
                                aria-label="Allow Megathread's configured model to receive screen images"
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
                                  Allows Megathread to run commands and read or write files with your desktop account’s permissions. It is enabled by default and can be turned off here. Ordinary local work runs without per-call prompts; destructive, sensitive, and external side effects still ask. Managed processes stop when Loom closes.
                                </p>
                              </div>
                              <Switch
                                aria-label="Allow Megathread Local Access to run commands and access files"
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
                            <CardDescription>Choose a wool color and shape. The preview updates immediately; save to use it throughout Loom and on the floating pet.</CardDescription>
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
                                {appearanceSaved ? "Appearance saved." : "Changes are saved to the Megathread profile."}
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
                    These Megathread settings are no longer available.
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
