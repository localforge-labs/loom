import {
  AGENT_AVATAR_SHAPES,
  DEFAULT_AGENT_AVATAR_SHAPE,
  DEFAULT_AGENT_FACE_COLOR,
  createFaceSvgMarkup,
  getAgentAvatarShape,
  normalizeFaceColor,
} from "./agentAvatars";

// Profile presets use the same geometry and facial layout as Agent avatars.
export const USER_AVATAR_STYLES = AGENT_AVATAR_SHAPES;
export type UserAvatarStyle = (typeof AGENT_AVATAR_SHAPES)[number]["id"];
export const DEFAULT_USER_AVATAR_STYLE: UserAvatarStyle = DEFAULT_AGENT_AVATAR_SHAPE;
export const DEFAULT_USER_AVATAR_COLOR = DEFAULT_AGENT_FACE_COLOR;

export function createUserAvatarDataUrl(style: UserAvatarStyle, color: string): string {
  const safeStyle = getAgentAvatarShape(style);
  const safeColor = normalizeFaceColor(color);
  const svg = createFaceSvgMarkup(safeStyle, safeColor)
    .replace('<svg ', '<svg data-crewbot-avatar="v8" ')
    .replace(`data-face-shape="${safeStyle}"`, `data-face-shape="${safeStyle}" data-crewbot-style="${safeStyle}"`)
    .replace(`data-face-color="${safeColor}"`, `data-face-color="${safeColor}" data-crewbot-color="${safeColor}"`);
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function readUserAvatarPreset(image?: string | null): {
  style: UserAvatarStyle;
  color: string;
} | null {
  if (!image?.startsWith("data:image/svg+xml,")) return null;
  try {
    const svg = decodeURIComponent(image.slice(image.indexOf(",") + 1));
    const style = svg.match(/data-crewbot-style="([^"]+)"/)?.[1] || "";
    const color = svg.match(/data-crewbot-color="(#[0-9a-fA-F]{6})"/)?.[1] || "";
    if (!style || !color) return null;
    return { style: getAgentAvatarShape(style), color: normalizeFaceColor(color) };
  } catch {
    return null;
  }
}
