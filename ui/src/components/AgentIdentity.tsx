import { cn } from "cn";
import { Agent } from "../api";
import { Button } from "./ui/button";
import AgentAvatar from "./AgentAvatar";

type AgentIdentityProps = {
  agent?: Agent;
  fallbackName?: string;
  fallbackColor?: string;
  fallbackAvatarStyle?: string;
  showAvatar?: boolean;
  showModel?: boolean;
  size?: "sm" | "md";
  variant?: "inline" | "chip";
  className?: string;
  onOpenAgent?: (agent: Agent) => void;
};

const modelShort = (model?: string) => (model || "").replace(/^[^/]+\//, "");

export default function AgentIdentity({
  agent,
  fallbackName,
  fallbackColor,
  fallbackAvatarStyle,
  showAvatar = true,
  showModel = false,
  size = "sm",
  variant = "inline",
  className,
  onOpenAgent,
}: AgentIdentityProps) {
  const name = agent?.name || fallbackName || "Assistant";
  const color = agent?.color || fallbackColor || "var(--primary)";
  const model = modelShort(agent?.model);
  const canOpen = !!agent && !!onOpenAgent;

  const content = (
    <>
      {showAvatar && (
        <AgentAvatar
          name={name}
          color={color}
          avatarStyle={agent?.avatar_style || fallbackAvatarStyle}
          size={size === "md" ? 30 : 23}
        />
      )}
      <span className="min-w-0 truncate text-left font-medium">{name}</span>
      {showModel && model && (
        <span className="max-w-[45%] min-w-0 truncate text-xs font-normal text-muted-foreground">{model}</span>
      )}
    </>
  );

  if (!canOpen) {
    return (
      <span
        aria-label={name}
        className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle text-left", className)}
      >
        {content}
      </span>
    );
  }

  return (
    <Button
      type="button"
      variant={variant === "chip" ? "secondary" : "ghost"}
      size={variant === "chip" || size === "md" ? "default" : "sm"}
      aria-label={`Open chat with ${name}${model ? ` using ${model}` : ""}`}
      title={`Open chat with ${name}`}
      onClick={() => onOpenAgent(agent)}
      className={cn("min-w-0 max-w-48 justify-start gap-1 px-1.5 text-left", className, "w-fit max-w-48 flex-none")}
    >
      {content}
    </Button>
  );
}
