import { useId } from "react";
import { cn } from "cn";
import {
  getAgentAvatarStyle,
  normalizeYarnColor,
  type AgentAvatarStyle,
} from "./agentAvatars";

type AgentAvatarProps = {
  name?: string;
  color?: string;
  avatarStyle?: string;
  size?: number;
  animated?: boolean;
  className?: string;
};

function blinkOffset(name: string): number {
  return [...name].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 5100;
}

const FACE_EYES: Record<AgentAvatarStyle, [[number, number], [number, number]]> = {
  ball: [[43, 48], [57, 48]],
  skein: [[43, 49], [57, 49]],
  cake: [[43, 45], [57, 45]],
  cone: [[43, 48], [57, 48]],
  megathread: [[43, 48], [57, 48]],
};

export default function AgentAvatar({
  name = "Agent",
  color,
  avatarStyle,
  size = 28,
  animated = true,
  className,
}: AgentAvatarProps) {
  const style = getAgentAvatarStyle(avatarStyle);
  const asset = {
    ball: "/agent-faces/yarn-ball.webp",
    skein: "/agent-faces/skein.webp",
    cake: "/agent-faces/yarn-cake.webp",
    cone: "/agent-faces/cone.webp",
    megathread: "/agent-faces/megathread.webp",
  }[style];
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const eyeFill = `agent-eye-fill-${id}`;
  const eyeShadow = `agent-eye-shadow-${id}`;
  const yarnColor = normalizeYarnColor(color);

  return (
    <span
      aria-hidden="true"
      className={cn("agent-avatar relative isolate inline-block shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <span
        className="agent-avatar__tint absolute inset-0"
        style={{
          backgroundColor: yarnColor,
          maskImage: `url("${asset}")`,
          WebkitMaskImage: `url("${asset}")`,
        }}
      />
      <img
        className="agent-avatar__wool absolute inset-0 size-full object-contain"
        src={asset}
        alt=""
        draggable={false}
        style={{ filter: "grayscale(1) contrast(1.04)", mixBlendMode: "multiply" }}
      />
      <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100">
        <defs>
          <radialGradient id={eyeFill} cx="31%" cy="23%" r="82%">
            <stop offset="0%" stopColor="#fffdf4" />
            <stop offset="53%" stopColor="#f7e9cf" />
            <stop offset="100%" stopColor="#caa980" />
          </radialGradient>
          <filter id={eyeShadow} x="-55%" y="-55%" width="210%" height="220%">
            <feDropShadow dx="0" dy="1.6" stdDeviation="1.2" floodColor="#2b1631" floodOpacity="0.42" />
          </filter>
        </defs>
        <g
          className={cn("agent-avatar__eyes", animated && "agent-avatar__eyes--animated")}
          style={animated ? { animationDelay: `-${blinkOffset(name)}ms` } : undefined}
        >
          {FACE_EYES[style].map(([x, y]) => (
            <g key={`${x}-${y}`} filter={`url(#${eyeShadow})`}>
              <circle cx={x} cy={y} r="7.1" fill={`url(#${eyeFill})`} />
              <ellipse cx={x + 0.35} cy={y + 0.8} rx="2.9" ry="3.25" fill="#382c37" />
              <ellipse cx={x + 1.4} cy={y - 0.15} rx="1.15" ry="1.35" fill="#fffdf8" opacity="0.94" />
            </g>
          ))}
        </g>
      </svg>
    </span>
  );
}
