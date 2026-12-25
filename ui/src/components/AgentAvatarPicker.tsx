import { Check } from "@/components/ui/icons";
import AgentAvatar from "./AgentAvatar";
import {
  AGENT_AVATAR_SHAPES,
  getAgentAvatarShape,
  getFaceColorName,
  normalizeFaceColor,
  FACE_COLORS,
} from "./agentAvatars";

export default function AgentAvatarPicker({
  name,
  color,
  avatarStyle,
  onColorChange,
  onAvatarStyleChange,
  compact = false,
}: {
  name: string;
  color: string;
  avatarStyle: string;
  onColorChange: (color: string) => void;
  onAvatarStyleChange: (style: string) => void;
  compact?: boolean;
}) {
  const selectedShape = getAgentAvatarShape(avatarStyle);
  const selectedColor = normalizeFaceColor(color);

  return (
    <section
      aria-label="Agent face"
      className="grid gap-4 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-[112px_minmax(0,1fr)]"
      style={compact ? { gridTemplateColumns: "76px minmax(0, 1fr)" } : undefined}
    >
      <div className="flex flex-col items-center justify-center rounded-lg bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/60 py-2">
        <AgentAvatar
          name={name || "New Agent"}
          color={color}
          avatarStyle={selectedShape}
          size={compact ? 66 : 100}
          className="drop-shadow-[0_5px_9px_rgba(0,0,0,0.24)]"
        />
        <span className="mt-1.5 max-w-full truncate text-xs font-medium text-muted-foreground">
          {name.trim() || "New Agent"}
        </span>
      </div>

      <div className="min-w-0 space-y-3">
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-muted-foreground">Color</legend>
          <div className="flex flex-wrap gap-1.5">
            {FACE_COLORS.map((option) => {
              const selected = selectedColor === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onColorChange(option.value)}
                  aria-label={`Choose ${option.name} face color`}
                  aria-pressed={selected}
                  title={option.name}
                  className={`flex size-6 items-center justify-center rounded-full border border-foreground/15 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                    selected ? "ring-2 ring-ring ring-offset-2 ring-offset-background" : ""
                  }`}
                  style={{ backgroundColor: option.value }}
                >
                  {selected && <Check className="size-3 text-white drop-shadow" />}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">{getFaceColorName(color)}</p>
        </fieldset>

        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-muted-foreground">Shape</legend>
          <div className="grid grid-cols-3 gap-1.5">
            {AGENT_AVATAR_SHAPES.map((option) => {
              const selected = selectedShape === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onAvatarStyleChange(option.id)}
                  aria-label={`Choose ${option.name} face shape`}
                  aria-pressed={selected}
                  title={option.name}
                  className={`relative flex min-w-0 items-center justify-center rounded-lg border px-1 py-1 transition-colors hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected ? "border-primary bg-accent/70 shadow-sm" : "border-transparent"
                  }`}
                >
                  <AgentAvatar
                    name={name || "New Agent"}
                    color={color}
                    avatarStyle={option.id}
                    size={compact ? 34 : 42}
                  />
                  <span className="sr-only">{option.name}</span>
                  {selected && (
                    <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border border-background bg-primary text-primary-foreground shadow-sm">
                      <Check className="size-2.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>
    </section>
  );
}
