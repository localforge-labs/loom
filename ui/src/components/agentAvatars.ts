export const DEFAULT_AGENT_AVATAR_STYLE = "ball";

export const AGENT_AVATAR_STYLES = [
  { id: "ball", name: "Ball", image: "/agent-faces/yarn-ball.webp" },
  { id: "skein", name: "Skein", image: "/agent-faces/skein.webp" },
  { id: "cake", name: "Cake", image: "/agent-faces/yarn-cake.webp" },
  { id: "cone", name: "Cone", image: "/agent-faces/cone.webp" },
] as const;

export type AgentAvatarStyle = (typeof AGENT_AVATAR_STYLES)[number]["id"] | "megathread";

export const YARN_COLORS = [
  { name: "Raspberry", value: "#d94384", hue: 0 },
  { name: "Coral", value: "#ef6554", hue: 31 },
  { name: "Tangerine", value: "#f18a3c", hue: 48 },
  { name: "Marigold", value: "#ddb843", hue: 71 },
  { name: "Moss", value: "#8fc843", hue: 116 },
  { name: "Fern", value: "#42b574", hue: 173 },
  { name: "Lagoon", value: "#31b4a3", hue: 198 },
  { name: "Sky", value: "#47a8dd", hue: 224 },
  { name: "Cobalt", value: "#5578d8", hue: 248 },
  { name: "Iris", value: "#8869d8", hue: 282 },
  { name: "Orchid", value: "#bd69cb", hue: 317 },
  { name: "Plum", value: "#ca5597", hue: 349 },
] as const;

export const DEFAULT_AGENT_YARN_COLOR = YARN_COLORS[0].value;

const LEGACY_COLORS: Record<string, string> = {
  "var(--chart-1)": YARN_COLORS[0].value,
  "var(--chart-2)": YARN_COLORS[3].value,
  "var(--chart-3)": YARN_COLORS[6].value,
  "var(--chart-4)": YARN_COLORS[8].value,
  "var(--chart-5)": YARN_COLORS[10].value,
};

export function normalizeYarnColor(color?: string): string {
  if (YARN_COLORS.some((option) => option.value === color)) return color!;
  return LEGACY_COLORS[color || ""] || DEFAULT_AGENT_YARN_COLOR;
}

export function getAgentAvatarStyle(style?: string): AgentAvatarStyle {
  if (style === "megathread") return "megathread";
  return AGENT_AVATAR_STYLES.find((option) => option.id === style)?.id || "ball";
}

export function getYarnHue(color?: string): number {
  const normalized = normalizeYarnColor(color);
  return YARN_COLORS.find((option) => option.value === normalized)?.hue || 0;
}

export function getYarnColorName(color?: string): string {
  const normalized = normalizeYarnColor(color);
  return YARN_COLORS.find((option) => option.value === normalized)?.name || "Raspberry";
}
