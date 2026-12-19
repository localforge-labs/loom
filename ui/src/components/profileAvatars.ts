import { AGENT_AVATAR_STYLES, YARN_COLORS } from "./agentAvatars";

// Derive profile choices from the same style list used by Agent setup so they
// cannot drift apart as new avatar styles are added.
export const USER_AVATAR_STYLES = AGENT_AVATAR_STYLES.map(({ id }) => ({ id }));

export type UserAvatarStyle = (typeof AGENT_AVATAR_STYLES)[number]["id"];

export const DEFAULT_USER_AVATAR_STYLE: UserAvatarStyle = "ball";
export const DEFAULT_USER_AVATAR_COLOR = YARN_COLORS[0].value;

const shapes: Record<UserAvatarStyle, { body: string; clip: string; eyes: number }> = {
  ball: {
    body: '<circle cx="64" cy="64" r="43" />',
    clip: '<circle cx="64" cy="64" r="43" />',
    eyes: 63,
  },
  skein: {
    body: '<ellipse cx="64" cy="64" rx="48" ry="35" />',
    clip: '<ellipse cx="64" cy="64" rx="48" ry="35" />',
    eyes: 64,
  },
  cake: {
    body: '<path d="M22 49c0-12 19-23 42-23s42 11 42 23v28c0 13-19 24-42 24S22 90 22 77Z" /><ellipse cx="64" cy="49" rx="42" ry="23" />',
    clip: '<path d="M22 49c0-12 19-23 42-23s42 11 42 23v28c0 13-19 24-42 24S22 90 22 77Z" />',
    eyes: 67,
  },
  cone: {
    body: '<path d="M64 18C53 39 38 57 31 84c-2 8 13 17 33 17s35-9 33-17C90 57 75 39 64 18Z" />',
    clip: '<path d="M64 18C53 39 38 57 31 84c-2 8 13 17 33 17s35-9 33-17C90 57 75 39 64 18Z" />',
    eyes: 67,
  },
};

function isUserAvatarStyle(value: string): value is UserAvatarStyle {
  return USER_AVATAR_STYLES.some((style) => style.id === value);
}

export function createUserAvatarDataUrl(style: UserAvatarStyle, color: string): string {
  const safeStyle = isUserAvatarStyle(style) ? style : DEFAULT_USER_AVATAR_STYLE;
  const safeColor = YARN_COLORS.some((option) => option.value === color)
    ? color
    : DEFAULT_USER_AVATAR_COLOR;
  const shape = shapes[safeStyle];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" data-loom-avatar="v1" data-loom-style="${safeStyle}" data-loom-color="${safeColor}"><defs><radialGradient id="wool" cx="35%" cy="24%" r="82%"><stop offset="0%" stop-color="#fffdf8" stop-opacity=".58"/><stop offset="100%" stop-color="${safeColor}"/></radialGradient><filter id="shade" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#281b2e" flood-opacity=".22"/></filter><clipPath id="body">${shape.clip}</clipPath></defs><g filter="url(#shade)" fill="url(#wool)" stroke="${safeColor}" stroke-width="2">${shape.body}</g><g clip-path="url(#body)" fill="none" stroke="#fffdf8" stroke-linecap="round" opacity=".27"><path d="M21 48c19 17 66 22 89 2M19 63c23-17 63-17 91 2M22 80c24-17 60-16 83 4" stroke-width="4"/><path d="M39 27c-2 27 3 53 18 78M83 28c-4 24-1 50 10 73" stroke-width="2.5" opacity=".72"/></g><g fill="#fffaf2" stroke="none"><ellipse cx="50" cy="${shape.eyes}" rx="8" ry="9.5"/><ellipse cx="78" cy="${shape.eyes}" rx="8" ry="9.5"/></g><g fill="#382c37" stroke="none"><ellipse cx="52" cy="${shape.eyes + 1}" rx="3.5" ry="4.7"/><ellipse cx="80" cy="${shape.eyes + 1}" rx="3.5" ry="4.7"/></g><g fill="#fff" stroke="none"><circle cx="53.5" cy="${shape.eyes - 1}" r="1.5"/><circle cx="81.5" cy="${shape.eyes - 1}" r="1.5"/></g><path d="M56 81q8 8 16 0" fill="none" stroke="#513549" stroke-width="3.5" stroke-linecap="round"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function readUserAvatarPreset(image?: string | null): {
  style: UserAvatarStyle;
  color: string;
} | null {
  if (!image?.startsWith("data:image/svg+xml,")) return null;
  try {
    const svg = decodeURIComponent(image.slice(image.indexOf(",") + 1));
    const style = svg.match(/data-loom-style="([^"]+)"/)?.[1] || "";
    const color = svg.match(/data-loom-color="(#[0-9a-fA-F]{6})"/)?.[1] || "";
    if (!isUserAvatarStyle(style) || !YARN_COLORS.some((option) => option.value.toLowerCase() === color.toLowerCase())) {
      return null;
    }
    return { style, color: YARN_COLORS.find((option) => option.value.toLowerCase() === color.toLowerCase())!.value };
  } catch {
    return null;
  }
}
