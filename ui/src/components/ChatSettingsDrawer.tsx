import type { ReactNode } from "react";
import { X } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Agent, Provider } from "../api";
import AgentIdentity from "./AgentIdentity";
import AgentModelSettings, { type AgentModelConfig } from "./AgentModelSettings";

export default function ChatSettingsDrawer({
  title,
  onTitleChange,
  agentId,
  agents,
  providers,
  allowAgentSelection,
  onAgentChange,
  onSaveAgentConfig,
  screenSessionControl,
  screenControlId = "chat-settings-screen-control",
  instructions,
  onInstructionsChange,
  workspace,
  onWorkspaceChange,
  onBrowseWorkspace,
  saving,
  onSave,
  onClose,
}: {
  title: string;
  onTitleChange: (value: string) => void;
  agentId: string;
  agents: Agent[];
  providers: Provider[];
  allowAgentSelection: boolean;
  onAgentChange: (value: string) => void;
  onSaveAgentConfig: (agentId: string, payload: AgentModelConfig) => Promise<void>;
  screenSessionControl?: ReactNode;
  screenControlId?: string;
  instructions: string;
  onInstructionsChange: (value: string) => void;
  workspace: string;
  onWorkspaceChange: (value: string) => void;
  onBrowseWorkspace: () => void;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  const selectedAgent = agents.find((agent) => agent.id === agentId);
  return (
    <aside aria-label="Chat settings" className="crewbot-agent-settings-panel flex min-w-0 shrink-0 flex-col overflow-hidden bg-background">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">Chat settings</div>
          <div className="truncate text-xs text-muted-foreground">Saved with this chat</div>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close chat settings" title="Close settings"><X /></Button>
      </div>

      <div className="min-h-0 min-w-0 flex-1 divide-y divide-border overflow-y-auto overflow-x-hidden px-3">
        <section className="min-w-0 space-y-3 py-4">
          <div className="space-y-2">
            <Label htmlFor="chat-settings-title">Chat name</Label>
            <Input id="chat-settings-title" value={title} onChange={(event) => onTitleChange(event.target.value)} placeholder="New chat" maxLength={120} />
          </div>
          {allowAgentSelection ? (
            <div className="space-y-2">
              <Label htmlFor="chat-settings-agent">Agent</Label>
              <Select value={selectedAgent?.id || ""} onValueChange={(value) => value && onAgentChange(value)}>
                <SelectTrigger id="chat-settings-agent" className="w-full">
                  <SelectValue>{selectedAgent ? <AgentIdentity agent={selectedAgent} /> : "Select an Agent"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {agents.filter((agent) => !agent.is_special).map((agent) => (
                    <SelectItem key={agent.id} value={agent.id}><AgentIdentity agent={agent} /></SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Choose the Agent before this conversation starts.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label>Agent</Label>
              {selectedAgent && <div className="rounded-md border border-border p-2"><AgentIdentity agent={selectedAgent} /></div>}
              <p className="text-xs text-muted-foreground">The Agent is fixed for this conversation.</p>
            </div>
          )}
        </section>

        {screenSessionControl && (!selectedAgent || selectedAgent.is_special) && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <Label htmlFor={screenControlId}>Allow mouse and keyboard</Label>
            {screenSessionControl}
          </div>
        )}

        {selectedAgent && !selectedAgent.is_special && (
          <section className="min-w-0 space-y-3 py-4">
            <div className="space-y-1">
              <h3 className="text-sm font-medium">Agent configuration</h3>
              <p className="text-xs text-muted-foreground">Provider and model settings are saved to this Agent profile.</p>
            </div>
            <AgentModelSettings
              key={selectedAgent.id}
              agent={selectedAgent}
              providers={providers}
              screenControlToggle={screenSessionControl}
              screenControlId={screenControlId}
              onSave={(payload) => onSaveAgentConfig(selectedAgent.id, payload)}
            />
          </section>
        )}

        <section className="min-w-0 space-y-2 py-4">
          <Label htmlFor="chat-settings-instructions">Chat instructions</Label>
          <Textarea id="chat-settings-instructions" value={instructions} onChange={(event) => onInstructionsChange(event.target.value)} rows={6} maxLength={12000} placeholder="Add guidance that applies only to this chat." />
          <p className="text-xs text-muted-foreground">These instructions are added to the selected Agent for this chat only.</p>
        </section>

        <section className="min-w-0 space-y-2 py-4">
          <Label htmlFor="chat-settings-workspace">Project folder</Label>
          <div className="flex min-w-0 gap-2">
            <Input id="chat-settings-workspace" value={workspace} onChange={(event) => onWorkspaceChange(event.target.value)} placeholder="Use the default folder" className="min-w-0" />
            <Button type="button" variant="outline" onClick={onBrowseWorkspace}>Browse</Button>
          </div>
          <p className="text-xs text-muted-foreground">The Agent can use this folder when CrewBot grants it local file tools.</p>
        </section>
      </div>

      <div className="shrink-0 border-t border-border p-3">
        <Button className="w-full" onClick={onSave} disabled={saving}>
          {saving ? "Saving…" : "Save chat settings"}
        </Button>
      </div>
    </aside>
  );
}
