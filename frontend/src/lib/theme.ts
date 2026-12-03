export interface WorkspaceThemeColors {
  presetId: string;
  primary: string;
  info: string;
  background: string;
}

export interface ThemeColorPreset {
  id: string;
  name: string;
  colors: WorkspaceThemeColors;
}

export const DEFAULT_THEME_COLORS: WorkspaceThemeColors = {
  presetId: 'violet-graphite',
  primary: '#8B5CF6',
  info: '#38BDF8',
  background: '#08090F',
};

export const THEME_COLOR_PRESETS: ThemeColorPreset[] = [
  {
    id: 'violet-graphite',
    name: 'Violet Graphite',
    colors: DEFAULT_THEME_COLORS,
  },
  {
    id: 'emerald-obsidian',
    name: 'Emerald Obsidian',
    colors: {
      presetId: 'emerald-obsidian',
      primary: '#10B981',
      info: '#38BDF8',
      background: '#070C0B',
    },
  },
  {
    id: 'cyan-midnight',
    name: 'Cyan Midnight',
    colors: {
      presetId: 'cyan-midnight',
      primary: '#06B6D4',
      info: '#818CF8',
      background: '#070A12',
    },
  },
  {
    id: 'amber-carbon',
    name: 'Amber Carbon',
    colors: {
      presetId: 'amber-carbon',
      primary: '#F59E0B',
      info: '#38BDF8',
      background: '#0C0A08',
    },
  },
  {
    id: 'rose-onyx',
    name: 'Rose Onyx',
    colors: {
      presetId: 'rose-onyx',
      primary: '#F43F5E',
      info: '#A78BFA',
      background: '#0D080C',
    },
  },
];

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function normalizeHexColor(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim().toUpperCase();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const r = Math.round(r1 * (1 - w) + r2 * w);
  const g = Math.round(g1 * (1 - w) + g2 * w);
  const b = Math.round(b1 * (1 - w) + b2 * w);
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function rgbaFromHex(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Applies user-selected workspace theme colors cleanly onto document root CSS variables
 * so Tailwind tokens and Kairo smoked-glass surfaces update live across all routes.
 */
export function applyWorkspaceThemeColors(colors: WorkspaceThemeColors): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const primary = normalizeHexColor(colors.primary, DEFAULT_THEME_COLORS.primary);
  const info = normalizeHexColor(colors.info, DEFAULT_THEME_COLORS.info);
  const background = normalizeHexColor(colors.background, DEFAULT_THEME_COLORS.background);

  const [bgR, bgG, bgB] = hexToRgb(background);
  const clamp = (n: number) => Math.max(0, Math.min(255, n));

  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-hover', mixHex(primary, '#FFFFFF', 0.16));
  root.style.setProperty('--primary-muted', rgbaFromHex(primary, 0.15));
  root.style.setProperty('--info', info);
  root.style.setProperty('--background', background);
  root.style.setProperty(
    '--sidebar',
    `rgba(${clamp(bgR + 5)}, ${clamp(bgG + 6)}, ${clamp(bgB + 12)}, 0.74)`,
  );
  root.style.setProperty(
    '--surface',
    `rgba(${clamp(bgR + 12)}, ${clamp(bgG + 13)}, ${clamp(bgB + 22)}, 0.64)`,
  );
  root.style.setProperty(
    '--surface-elevated',
    `rgba(${clamp(bgR + 20)}, ${clamp(bgG + 22)}, ${clamp(bgB + 34)}, 0.78)`,
  );
  root.style.setProperty(
    '--surface-hover',
    `rgba(${clamp(bgR + 32)}, ${clamp(bgG + 34)}, ${clamp(bgB + 48)}, 0.72)`,
  );
  root.style.setProperty(
    '--surface-lowest',
    `rgba(${clamp(bgR + 2)}, ${clamp(bgG + 3)}, ${clamp(bgB + 8)}, 0.74)`,
  );
}
