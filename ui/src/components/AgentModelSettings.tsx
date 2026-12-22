import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Agent, Provider } from "../api";

export type AgentModelConfig = Pick<
  Agent,
  "provider_id" | "model" | "system_prompt" | "temperature" | "supports_images" | "show_reasoning"
>;

export default function AgentModelSettings({
  agent,
  providers,
  screenControlToggle,
  screenControlId,
  onSave,
}: {
  agent: Agent;
  providers: Provider[];
  screenControlToggle?: ReactNode;
  screenControlId?: string;
  onSave: (payload: AgentModelConfig) => Promise<void>;
}) {
  const [providerId, setProviderId] = useState(agent.provider_id);
  const [model, setModel] = useState(agent.model);
  const [systemPrompt, setSystemPrompt] = useState(agent.system_prompt);
  const [temperature, setTemperature] = useState(agent.temperature ?? 0.7);
  const [supportsImages, setSupportsImages] = useState(Boolean(agent.supports_images));
  const [showReasoning, setShowReasoning] = useState(agent.show_reasoning);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setProviderId(agent.provider_id);
    setModel(agent.model);
    setSystemPrompt(agent.system_prompt);
    setTemperature(agent.temperature ?? 0.7);
    setSupportsImages(Boolean(agent.supports_images));
    setShowReasoning(agent.show_reasoning);
  }, [agent.id, agent.provider_id, agent.model, agent.system_prompt, agent.temperature, agent.supports_images, agent.show_reasoning]);

  const provider = providers.find((item) => item.id === providerId);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave({
        provider_id: providerId,
        model: model.trim(),
        system_prompt: systemPrompt,
        temperature,
        supports_images: supportsImages,
        show_reasoning: showReasoning,
      });
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not save Agent configuration.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="space-y-2">
        <Label htmlFor={`chat-agent-provider-${agent.id}`}>Provider</Label>
        <Select
          value={providerId}
          onValueChange={(value) => {
            if (!value) return;
            setProviderId(value);
            const next = providers.find((item) => item.id === value);
            if (next && !next.models.includes(model)) setModel(next.models[0] || "");
          }}
        >
          <SelectTrigger id={`chat-agent-provider-${agent.id}`} className="w-full">
            <SelectValue>{provider?.name || "Select provider"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {providers.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`chat-agent-model-${agent.id}`}>Model</Label>
        <Input
          id={`chat-agent-model-${agent.id}`}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          list={`chat-agent-models-${agent.id}`}
          placeholder="Model ID"
          spellCheck={false}
        />
        <datalist id={`chat-agent-models-${agent.id}`}>
          {(provider?.models || []).map((item) => <option key={item} value={item} />)}
        </datalist>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`chat-agent-temperature-${agent.id}`}>Temperature</Label>
        <Input
          id={`chat-agent-temperature-${agent.id}`}
          type="number"
          min={0}
          max={1.5}
          step={0.1}
          value={temperature}
          onChange={(event) => setTemperature(Math.max(0, Math.min(1.5, Number(event.target.value))))}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor={`chat-agent-system-prompt-${agent.id}`}>Agent system prompt</Label>
        <Textarea
          id={`chat-agent-system-prompt-${agent.id}`}
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value)}
          rows={5}
        />
      </div>

      <div className="space-y-2 rounded-lg border border-border p-3">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`chat-agent-images-${agent.id}`}>Image input</Label>
          <Switch id={`chat-agent-images-${agent.id}`} checked={supportsImages} onCheckedChange={setSupportsImages} />
        </div>
        <p className="text-xs text-muted-foreground">Enable when this model accepts images.</p>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
          <Label htmlFor={`chat-agent-reasoning-${agent.id}`}>Show reasoning</Label>
          <Switch id={`chat-agent-reasoning-${agent.id}`} checked={showReasoning} onCheckedChange={setShowReasoning} />
        </div>
        {screenControlToggle && (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
            <Label htmlFor={screenControlId}>Allow mouse and keyboard</Label>
            {screenControlToggle}
          </div>
        )}
      </div>

      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      <Button type="button" variant="outline" size="sm" onClick={() => void save()} disabled={saving || !providerId || !model.trim()} className="w-full">
        {saving ? "Saving Agent…" : "Save Agent configuration"}
      </Button>
    </div>
  );
}
