import type { ReactNode } from "react";
import {
  BookOpen,
  Bot,
  Check,
  Code,
  Compass,
  Globe,
  Layers,
  Lightbulb,
  MessagesSquare,
  Palette,
  Plus,
  Rocket,
  Sparkles,
  Target,
  Users,
  Workflow,
  X,
  type LucideIcon,
} from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import type { Agent, Provider } from "../api";
import AgentIdentity from "./AgentIdentity";
import AgentModelSettings, { type AgentModelConfig } from "./AgentModelSettings";

export const TEAM_CHAT_ICONS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "users", label: "Team", icon: Users },
  { id: "bot", label: "Agents", icon: Bot },
  { id: "sparkles", label: "Creative", icon: Sparkles },
  { id: "workflow", label: "Workflow", icon: Workflow },
  { id: "messages", label: "Discussion", icon: MessagesSquare },
  { id: "book", label: "Notes", icon: BookOpen },
  { id: "code", label: "Code", icon: Code },
  { id: "compass", label: "Explore", icon: Compass },
  { id: "globe", label: "Web", icon: Globe },
  { id: "layers", label: "Layers", icon: Layers },
  { id: "lightbulb", label: "Ideas", icon: Lightbulb },
  { id: "palette", label: "Design", icon: Palette },
  { id: "rocket", label: "Launch", icon: Rocket },
  { id: "target", label: "Goals", icon: Target },
];

export const TEAM_CHAT_COLORS = [
  { id: "plum", label: "Plum", value: "#a855f7" },
  { id: "rose", label: "Rose", value: "#f43f5e" },
  { id: "amber", label: "Amber", value: "#f59e0b" },
  { id: "lime", label: "Lime", value: "#84cc16" },
  { id: "teal", label: "Teal", value: "#14b8a6" },
  { id: "sky", label: "Sky", value: "#0ea5e9" },
  { id: "blue", label: "Blue", value: "#3b82f6" },
  { id: "indigo", label: "Indigo", value: "#6366f1" },
] as const;

export function getTeamChatColor(color?: string | null) {
  return TEAM_CHAT_COLORS.find((option) => option.id === color) || TEAM_CHAT_COLORS[0];
}

export function TeamChatIcon({
  name,
  color,
  size = 14,
  className,
}: {
  name?: string | null;
  color?: string | null;
  size?: number;
  className?: string;
}) {
  const Icon = TEAM_CHAT_ICONS.find((option) => option.id === name)?.icon || Users;
  return (
    <Icon
      size={size}
      className={className}
      style={{ color: getTeamChatColor(color).value }}
      aria-hidden="true"
    />
  );
}

export default function TeamChatSettingsDrawer({
  title,
  onTitleChange,
  icon,
  onIconChange,
  color,
  onColorChange,
  instructions,
  onInstructionsChange,
  chatOnlyMemory,
  onChatOnlyMemoryChange,
  globalMemoryEnabled,
  providers,
  agents,
  rosterLocked,
  onSaveAgentConfig,
  screenSessionControl,
  screenControlId = "team-chat-settings-screen-control",
  selectedAgentIds,
  onToggleAgent,
  onOpenAgent,
  leadAgentId,
  onLeadAgentChange,
  saving,
  onSave,
  onClose,
}: {
  title: string;
  onTitleChange: (value: string) => void;
  icon: string;
  onIconChange: (value: string) => void;
  color: string;
  onColorChange: (value: string) => void;
  instructions: string;
  onInstructionsChange: (value: string) => void;
  chatOnlyMemory: boolean;
  onChatOnlyMemoryChange: (value: boolean) => void;
  globalMemoryEnabled: boolean;
  providers: Provider[];
  agents: Agent[];
  rosterLocked: boolean;
  onSaveAgentConfig: (agentId: string, payload: AgentModelConfig) => Promise<void>;
  screenSessionControl?: ReactNode;
  screenControlId?: string;
  selectedAgentIds: string[];
  onToggleAgent: (id: string) => void;
  onOpenAgent: (agent: Agent) => void;
  leadAgentId: string;
  onLeadAgentChange: (id: string) => void;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  return (
    <aside
      aria-label="Team chat settings"
      className="crewbot-agent-settings-panel flex min-w-0 shrink-0 flex-col overflow-hidden bg-background"
    >
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
        <TeamChatIcon name={icon} color={color} size={16} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">Team settings</div>
          <div className="truncate text-xs text-muted-foreground">Saved with this chat</div>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Close team settings"
          title="Close settings"
        >
          <X />
        </Button>
      </div>

      <div className="min-h-0 min-w-0 flex-1 divide-y divide-border overflow-y-auto overflow-x-hidden px-3">
        <section className="min-w-0 space-y-3 py-4">
          <div className="space-y-2">
            <Label htmlFor="team-title">Title</Label>
            <Input
              id="team-title"
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              placeholder="Untitled team chat"
              maxLength={120}
            />
          </div>

          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">Icon</legend>
            <div className="grid grid-cols-5 gap-2">
              {TEAM_CHAT_ICONS.map(({ id, label, icon: Icon }) => {
                const selected = icon === id;
                return (
                  <Button
                    key={id}
                    type="button"
                    variant={selected ? "secondary" : "outline"}
                    size="icon-sm"
                    onClick={() => onIconChange(id)}
                    aria-label={`${label} icon`}
                    aria-pressed={selected}
                    title={label}
                    className="w-full"
                  >
                    <Icon aria-hidden="true" style={{ color: getTeamChatColor(color).value }} />
                  </Button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">Color</legend>
            <div className="flex flex-wrap gap-2">
              {TEAM_CHAT_COLORS.map((option) => {
                const selected = color === option.id;
                return (
                  <Button
                    key={option.id}
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    onClick={() => onColorChange(option.id)}
                    aria-label={`${option.label} team color`}
                    aria-pressed={selected}
                    title={option.label}
                    className={selected ? "ring-2 ring-ring ring-offset-2 ring-offset-background" : ""}
                  >
                    <span className="size-3.5 rounded-full" style={{ backgroundColor: option.value }} aria-hidden="true" />
                  </Button>
                );
              })}
            </div>
          </fieldset>

          {screenSessionControl && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <Label htmlFor={screenControlId}>Allow mouse and keyboard</Label>
              {screenSessionControl}
            </div>
          )}
        </section>

        <fieldset className="min-w-0 space-y-2 py-4">
          <legend className="text-sm font-medium">Team roster</legend>
          <p className="text-xs text-muted-foreground">
            {rosterLocked ? "The roster and lead are fixed after the conversation starts." : "Choose up to four Agents for this team."}
          </p>
          <div className="min-w-0 space-y-1">
            {agents.map((agent) => {
              const selected = selectedAgentIds.includes(agent.id);
              const disabled = !selected && selectedAgentIds.length >= 4;
              return (
                <div key={agent.id} className="flex min-w-0 items-center gap-2">
                  <AgentIdentity
                    agent={agent}
                    onOpenAgent={onOpenAgent}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="button"
                    variant={selected ? "secondary" : "outline"}
                    size="icon-xs"
                    onClick={() => onToggleAgent(agent.id)}
                    disabled={disabled || rosterLocked}
                    aria-pressed={selected}
                    aria-label={`${selected ? "Remove" : "Add"} ${agent.name} ${selected ? "from" : "to"} team`}
                    title={`${selected ? "Remove" : "Add"} ${agent.name}`}
                  >
                    {selected ? <Check /> : <Plus />}
                  </Button>
                </div>
              );
            })}
          </div>
        </fieldset>

        {selectedAgentIds.length > 0 && (
          <section className="min-w-0 space-y-2 py-4">
            <h3 className="text-sm font-medium">Agent configuration</h3>
            <p className="text-xs text-muted-foreground">Provider and model settings are saved to each Agent profile.</p>
            {agents.filter((agent) => selectedAgentIds.includes(agent.id)).map((agent) => (
              <details key={agent.id} className="group rounded-lg border border-border px-3">
                <summary className="cursor-pointer list-none py-3 [&::-webkit-details-marker]:hidden">
                  <AgentIdentity agent={agent} />
                </summary>
                <div className="border-t border-border py-3">
                  <AgentModelSettings agent={agent} providers={providers} onSave={(payload) => onSaveAgentConfig(agent.id, payload)} />
                </div>
              </details>
            ))}
          </section>
        )}

        <section className="min-w-0 space-y-2 py-4">
          <div className="space-y-1">
            <Label htmlFor="team-lead-agent">Lead Agent</Label>
            <p className="text-xs text-muted-foreground">
              The lead coordinates the team and combines the response.
            </p>
          </div>
          <Select
            value={selectedAgentIds.includes(leadAgentId) ? leadAgentId : selectedAgentIds[0] || ""}
            onValueChange={(value) => {
              if (value) onLeadAgentChange(value);
            }}
            disabled={selectedAgentIds.length === 0 || rosterLocked}
          >
            <SelectTrigger id="team-lead-agent" className="w-full">
              <SelectValue>
                {agents.find((agent) => agent.id === leadAgentId)?.name ||
                  agents.find((agent) => agent.id === selectedAgentIds[0])?.name ||
                  "Select lead"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {agents
                .filter((agent) => selectedAgentIds.includes(agent.id))
                .map((agent) => (
                  <SelectItem key={agent.id} value={agent.id}>
                    {agent.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </section>

        <section className="min-w-0 space-y-2 py-4">
          <Label htmlFor="team-instructions">Custom instructions</Label>
          <Textarea
            id="team-instructions"
            value={instructions}
            onChange={(event) => onInstructionsChange(event.target.value)}
            placeholder="Add standing guidance for every Agent in this team…"
            rows={9}
          />
          <p className="text-xs text-muted-foreground">
            Every team member and the lead receive these instructions as context.
          </p>
        </section>

        <section className="min-w-0 space-y-3 py-4" aria-label="Team chat memory">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="team-chat-only-memory">Chat-only memory</Label>
              <p className="text-xs text-muted-foreground">
                Keep this team’s notes private to this chat.
              </p>
            </div>
            <Switch
              id="team-chat-only-memory"
              checked={chatOnlyMemory}
              onCheckedChange={onChatOnlyMemoryChange}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {chatOnlyMemory
              ? "This chat reads and saves its own notes. They are not shared with other chats."
              : "Off uses global memory shared across chats. Turn this on to keep this team’s notes separate."}
          </p>
          {!globalMemoryEnabled && (
            <p className="border-t border-border pt-2 text-xs text-muted-foreground">
              Memory is disabled in Settings. This choice takes effect when memory is enabled.
            </p>
          )}
        </section>
      </div>

      <div className="shrink-0 border-t border-border p-3">
        <Button
          onClick={onSave}
          disabled={saving || selectedAgentIds.length === 0}
          className="w-full"
        >
          {saving ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </aside>
  );
}
