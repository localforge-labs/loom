import { useState } from "react";
import { emit } from "@tauri-apps/api/event";
import { Loader2, X } from "@/components/ui/icons";
import { Agent, api, Provider } from "../api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { Switch } from "./ui/switch";
import { Slider } from "./ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import AgentIdentity from "./AgentIdentity";
import AgentAvatar from "./AgentAvatar";
import AgentAvatarPicker from "./AgentAvatarPicker";
import {
  DEFAULT_AGENT_AVATAR_STYLE,
  DEFAULT_AGENT_FACE_COLOR,
  normalizeFaceColor,
} from "./agentAvatars";

export default function AgentChatSettingsDrawer({
  agent,
  providers,
  onSaved,
  onClose,
}: {
  agent: Agent;
  providers: Provider[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const isSpecial = Boolean(agent.is_special);
  const [name, setName] = useState(agent.name);
  const [providerId, setProviderId] = useState(agent.provider_id);
  const [model, setModel] = useState(agent.model);
  const [prompt, setPrompt] = useState(agent.system_prompt);
  const [temperature, setTemperature] = useState(agent.temperature ?? 0.7);
  const [color, setColor] = useState(normalizeFaceColor(agent.color || DEFAULT_AGENT_FACE_COLOR));
  const [avatarStyle, setAvatarStyle] = useState(agent.avatar_style || DEFAULT_AGENT_AVATAR_STYLE);
  const [showReasoning, setShowReasoning] = useState(agent.show_reasoning);
  const [supportsImages, setSupportsImages] = useState(Boolean(agent.supports_images));
  const [desktopControlEnabled, setDesktopControlEnabled] = useState(agent.megathread_desktop_control_enabled !== false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const provider = providers.find((item) => item.id === providerId);
  const models = provider?.models || [];

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.updateAgent(agent.id, isSpecial
        ? {
            provider_id: providerId,
            model: model.trim(),
            temperature,
            supports_images: supportsImages,
            megathread_desktop_control_enabled: desktopControlEnabled,
          }
        : {
            name: name.trim(),
            provider_id: providerId,
            model: model.trim(),
            system_prompt: prompt,
            temperature,
            color,
            avatar_style: avatarStyle,
            show_reasoning: showReasoning,
            supports_images: supportsImages,
          });
      if (isSpecial) {
        await emit("crewbot-megathread-desktop-control", { enabled: desktopControlEnabled }).catch(() => {});
      }
      await onSaved();
      onClose();
    } catch (reason: any) {
      setError(reason?.message || "Could not save Agent settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label="Agent settings"
      className="crewbot-agent-settings-panel flex w-full min-w-0 shrink-0 flex-col bg-background crewbot-drawer-panel"
    >
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
        <AgentAvatar name={agent.name} color={agent.color} avatarStyle={agent.avatar_style} size={20} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">Agent settings</div>
          <div className="truncate text-xs text-muted-foreground">{agent.name}</div>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Close Agent settings"
          title="Close settings"
        >
          <X />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        <AgentIdentity agent={agent} variant="chip" />

        {isSpecial ? (
          <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 p-3">
            <AgentAvatar name="CrewBot Assistant" color={DEFAULT_AGENT_FACE_COLOR} avatarStyle="circle" size={52} />
            <div className="text-sm leading-relaxed text-muted-foreground">
              Reserved profile. Its name, face, and safety instructions stay fixed; it cannot join teams or be delegated to.
            </div>
          </div>
        ) : (
          <AgentAvatarPicker
            name={name}
            color={color}
            avatarStyle={avatarStyle}
            onColorChange={setColor}
            onAvatarStyleChange={setAvatarStyle}
            compact
          />
        )}

        <div className="space-y-2">
          <Label htmlFor="agent-name">Name</Label>
          <Input
            id="agent-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            disabled={isSpecial}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="agent-provider">Provider</Label>
          <Select
            value={providerId}
            onValueChange={(value) => {
              if (!value) return;
              setProviderId(value);
              const nextProvider = providers.find((item) => item.id === value);
              if (nextProvider && !nextProvider.models.includes(model)) {
                setModel(nextProvider.models[0] || "");
              }
            }}
          >
            <SelectTrigger id="agent-provider" className="w-full">
              <SelectValue>
                {providers.find((item) => item.id === providerId)?.name || "Select provider"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {providers.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="agent-model">Model</Label>
          <Input
            id="agent-model"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            list={`agent-models-${agent.id}`}
            placeholder="Model id"
            spellCheck={false}
          />
          {isSpecial && (
            <p className="text-xs text-muted-foreground">
              Screen observations use the model and provider configured for CrewBot Assistant. CrewBot does not require a particular model vendor.
            </p>
          )}
          <datalist id={`agent-models-${agent.id}`}>
            {models.map((item) => <option key={item} value={item} />)}
          </datalist>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="agent-supports-images">Model accepts image input</Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Allows this Agent to receive attached images and screen frames. Enable only when its configured model supports images.
            </p>
          </div>
          <Switch
            id="agent-supports-images"
            checked={supportsImages}
            onCheckedChange={setSupportsImages}
          />
        </div>

        {isSpecial && (
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="agent-desktop-control">Allow desktop controls</Label>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Let CrewBot Assistant click and type during a shared session. Sensitive actions still require approval.
              </p>
            </div>
            <Switch
              id="agent-desktop-control"
              checked={desktopControlEnabled}
              onCheckedChange={setDesktopControlEnabled}
            />
          </div>
        )}

        {isSpecial ? (
          <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm leading-relaxed text-muted-foreground">
            CrewBot Assistant receives screen frames only in a session you start. Desktop control follows the setting below; microphone audio is transcribed locally.
          </div>
        ) : (
        <div className="space-y-2">
          <Label htmlFor="agent-prompt">System prompt</Label>
          <Textarea
            id="agent-prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={8}
            placeholder="Describe this Agent’s role and how it should respond."
          />
        </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="agent-temperature">
            Temperature
            <span className="text-muted-foreground">{temperature.toFixed(2)}</span>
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

        {!isSpecial && <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="agent-show-reasoning">Show reasoning</Label>
            <p className="text-xs text-muted-foreground">
              Display model reasoning when available.
            </p>
          </div>
          <Switch
            id="agent-show-reasoning"
            checked={showReasoning}
            onCheckedChange={setShowReasoning}
          />
        </div>}

        <p className="text-xs text-muted-foreground">
          Changes apply to this Agent in future replies and chats.
        </p>
        {error && <div role="alert" className="text-sm text-destructive">{error}</div>}
      </div>

      <div className="shrink-0 border-t border-border p-4">
        <Button
          onClick={() => void save()}
          disabled={saving || !name.trim() || !providerId || !model.trim()}
          className="w-full"
        >
          {saving && <Loader2 className="animate-spin" />}
          {saving ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </aside>
  );
}
