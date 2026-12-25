import plushCircle from "../assets/agent-plush/circle.webp?inline";
import plushRoundedSquare from "../assets/agent-plush/rounded-square.webp?inline";
import plushSquare from "../assets/agent-plush/square.webp?inline";
import plushTriangle from "../assets/agent-plush/triangle.webp?inline";
import plushDiamond from "../assets/agent-plush/diamond.webp?inline";
import plushStar from "../assets/agent-plush/star.webp?inline";
import plushHexagon from "../assets/agent-plush/hexagon.webp?inline";
import plushOctagon from "../assets/agent-plush/octagon.webp?inline";
import plushCapsule from "../assets/agent-plush/capsule.webp?inline";

export const DEFAULT_AGENT_AVATAR_SHAPE = "circle";
// Existing API and database fields are still named avatar_style.
export const DEFAULT_AGENT_AVATAR_STYLE = DEFAULT_AGENT_AVATAR_SHAPE;

/** CrewBot's velvet-fur geometric shells. Facial features are shared across every silhouette. */
export const AGENT_AVATAR_SHAPES = [
  { id: "circle", name: "Circle" },
  { id: "rounded-square", name: "Rounded square" },
  { id: "square", name: "Square" },
  { id: "triangle", name: "Triangle" },
  { id: "diamond", name: "Diamond" },
  { id: "star", name: "Star" },
  { id: "hexagon", name: "Hexagon" },
  { id: "octagon", name: "Octagon" },
  { id: "capsule", name: "Capsule" },
] as const;

export type AgentAvatarShape = (typeof AGENT_AVATAR_SHAPES)[number]["id"];

const AVATAR_SPRITES: Record<AgentAvatarShape, string> = {
  circle: plushCircle,
  "rounded-square": plushRoundedSquare,
  square: plushSquare,
  triangle: plushTriangle,
  diamond: plushDiamond,
  star: plushStar,
  hexagon: plushHexagon,
  octagon: plushOctagon,
  capsule: plushCapsule,
};

export const FACE_COLORS = [
  { name: "Ocean", value: "#3d788e", saturation: 0.54 },
  { name: "Indigo", value: "#586fd0", saturation: 0.72 },
  { name: "Violet", value: "#7059c9", saturation: 0.78 },
  { name: "Emerald", value: "#398d70", saturation: 0.63 },
  { name: "Amber", value: "#b97a32", saturation: 0.68 },
  { name: "Coral", value: "#c35d55", saturation: 0.68 },
  { name: "Rose", value: "#b95c88", saturation: 0.68 },
  { name: "Slate", value: "#657c91", saturation: 0.39 },
] as const;

export const DEFAULT_AGENT_FACE_COLOR = FACE_COLORS[2].value;

const LEGACY_COLORS: Record<string, string> = {
  // Preserve the older palettes as the closest current selectable face tones.
  "#218da8": FACE_COLORS[0].value,
  "#855fc1": FACE_COLORS[2].value,
  "#d8c3a0": FACE_COLORS[4].value,
  "#a9b2bc": FACE_COLORS[7].value,
  "#a77a5e": FACE_COLORS[4].value,
  "#636971": FACE_COLORS[7].value,
  "#c79458": FACE_COLORS[4].value,
  "#eee2ca": FACE_COLORS[4].value,
  "#87939b": FACE_COLORS[7].value,
  "#805b4b": FACE_COLORS[4].value,
  "#d94384": FACE_COLORS[6].value,
  "#ef6554": FACE_COLORS[5].value,
  "#f18a3c": FACE_COLORS[4].value,
  "#ddb843": FACE_COLORS[4].value,
  "#8fc843": FACE_COLORS[3].value,
  "#42b574": FACE_COLORS[3].value,
  "#31b4a3": FACE_COLORS[0].value,
  "#47a8dd": FACE_COLORS[0].value,
  "#5578d8": FACE_COLORS[1].value,
  "#8869d8": FACE_COLORS[2].value,
  "#bd69cb": FACE_COLORS[2].value,
  "#ca5597": FACE_COLORS[6].value,
  "var(--chart-1)": FACE_COLORS[0].value,
  "var(--chart-2)": FACE_COLORS[4].value,
  "var(--chart-3)": FACE_COLORS[4].value,
  "var(--chart-4)": FACE_COLORS[5].value,
  "var(--chart-5)": FACE_COLORS[1].value,
};

const LEGACY_SHAPES: Record<string, AgentAvatarShape> = {
  ball: "circle",
  skein: "star",
  cake: "hexagon",
  cone: "triangle",
  megathread: "circle",
  calm: "circle",
  curious: "diamond",
  focused: "octagon",
  friendly: "capsule",
};

export function normalizeFaceColor(color?: string): string {
  if (!color) return DEFAULT_AGENT_FACE_COLOR;
  const normalized = color.toLowerCase();
  return FACE_COLORS.find((option) => option.value === normalized)?.value
    || LEGACY_COLORS[normalized]
    || DEFAULT_AGENT_FACE_COLOR;
}

export function getAgentAvatarShape(shape?: string): AgentAvatarShape {
  if (AGENT_AVATAR_SHAPES.some((option) => option.id === shape)) {
    return shape as AgentAvatarShape;
  }
  return LEGACY_SHAPES[shape || ""] || DEFAULT_AGENT_AVATAR_SHAPE;
}

export function getFaceTheme(color?: string) {
  const normalized = normalizeFaceColor(color);
  return FACE_COLORS.find((option) => option.value === normalized) || FACE_COLORS[0];
}

export function getFaceColorName(color?: string): string {
  return getFaceTheme(color).name;
}

function hueOf(hex: string): number {
  const red = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const green = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const blue = Number.parseInt(hex.slice(5, 7), 16) / 255;
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  if (delta === 0) return 0;
  let hue: number;
  if (maximum === red) hue = ((green - blue) / delta) % 6;
  else if (maximum === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  return ((hue * 60) + 360) % 360;
}

function spriteHueRotation(color: string): number {
  const theme = getFaceTheme(color);
  // The shell artwork is deep indigo-violet (about 250 degrees). Hue rotation keeps
  // its velvet lighting and fiber detail while allowing all shapes to share one palette.
  return Math.round(hueOf(theme.value) - 250);
}

/** Self-contained SVG so stored profile presets keep their fur after an update. */
export function createFaceSvgMarkup(shape?: string, color?: string) {
  const normalizedShape = getAgentAvatarShape(shape);
  const theme = getFaceTheme(color);
  const shell = AVATAR_SPRITES[normalizedShape];
  const tintId = `agent-face-tint-${theme.value.slice(1)}`;
  const hueRotation = spriteHueRotation(theme.value);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-face-shape="${normalizedShape}" data-face-color="${theme.value}" data-face-eye-style="soft-pills-v1">
    <defs><filter id="${tintId}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feColorMatrix type="hueRotate" values="${hueRotation}"/><feColorMatrix type="saturate" values="${theme.saturation}"/></filter></defs>
    <image class="agent-face-shell" x="0" y="0" width="100" height="100" href="${shell}" preserveAspectRatio="xMidYMid meet" filter="url(#${tintId})"/>
    <g class="agent-face-eyes">
      <g class="agent-face-eye agent-face-eye--left" transform="rotate(-8 40.5 45)">
        <g class="agent-face-eye-gaze"><ellipse class="agent-face-eye-blink" cx="40.5" cy="45" rx="4.1" ry="5.7" fill="#f0ebff"/></g>
      </g>
      <g class="agent-face-eye agent-face-eye--right" transform="rotate(6 59.5 44.5)">
        <g class="agent-face-eye-gaze"><ellipse class="agent-face-eye-blink" cx="59.5" cy="44.5" rx="3.8" ry="5.4" fill="#f0ebff"/></g>
      </g>
    </g>
  </svg>`;
}
