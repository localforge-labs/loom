import { Check } from "@/components/ui/icons";
import AgentAvatar from "./AgentAvatar";
import {
  AGENT_AVATAR_STYLES,
  getAgentAvatarStyle,
  getYarnColorName,
  YARN_COLORS,
} from "./agentAvatars";

const MEGATHREAD_FACE_STYLE = {
  id: "megathread",
  name: "Loop",
  image: "/agent-faces/megathread.webp",
} as const;

export default function AgentAvatarPicker({
  name,
  color,
  avatarStyle,
  onColorChange,
  onAvatarStyleChange,
  compact = false,
  includeMegathreadStyle = false,
}: {
  name: string;
  color: string;
  avatarStyle: string;
  onColorChange: (color: string) => void;
  onAvatarStyleChange: (style: string) => void;
  compact?: boolean;
  includeMegathreadStyle?: boolean;
}) {
  const selectedStyle = getAgentAvatarStyle(avatarStyle);
  const styles = includeMegathreadStyle
    ? [...AGENT_AVATAR_STYLES, MEGATHREAD_FACE_STYLE]
    : AGENT_AVATAR_STYLES;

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
          avatarStyle={selectedStyle}
          size={compact ? 66 : 100}
          className="drop-shadow-[0_5px_9px_rgba(0,0,0,0.24)]"
        />
        <span className="mt-1.5 max-w-full truncate text-xs font-medium text-muted-foreground">
          {name.trim() || "New Agent"}
        </span>
      </div>

      <div className="min-w-0 space-y-3">
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-muted-foreground">Agent color</legend>
          <div className="flex flex-wrap gap-1.5">
            {YARN_COLORS.map((option) => {
              const selected = color === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onColorChange(option.value)}
                  aria-label={`Choose ${option.name} avatar color`}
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
          <p className="text-[11px] text-muted-foreground">{getYarnColorName(color)} color</p>
        </fieldset>

        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-muted-foreground">Agent look</legend>
          <div className={`grid gap-1.5 ${includeMegathreadStyle ? "grid-cols-5" : "grid-cols-4"}`}>
            {styles.map((option) => {
              const selected = selectedStyle === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onAvatarStyleChange(option.id)}
                  aria-label={`Choose ${option.name} avatar style`}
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
                    animated={false}
                  />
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
