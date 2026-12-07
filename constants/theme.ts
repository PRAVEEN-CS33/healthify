import { Platform, StyleSheet } from 'react-native';

/**
 * App theming.
 *
 * Screens keep writing `COLORS.text` / `styles.card` as before; both are proxies
 * that resolve against the active mode, so flipping the theme restyles every
 * screen without each file threading a theme object through its components.
 * Dark palette follows ChatGPT's dark UI (#171717 / #212121 / #2F2F2F, #ECECEC text).
 */
export type ThemeMode = 'light' | 'dark';

const LIGHT = {
  primary: '#950EDB',
  bg: '#F5F5F5',
  white: '#FFFFFF',      // true white: text/icons on colored buttons (both modes)
  surface: '#FFFFFF',    // card / sheet surface
  surface2: '#FAFAFA',   // inputs, inset surfaces
  surface3: '#F3F4F6',   // segmented controls, chips
  borderLight: '#F0F0F0',
  border: '#E5E7EB',
  gray300: '#D1D5DB',
  muted: '#9CA3AF',
  subtext2: '#9CA3AF',
  subtext: '#6B7280',
  slate: '#334155',
  text: '#1A1A1A',
  lightOrange: '#F3E8FF',
  lightPurple: '#F3E8FF',
  chartBg: '#F3EAFD',
  tint: '#FAF5FF',
  purple200: '#E9D5F5',
  purple300: '#D8B4FE',
  purple400: '#C4B5FD',
  green: '#2D9B6F',
  greenBg: '#DCFCE7',
  greenBorder: '#BBF7D0',
  red: '#DC2626',
  redBg: '#FEE2E2',
  redBorder: '#FECACA',
  danger: '#EF4444',
  amber: '#D97706',
  amberBg: '#FEF3C7',
  amberBorder: '#FDE68A',
  brown: '#78350F',
  orange: '#EA580C',
  orangeBg: '#FFEDD5',
  blue: '#3B82F6',
  yellow: '#D946EF',
  overlay: 'rgba(0,0,0,0.35)',
  scrim: 'rgba(245,245,245,0.86)',   // page-coloured veil behind transient popovers
  toastBg: '#000000',
};

const DARK: typeof LIGHT = {
  ...LIGHT,
  primary: '#B06BF0',
  bg: '#171717',
  surface: '#212121',
  surface2: '#262626',
  surface3: '#2F2F2F',
  borderLight: '#303030',
  border: '#3A3A3A',
  gray300: '#555555',
  muted: '#8E8E8E',
  subtext2: '#8E8E8E',
  subtext: '#B4B4B4',
  slate: '#C8C8C8',
  text: '#ECECEC',
  lightOrange: '#3B2A52',
  lightPurple: '#3B2A52',
  chartBg: '#2A2238',
  tint: '#2A2333',
  purple200: '#4C3A63',
  purple300: '#6B4F96',
  purple400: '#7C64B0',
  green: '#3FB984',
  greenBg: '#1F3A2C',
  greenBorder: '#2F5E42',
  red: '#F06565',
  redBg: '#4A2426',
  redBorder: '#6B3030',
  amber: '#F0A93B',
  amberBg: '#3F3418',
  amberBorder: '#6B5420',
  brown: '#F2C078',
  orange: '#F58A4B',
  orangeBg: '#4A2E1C',
  overlay: 'rgba(0,0,0,0.6)',
  scrim: 'rgba(23,23,23,0.86)',
  toastBg: '#2F2F2F',
};

export type Palette = typeof LIGHT;
const PALETTES: Record<ThemeMode, Palette> = { light: LIGHT, dark: DARK };

// ── Mode store (synchronous, so proxies can read it during render) ───────────
let mode: ThemeMode = 'light';
const listeners = new Set<() => void>();

export const getThemeMode = () => mode;
export const setThemeMode = (next: ThemeMode) => {
  if (mode === next) return;
  mode = next;
  listeners.forEach(l => l());
};
export const subscribeTheme = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
export const paletteFor = (m: ThemeMode = mode) => PALETTES[m];

/**
 * A palette whose values follow the active theme. `extra` overrides apply in
 * both modes (for a screen-specific accent).
 */
export function themedColors<T extends Record<string, string> = Record<never, string>>(extra?: T): Palette & T {
  const ex = (extra || {}) as Record<string, string>;
  return new Proxy({} as Palette & T, {
    get: (_t, k) => (typeof k === 'string' && k in ex ? ex[k] : (PALETTES[mode] as any)[k]),
    has: (_t, k) => typeof k === 'string' && (k in ex || k in LIGHT),
    ownKeys: () => Array.from(new Set([...Object.keys(LIGHT), ...Object.keys(ex)])),
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
}

/**
 * Lazily build a StyleSheet per theme. The factory runs the first time a style
 * is read under each mode, so `COLORS.x` inside it picks up that mode's values.
 */
export function themedStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(factory: () => T): T {
  const cache: Partial<Record<ThemeMode, T>> = {};
  const resolve = () => (cache[mode] ??= factory());
  return new Proxy({} as T, {
    get: (_t, k) => (resolve() as any)[k],
    has: (_t, k) => k in (resolve() as any),
    ownKeys: () => Reflect.ownKeys(resolve() as any),
    getOwnPropertyDescriptor: (_t, k) => Object.getOwnPropertyDescriptor(resolve() as any, k),
  });
}

// ── Expo template exports (kept for the template's themed-* components) ──────

const tintColorLight = '#0a7ea4';
const tintColorDark = '#fff';

export const Colors = {
  light: {
    text: '#11181C',
    background: '#fff',
    tint: tintColorLight,
    icon: '#687076',
    tabIconDefault: '#687076',
    tabIconSelected: tintColorLight,
  },
  dark: {
    text: '#ECEDEE',
    background: '#151718',
    tint: tintColorDark,
    icon: '#9BA1A6',
    tabIconDefault: '#9BA1A6',
    tabIconSelected: tintColorDark,
  },
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
