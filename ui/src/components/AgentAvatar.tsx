import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { cn } from "cn";
import { createFaceSvgMarkup, getAgentAvatarShape } from "./agentAvatars";

type AgentAvatarProps = {
  name?: string;
  color?: string;
  /** Kept as avatarStyle for compatibility with CrewBot's existing Agent API. */
  avatarStyle?: string;
  size?: number;
  animated?: boolean;
  className?: string;
};

function blinkOffset(name: string): number {
  return [...name].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 5100;
}

function updateEyeGaze(event: ReactPointerEvent<HTMLSpanElement>): void {
  if (event.pointerType === "touch") return;

  const avatar = event.currentTarget;
  const bounds = avatar.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;

  const x = Math.max(-1, Math.min(1, ((event.clientX - bounds.left) / bounds.width - 0.5) * 2));
  const y = Math.max(-1, Math.min(1, ((event.clientY - bounds.top) / bounds.height - 0.5) * 2));
  avatar.dataset.eyeTracking = "true";
  avatar.querySelectorAll<SVGGElement>(".agent-face-eye-gaze").forEach((eye) => {
    eye.style.transform = `translate(${(x * 42).toFixed(1)}%, ${(y * 38).toFixed(1)}%)`;
  });
}

function resetEyeGaze(event: ReactPointerEvent<HTMLSpanElement>): void {
  const avatar = event.currentTarget;
  delete avatar.dataset.eyeTracking;
  avatar.querySelectorAll<SVGGElement>(".agent-face-eye-gaze").forEach((eye) => {
    eye.style.removeProperty("transform");
  });
}

export default function AgentAvatar({
  name = "Agent",
  color,
  avatarStyle,
  size = 28,
  animated = true,
  className,
}: AgentAvatarProps) {
  const shape = getAgentAvatarShape(avatarStyle);
  const artwork = createFaceSvgMarkup(shape, color);

  return (
    <span
      aria-hidden="true"
      className={cn("agent-avatar relative isolate inline-block shrink-0", className)}
      style={{ width: size, height: size, "--agent-blink-delay": `-${blinkOffset(name)}ms` } as CSSProperties}
      data-agent-name={name}
      data-face-shape={shape}
      data-animated={animated ? "true" : undefined}
      onPointerEnter={updateEyeGaze}
      onPointerMove={updateEyeGaze}
      onPointerLeave={resetEyeGaze}
      onPointerCancel={resetEyeGaze}
      dangerouslySetInnerHTML={{ __html: artwork }}
    />
  );
}
