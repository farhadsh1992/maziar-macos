// Jelly Liquid Glass — the fourth colour style (html[data-style="glass"]), next to Numenor / Green / Blue.
//
// The whole window becomes one soft surface of translucent glass over a coloured backdrop: panels, the top bar,
// dialogs, menus and OO-shee are glass of different thickness; the editor text and the PDF sit on the densest glass
// so they stay crisp. Numenor's gold stays the accent (buttons, highlights, the star).
//
// This module owns the settings (localStorage 'numenor-glass-v1', also a synced preference), the built-in and saved
// presets, and turns the settings into CSS custom properties on <html> (theme.css, "Jelly Liquid Glass", reads them).
// It also drives what CSS can't do alone: the damped-spring easing (CSS linear()), reflections that follow the
// pointer, buttons that lean toward the pointer, and the Light / Dark / Scheduled appearance.
// Reduce Motion stops the movement; Reduce Transparency makes the glass solid (theme.css).

export type GlassAppearance = 'auto' | 'light' | 'dark' | 'scheduled';

export type GlassSettings = {
  appearance: GlassAppearance;
  /** Scheduled appearance: dark from this time, light from the other (HH:MM). */
  darkFrom: string;
  lightFrom: string;
  transparency: number;   // 0–100 %
  darkness: number;       // 0–100 % (backdrop)
  brightness: number;     // 0–100 % (backdrop, 50 = unchanged)
  blur: number;           // 0–100
  saturation: number;     // 0–200 %
  tint: string;           // colour, or 'theme:…'
  tintIntensity: number;  // 0–100 %
  gradient: string[];     // two or more colours for the backdrop
  reflection: number;     // 0–100 %
  refraction: number;     // 0–100 %
  thickness: number;      // 0–100 %
  borderColor: string;
  borderWidth: number;    // 0–6 px
  borderOpacity: number;  // 0–100 %
  shadow: number;         // 0–100 %
  radius: number;         // 0–60 px
  jelly: number;          // 0–100 %
  speed: number;          // 0.25–3 ×
  dynamicReflections: boolean;
};

export type GlassPresetId = 'crystal' | 'light' | 'dark' | 'frosted' | 'midnight' | 'champagne' | 'aurora' | 'obsidian' | 'adaptive' | 'custom';
export type SavedPreset = { id: string; name: string; settings: GlassSettings };
/** How OO-shee's own glass relates to the window's (the "Dock" sync of the spec: OO-shee is Numenor's floating glass). */
export type OOsheeGlass = 'follow' | 'own';

export type GlassState = {
  v: 1;
  /** A built-in preset id, 'custom', or 'saved:<id>'. */
  preset: string;
  settings: GlassSettings;
  saved: SavedPreset[];
  ooshee: OOsheeGlass;
};

export const GLASS_KEY = 'numenor-glass-v1';
export const GLASS_EVENT = 'numenor-glass-change';
export const GLASS_CUSTOMIZE_EVENT = 'numenor-glass-customize';

const BASE: GlassSettings = {
  appearance: 'auto', darkFrom: '19:00', lightFrom: '07:00',
  transparency: 55, darkness: 0, brightness: 50, blur: 40, saturation: 150,
  tint: '#ffffff', tintIntensity: 20, gradient: ['#e8eef7', '#f6efe2', '#dfe8f3'],
  reflection: 55, refraction: 35, thickness: 40,
  borderColor: '#ffffff', borderWidth: 1, borderOpacity: 50,
  shadow: 35, radius: 16, jelly: 50, speed: 1, dynamicReflections: true
};

export const PRESETS: { id: Exclude<GlassPresetId, 'custom'>; name: string; note: string; settings: GlassSettings }[] = [
  { id: 'adaptive', name: 'Adaptive Glass', note: 'Takes Numenor’s navy and gold, light or dark with the app.', settings: {
    ...BASE, tint: 'theme:surface', tintIntensity: 45, gradient: ['theme:gold', 'theme:math', 'theme:bg'], borderColor: '#ffffff', borderOpacity: 45 } },
  { id: 'crystal', name: 'Crystal Clear', note: 'Very clear glass with fine silver reflections.', settings: {
    ...BASE, transparency: 78, blur: 30, saturation: 140, tint: '#ffffff', tintIntensity: 8, gradient: ['#dfe7f2', '#f4f6fa', '#cfd9e8'],
    reflection: 78, refraction: 50, thickness: 30, borderOpacity: 65, shadow: 25, radius: 18 } },
  { id: 'light', name: 'Light Liquid Glass', note: 'Bright, pearl-white translucent glass.', settings: {
    ...BASE, appearance: 'light', transparency: 45, tint: '#fbfaf7', tintIntensity: 40, gradient: ['#f3ede4', '#e7eef7', '#f7efe9'], reflection: 60 } },
  { id: 'dark', name: 'Dark Liquid Glass', note: 'Deep, smoky black glass with soft luminous edges.', settings: {
    ...BASE, appearance: 'dark', transparency: 42, darkness: 25, tint: '#0b0d12', tintIntensity: 55, gradient: ['#1b1f2a', '#0c0e14', '#262b38'],
    borderOpacity: 22, reflection: 35, shadow: 55 } },
  { id: 'frosted', name: 'Frosted Glass', note: 'Soft, heavily diffused glass.', settings: {
    ...BASE, transparency: 35, blur: 95, saturation: 120, tint: '#ffffff', tintIntensity: 30, reflection: 30, refraction: 15, thickness: 60 } },
  { id: 'midnight', name: 'Midnight Glass', note: 'Deep navy glass with cool blue reflections.', settings: {
    ...BASE, appearance: 'dark', transparency: 45, tint: '#0e1a2f', tintIntensity: 55, gradient: ['#0b1527', '#13294b', '#1d3b6b'],
    borderColor: '#9cc4ff', borderOpacity: 30, reflection: 45, shadow: 50 } },
  { id: 'champagne', name: 'Champagne Glass', note: 'Warm glass with soft golden highlights.', settings: {
    ...BASE, transparency: 50, tint: '#f6e7c8', tintIntensity: 35, gradient: ['#f3e3c3', '#f7efe0', '#e9cf9a'],
    borderColor: '#f0c867', borderOpacity: 60, reflection: 62 } },
  { id: 'aurora', name: 'Aurora Glass', note: 'Soft, many-coloured translucent gradients.', settings: {
    ...BASE, transparency: 62, saturation: 170, tint: '#ffffff', tintIntensity: 15, gradient: ['#7ee8c9', '#8ab4ff', '#c9a2ff', '#ffb3c7'], reflection: 60 } },
  { id: 'obsidian', name: 'Obsidian Glass', note: 'Nearly black, glossy glass with polished edges.', settings: {
    ...BASE, appearance: 'dark', transparency: 25, darkness: 40, tint: '#050507', tintIntensity: 65, gradient: ['#0a0a0c', '#16161a', '#050506'],
    reflection: 72, refraction: 55, borderOpacity: 30, shadow: 65 } }
];

export const DEFAULT_STATE: GlassState = { v: 1, preset: 'adaptive', settings: PRESETS[0].settings, saved: [], ooshee: 'follow' };

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const colour = (value: unknown, fallback: string) => (typeof value === 'string' && /^(#[0-9a-f]{3,8}|theme:[a-z]+)$/i.test(value) ? value : fallback);
const time = (value: unknown, fallback: string) => (typeof value === 'string' && /^\d{2}:\d{2}$/.test(value) ? value : fallback);

/** Every field checked, so a hand-edited or imported file can't break the page. */
export function cleanSettings(input: Partial<GlassSettings> | null | undefined, base: GlassSettings = BASE): GlassSettings {
  const s = input || {};
  const gradient = Array.isArray(s.gradient) ? s.gradient.map((c) => colour(c, '')).filter(Boolean).slice(0, 6) : [];
  return {
    appearance: (['auto', 'light', 'dark', 'scheduled'] as const).includes(s.appearance as GlassAppearance) ? s.appearance as GlassAppearance : base.appearance,
    darkFrom: time(s.darkFrom, base.darkFrom), lightFrom: time(s.lightFrom, base.lightFrom),
    transparency: clamp(s.transparency, 0, 100, base.transparency), darkness: clamp(s.darkness, 0, 100, base.darkness),
    brightness: clamp(s.brightness, 0, 100, base.brightness), blur: clamp(s.blur, 0, 100, base.blur),
    saturation: clamp(s.saturation, 0, 200, base.saturation), tint: colour(s.tint, base.tint),
    tintIntensity: clamp(s.tintIntensity, 0, 100, base.tintIntensity), gradient: gradient.length >= 2 ? gradient : base.gradient,
    reflection: clamp(s.reflection, 0, 100, base.reflection), refraction: clamp(s.refraction, 0, 100, base.refraction),
    thickness: clamp(s.thickness, 0, 100, base.thickness), borderColor: colour(s.borderColor, base.borderColor),
    borderWidth: clamp(s.borderWidth, 0, 6, base.borderWidth), borderOpacity: clamp(s.borderOpacity, 0, 100, base.borderOpacity),
    shadow: clamp(s.shadow, 0, 100, base.shadow), radius: clamp(s.radius, 0, 60, base.radius),
    jelly: clamp(s.jelly, 0, 100, base.jelly), speed: clamp(s.speed, 0.25, 3, base.speed),
    dynamicReflections: typeof s.dynamicReflections === 'boolean' ? s.dynamicReflections : base.dynamicReflections
  };
}

export function loadGlass(): GlassState {
  try {
    const raw = JSON.parse(localStorage.getItem(GLASS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return DEFAULT_STATE;
    const saved: SavedPreset[] = Array.isArray(raw.saved)
      ? raw.saved.filter((p: SavedPreset) => p && typeof p.id === 'string' && typeof p.name === 'string')
        .map((p: SavedPreset) => ({ id: p.id, name: p.name.slice(0, 60), settings: cleanSettings(p.settings) }))
      : [];
    return {
      v: 1,
      preset: typeof raw.preset === 'string' ? raw.preset : DEFAULT_STATE.preset,
      settings: cleanSettings(raw.settings, DEFAULT_STATE.settings),
      saved,
      ooshee: raw.ooshee === 'own' ? 'own' : 'follow'
    };
  } catch { return DEFAULT_STATE; }
}

export function saveGlass(state: GlassState) {
  try { localStorage.setItem(GLASS_KEY, JSON.stringify(state)); } catch { /* private mode: still applies here */ }
  applyGlass(state);
  window.dispatchEvent(new CustomEvent(GLASS_EVENT, { detail: state }));
}

export function openGlassCustomizer() { window.dispatchEvent(new CustomEvent(GLASS_CUSTOMIZE_EVENT)); }

// ── Turning settings into CSS ──

const root = () => document.documentElement;
const glassActive = () => root().dataset.style === 'glass';
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 'theme:gold' and friends: Numenor's own colours, read from the theme (so Adaptive follows light / dark). */
const THEME_TOKENS: Record<string, string> = { gold: '--nm-gold', math: '--nm-syn-math', bg: '--nm-bg-solid', surface: '--nm-surface-solid', text: '--nm-text' };
export function resolve(value: string): string {
  if (!value.startsWith('theme:')) return value;
  const token = THEME_TOKENS[value.slice(6)];
  const found = token ? getComputedStyle(root()).getPropertyValue(token).trim() : '';
  return found || '#888888';
}

function rgba(hex: string, alpha: number) {
  let h = resolve(hex).replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return `rgba(255, 255, 255, ${alpha})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha.toFixed(3)})`;
}

/**
 * A damped spring as a CSS linear() easing. damping 1 = settles without overshoot; lower = more wobble, each swing
 * smaller than the last. Sampled until the swing is under 0.5%.
 */
export function springEasing(damping: number) {
  const z = Math.min(1, Math.max(0.2, damping));
  const end = 4.6 / z; // envelope e^(−z·t) falls under 1%
  const wd = Math.sqrt(Math.max(1e-6, 1 - z * z));
  const points: string[] = [];
  const steps = 36;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * end;
    const x = z >= 0.999 ? 1 - Math.exp(-t) * (1 + t) : 1 - Math.exp(-z * t) * (Math.cos(wd * t) + (z / wd) * Math.sin(wd * t));
    points.push((i === steps ? 1 : x).toFixed(4));
  }
  return `linear(${points.join(', ')})`;
}

// Light / Dark / Scheduled force html[data-theme] while the glass style is on; Automatic leaves it alone (system or
// Maziar decides). Leaving a forced mode puts back what was there before.
let forcedTheme = false;
let previousTheme: string | null = null;
let scheduleTimer = 0;

function applyAppearance(s: GlassSettings | null) {
  const el = root();
  let mode: 'light' | 'dark' | null = null;
  if (s?.appearance === 'light' || s?.appearance === 'dark') mode = s.appearance;
  else if (s?.appearance === 'scheduled') {
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    const [dh, dm] = s.darkFrom.split(':').map(Number);
    const [lh, lm] = s.lightFrom.split(':').map(Number);
    const dark = dh * 60 + dm, light = lh * 60 + lm;
    const isDark = dark > light ? minutes >= dark || minutes < light : minutes >= dark && minutes < light;
    mode = isDark ? 'dark' : 'light';
  }
  if (mode) {
    if (!forcedTheme) { previousTheme = el.getAttribute('data-theme'); forcedTheme = true; }
    if (el.getAttribute('data-theme') !== mode) el.setAttribute('data-theme', mode);
  } else if (forcedTheme) {
    forcedTheme = false;
    if (previousTheme) el.setAttribute('data-theme', previousTheme); else el.removeAttribute('data-theme');
  }
  window.clearInterval(scheduleTimer);
  if (s?.appearance === 'scheduled') scheduleTimer = window.setInterval(() => applyAppearance(s), 60000);
}

/** The CSS variables for these settings (theme.css "Jelly Liquid Glass" reads them; the customizer's preview too). */
export function computeGlassVars(s: GlassSettings): Record<string, string> {
  const v: Record<string, string> = {};
  const alpha = Math.max(4, 100 - s.transparency);
  const thick = s.thickness / 100;
  v['--lg-alpha'] = `${alpha}%`;
  v['--lg-alpha-2'] = `${Math.min(97, alpha + 18 + thick * 12)}%`;
  v['--lg-alpha-3'] = `${Math.min(97, Math.max(86, alpha + 40))}%`;
  v['--lg-tint'] = resolve(s.tint);
  v['--lg-tint-pct'] = `${s.tintIntensity}%`;
  v['--lg-blur'] = `${(s.blur * 0.6).toFixed(1)}px`;
  v['--lg-sat'] = `${s.saturation}%`;
  v['--lg-reflect'] = (s.reflection / 100 * 0.6).toFixed(3);
  v['--lg-refract-size'] = `${(4 + s.refraction * 0.22 + thick * 10).toFixed(1)}px`;
  v['--lg-refract'] = (s.refraction / 100 * 0.45).toFixed(3);
  v['--lg-border'] = rgba(s.borderColor, s.borderOpacity / 100);
  v['--lg-border-w'] = `${s.borderWidth}px`;
  const sh = s.shadow / 100;
  v['--lg-shadow'] = `0 ${Math.round(4 + sh * 14)}px ${Math.round(14 + sh * 46)}px rgba(0, 0, 0, ${(0.05 + sh * 0.3).toFixed(3)})`;
  v['--lg-radius'] = `${s.radius}px`;
  // The backdrop: soft colour fields from the gradient, then the darkness and brightness veils.
  const colours = s.gradient.map(resolve);
  const spots = ['12% 8%', '88% 14%', '82% 92%', '10% 88%', '50% 50%', '50% 0%'];
  const fields = colours.map((c, i) => `radial-gradient(60% 55% at ${spots[i % spots.length]}, color-mix(in srgb, ${c} 72%, transparent), transparent 70%)`);
  const veil = (s.darkness / 100 * 0.75).toFixed(3);
  const light = (s.brightness - 50) / 50;
  const brightVeil = light >= 0 ? `rgba(255, 255, 255, ${(light * 0.55).toFixed(3)})` : `rgba(0, 0, 0, ${(-light * 0.55).toFixed(3)})`;
  v['--lg-scene'] = [
    `linear-gradient(${brightVeil}, ${brightVeil})`,
    `linear-gradient(rgba(0, 0, 0, ${veil}), rgba(0, 0, 0, ${veil}))`,
    ...fields,
    `linear-gradient(135deg, ${colours[0]}, ${colours[colours.length - 1]})`
  ].join(', ');
  // Motion: small things wobble more, large surfaces barely.
  const j = s.jelly / 100;
  const still = reducedMotion();
  v['--lg-spring'] = still ? 'ease' : springEasing(1 - j * 0.68);
  v['--lg-spring-soft'] = still ? 'ease' : springEasing(1 - j * 0.3);
  v['--lg-dur'] = still ? '0.01s' : `${((0.42 + j * 0.5) / s.speed).toFixed(3)}s`;
  v['--lg-dur-soft'] = still ? '0.01s' : `${((0.38 + j * 0.25) / s.speed).toFixed(3)}s`;
  v['--lg-hover'] = still ? '1' : (1 + j * 0.06).toFixed(3);
  v['--lg-press'] = still ? '1' : (1 - j * 0.08).toFixed(3);
  v['--lg-pull'] = still ? '0px' : `${(j * 3).toFixed(2)}px`;
  v['--lg-glare'] = s.dynamicReflections && !still ? (s.reflection / 100 * 0.35).toFixed(3) : '0';
  return v;
}

const VARS = Object.keys(computeGlassVars(BASE));

/** Writes the CSS variables (or removes them when another style is chosen). */
export function applyGlass(state: GlassState = loadGlass()) {
  const el = root();
  if (!glassActive()) {
    for (const name of VARS) el.style.removeProperty(name);
    el.removeAttribute('data-lg-ooshee');
    applyAppearance(null);
    return;
  }
  for (const [name, value] of Object.entries(computeGlassVars(state.settings))) el.style.setProperty(name, value);
  el.setAttribute('data-lg-ooshee', state.ooshee);
  applyAppearance(state.settings);
}

// ── Pointer: reflections that follow it, buttons that lean toward it ──

const LEANERS = '.btn, .nm-icon-btn, .icon-btn, .ios-select-trigger, .nm-style-btn, .oo-mini, .oo-action, .oo-toggle';
let frame = 0;
let lastX = 0, lastY = 0;
let leaning: HTMLElement | null = null;

function onPointerMove(event: PointerEvent) {
  if (!glassActive()) return;
  lastX = event.clientX; lastY = event.clientY;
  if (!frame) frame = requestAnimationFrame(() => {
    frame = 0;
    root().style.setProperty('--lg-mx', `${lastX}px`);
    root().style.setProperty('--lg-my', `${lastY}px`);
  });
  const target = (event.target as Element | null)?.closest?.(LEANERS) as HTMLElement | null;
  if (leaning && leaning !== target) { leaning.style.removeProperty('--lg-px'); leaning.style.removeProperty('--lg-py'); }
  leaning = target;
  if (target) {
    const box = target.getBoundingClientRect();
    const dx = (event.clientX - (box.left + box.width / 2)) / Math.max(1, box.width / 2);
    const dy = (event.clientY - (box.top + box.height / 2)) / Math.max(1, box.height / 2);
    target.style.setProperty('--lg-px', Math.max(-1, Math.min(1, dx)).toFixed(3));
    target.style.setProperty('--lg-py', Math.max(-1, Math.min(1, dy)).toFixed(3));
  }
}

let started = false;
/** Called once at start-up: applies the saved glass and keeps it in step with the style, the theme and other windows. */
export function initGlass() {
  if (started) return;
  started = true;
  applyGlass();
  // The style switches (StyleSwitch, other windows, Maziar's menu) all land on data-style; Adaptive also follows data-theme.
  let lastStyle = root().dataset.style;
  new MutationObserver(() => {
    const style = root().dataset.style;
    if (style !== lastStyle) { lastStyle = style; applyGlass(); return; }
    if (glassActive() && loadGlass().preset === 'adaptive') applyGlass();
  }).observe(root(), { attributes: true, attributeFilter: ['data-style', 'data-theme'] });
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (glassActive()) applyGlass(); });
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => { if (glassActive()) applyGlass(); });
  window.addEventListener('storage', (event) => { if (event.key === GLASS_KEY) applyGlass(); });
  document.addEventListener('pointermove', onPointerMove, { passive: true });
}
