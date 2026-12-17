import { Check, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Agent } from "../api";
import AgentAvatar from "./AgentAvatar";
import AgentIdentity from "./AgentIdentity";
import ToolbarActions from "./ToolbarActions";
import {
  getTeamChatColor,
  TEAM_CHAT_COLORS,
  TEAM_CHAT_ICONS,
} from "./TeamChatSettingsDrawer";

export default function TeamChatSetup({
  agents,
  title,
  onTitleChange,
  icon,
  onIconChange,
  color,
  onColorChange,
  instructions,
  onInstructionsChange,
  selectedAgentIds,
  onToggleAgent,
  onOpenAgent,
  leadAgentId,
  onLeadAgentChange,
  onCancel,
  onStart,
  saving,
}: {
  agents: Agent[];
  title: string;
  onTitleChange: (value: string) => void;
  icon: string;
  onIconChange: (value: string) => void;
  color: string;
  onColorChange: (value: string) => void;
  instructions: string;
  onInstructionsChange: (value: string) => void;
  selectedAgentIds: string[];
  onToggleAgent: (id: string) => void;
  onOpenAgent: (agent: Agent) => void;
  leadAgentId: string;
  onLeadAgentChange: (id: string) => void;
  onCancel: () => void;
  onStart: () => void;
  saving: boolean;
}) {
  const selectedAgents = agents.filter((agent) => selectedAgentIds.includes(agent.id));
  const canStart = agents.length > 0 && selectedAgents.length > 0 && selectedAgents.length <= 4 && !saving;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ToolbarActions>
        <span className="px-2 text-sm text-muted-foreground">{selectedAgents.length}/4 Yarns</span>
        <Button variant="ghost" size="icon-sm" onClick={onCancel} aria-label="Cancel team setup" title="Cancel team setup">
          <span aria-hidden="true">×</span>
        </Button>
      </ToolbarActions>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1040px] space-y-6 px-6 py-8">
          <div>
            <div className="mb-1 text-xl font-semibold tracking-tight">Build your team</div>
            <p className="text-sm text-muted-foreground">
              Choose the Yarns for this team and set the guidance they will share. The chat starts after you save this setup.
            </p>
          </div>

          <Card>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="team-setup-title">Team title</Label>
                <Input
                  id="team-setup-title"
                  value={title}
                  onChange={(event) => onTitleChange(event.target.value)}
                  placeholder="For example, Product review team"
                  maxLength={120}
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Icon</legend>
                <div className="grid grid-cols-7 gap-2">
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
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Color</legend>
                <div className="flex flex-wrap gap-2">
                  {TEAM_CHAT_COLORS.map((option) => {
                    const selected = color === option.id;
                    return (
                      <Button
                        key={option.id}
                        type="button"
                        variant="outline"
                        size="icon-sm"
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
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-2">
                <Users className="size-4" />
                <div>
                  <h2 className="text-sm font-medium">Team roster</h2>
                  <p className="text-sm text-muted-foreground">Only selected Yarns participate in this team.</p>
                </div>
              </div>
              {agents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center">
                  <AgentAvatar name="Yarn" size={24} animated={false} className="mx-auto mb-2" />
                  <div className="text-sm font-medium">No Yarns available yet</div>
                  <p className="mt-1 text-sm text-muted-foreground">Add a Yarn in Providers and Yarns, then return here.</p>
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {agents.map((agent) => {
                    const selected = selectedAgentIds.includes(agent.id);
                    const disabled = !selected && selectedAgentIds.length >= 4;
                    return (
                      <div key={agent.id} className="flex min-w-0 items-center justify-between gap-2">
                        <AgentIdentity
                          agent={agent}
                          onOpenAgent={onOpenAgent}
                          showModel
                          size="md"
                          className="min-w-0 flex-1"
                        />
                        <Button
                          type="button"
                          variant={selected ? "default" : "outline"}
                          size="icon-xs"
                          onClick={() => onToggleAgent(agent.id)}
                          disabled={disabled}
                          aria-pressed={selected}
                          aria-label={`${selected ? "Remove" : "Add"} ${agent.name} ${selected ? "from" : "to"} team`}
                        >
                          {selected && <Check />}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Label htmlFor="team-setup-lead">Lead Yarn</Label>
                  <p className="text-sm text-muted-foreground">Combines the team's answers into one reply.</p>
                </div>
                <Select
                  value={selectedAgents.some((agent) => agent.id === leadAgentId) ? leadAgentId : selectedAgents[0]?.id || ""}
                  onValueChange={(value) => {
                    if (value) onLeadAgentChange(value);
                  }}
                  disabled={selectedAgents.length === 0}
                >
                  <SelectTrigger id="team-setup-lead" className="min-w-40">
                    <SelectValue>
                      {selectedAgents.find((agent) => agent.id === leadAgentId)?.name ||
                        selectedAgents[0]?.name ||
                        "Select lead"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {selectedAgents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.id}>
                        {agent.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {selectedAgents.find((agent) => agent.id === leadAgentId) && (
                <AgentIdentity
                  agent={selectedAgents.find((agent) => agent.id === leadAgentId)}
                  onOpenAgent={onOpenAgent}
                  showModel
                  variant="chip"
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-2">
              <Label htmlFor="team-setup-instructions">Shared instructions</Label>
              <Textarea
                id="team-setup-instructions"
                value={instructions}
                onChange={(event) => onInstructionsChange(event.target.value)}
                placeholder="Add standing guidance for every Yarn in this team…"
                rows={6}
              />
              <p className="text-sm text-muted-foreground">Every selected member and the lead receive these instructions with each team request.</p>
            </CardContent>
          </Card>
        </div>
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-5 py-3">
        <span className="text-sm text-muted-foreground">You can change these settings later from the team chat.</span>
        <Button onClick={onStart} disabled={!canStart} className="min-w-36">
          {saving ? "Saving…" : "Start team chat"}
        </Button>
      </footer>
    </div>
  );
}
