// OO-shee's floating icon, drawn on a canvas in a 100 × 100 box (like Ishtar's DockOrbitRing, which the Orbit Ring
// follows: a gradient ring with a soft halo, a light travelling round it with a 60-point trail over the 120° behind
// its head, and a breathing mist inside). The Númenor star (the gold four-point star of the logo) sits in the middle.
//
// Styles: 'orbit' (above), 'sun' (a procedural sun — a glowing core with a turning, flickering corona), 'star'
// (the star alone, still). The animation follows OO-shee's state (spec §16): idle = slow orbit, listening = pulse,
// thinking = faster orbit, searching = particles flying out, retrieving = particles flying in, editing = rhythmic
// pulses, compiling = a segmented ring, approval = a gentle steady glow, done = a brief illumination,
// error = a red warning pulse. With "reduce motion" (system setting) or animations off, one still frame is drawn.
import { useEffect, useRef } from 'react';
import type { ActivityState } from './api';

export type IconStyle = 'orbit' | 'sun' | 'star';
export type IconColours = 'numenor' | 'prism' | 'solar' | 'aurora';

type Palette = { ice: string; blue: string; violet: string; rose: string; core: string };

function palette(colours: IconColours, dark: boolean): Palette {
  switch (colours) {
    case 'prism': return { ice: dark ? '#90faff' : '#1578ee', blue: dark ? '#438dfa' : '#2172f6', violet: '#a269ff', rose: '#ff8bbc', core: dark ? '#f7fdff' : '#ffffff' };
    case 'solar': return { ice: dark ? '#ffda8a' : '#d36a13', blue: dark ? '#f99a35' : '#c65e00', violet: '#f07834', rose: '#ffd776', core: dark ? '#f7fdff' : '#ffffff' };
    case 'aurora': return { ice: dark ? '#6affeb' : '#037d8d', blue: dark ? '#1098cc' : '#037abe', violet: '#29c8c0', rose: '#a9ffe6', core: dark ? '#f7fdff' : '#ffffff' };
    default: // Númenor: the logo's gold and ivory on navy.
      return { ice: dark ? '#ffe7a6' : '#b8860b', blue: dark ? '#f0c867' : '#d9a53a', violet: dark ? '#c99a3c' : '#8a6410', rose: '#f6efe0', core: '#fffaf0' };
  }
}

const WARN = '#ff5a36';

function rgba(hex: string, alpha: number) {
  const value = hex.replace('#', '');
  const n = parseInt(value.length === 3 ? value.split('').map((c) => c + c).join('') : value, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, alpha))})`;
}

/** The Númenor star: a four-point star with concave sides, points on the axes. */
function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number) {
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 - Math.PI / 2;
    const tip = [cx + Math.cos(a) * outer, cy + Math.sin(a) * outer];
    const next = a + Math.PI / 2;
    const tipNext = [cx + Math.cos(next) * outer, cy + Math.sin(next) * outer];
    const mid = a + Math.PI / 4;
    const control = [cx + Math.cos(mid) * inner, cy + Math.sin(mid) * inner];
    if (i === 0) ctx.moveTo(tip[0], tip[1]);
    ctx.quadraticCurveTo(control[0], control[1], tipNext[0], tipNext[1]);
  }
  ctx.closePath();
}

function drawStar(ctx: CanvasRenderingContext2D, p: Palette, glow: number, light: number, dark: boolean, warn: number) {
  // A navy disc (the logo's tile) with the gold star.
  const disc = ctx.createRadialGradient(50, 47, 2, 50, 50, 17);
  disc.addColorStop(0, dark ? '#1d3052' : '#1d2d4c');
  disc.addColorStop(1, dark ? '#0b1527' : '#13213a');
  ctx.beginPath();
  ctx.arc(50, 50, 16.5, 0, Math.PI * 2);
  ctx.fillStyle = disc;
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = rgba(p.blue, 0.55);
  ctx.stroke();
  if (glow > 0.01 || light > 0) {
    const halo = ctx.createRadialGradient(50, 50, 0, 50, 50, 15);
    halo.addColorStop(0, rgba(warn > 0 ? WARN : '#f0c867', (0.45 * glow + 0.5 * light) * (warn > 0 ? 1 : 1)));
    halo.addColorStop(1, rgba('#f0c867', 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(50, 50, 15, 0, Math.PI * 2);
    ctx.fill();
  }
  const gold = ctx.createLinearGradient(40, 38, 60, 62);
  gold.addColorStop(0, '#fff1c4');
  gold.addColorStop(0.45, '#f0c867');
  gold.addColorStop(1, '#c9962e');
  starPath(ctx, 50, 50, 11.5 + light * 1.2, 2.6);
  ctx.fillStyle = warn > 0 ? rgba(WARN, 0.6 + 0.4 * warn) : gold;
  ctx.fill();
}

type Frame = { t: number; state: ActivityState; flash: number; style: IconStyle; speed: number; glow: number; p: Palette; dark: boolean; still: boolean };

function drawOrbit(ctx: CanvasRenderingContext2D, f: Frame) {
  const { t, state, p, glow } = f;
  const warn = state === 'error' ? (1 - Math.cos(t * 2 * Math.PI * 1.4)) / 2 : 0;
  // Seconds per turn: idle slow, thinking fast (spec §16); the speed setting scales them.
  const period = (state === 'thinking' ? 1.6 : state === 'searching' || state === 'retrieving' ? 2.4 : state === 'editing' ? 2.6 : 5) / f.speed;
  const phase = f.still || state === 'approval' ? 0 : (t % period) / period;
  let breath = f.still ? 0.5 : (1 - Math.cos(((t % 5) / 5) * 2 * Math.PI)) / 2;
  if (state === 'listening' && !f.still) breath = (1 - Math.cos(t * 2 * Math.PI / 1.1)) / 2;
  if (state === 'approval' && !f.still) breath = 0.55 + 0.45 * (1 - Math.cos(t * 2 * Math.PI / 3.2)) / 2;
  let pulse = 0;
  if (state === 'editing' && !f.still) pulse = Math.max(0, Math.sin(t * 2 * Math.PI * 1.5)) ** 6; // rhythmic beats
  const light = f.flash + pulse * 0.6;

  // The breathing mist.
  const mistScale = 0.88 + 0.17 * breath + (state === 'listening' ? 0.06 * breath : 0);
  const mistOpacity = (0.68 + 0.32 * breath) * glow + light * 0.4;
  if (mistOpacity > 0.01) {
    const r = 49 * mistScale;
    const mist = ctx.createRadialGradient(50, 50, 0, 50, 50, r);
    const base = warn > 0 ? WARN : p.blue;
    mist.addColorStop(0, rgba(base, 0.68 * Math.min(1, mistOpacity)));
    mist.addColorStop(0.54, rgba(warn > 0 ? WARN : p.violet, 0.21 * Math.min(1, mistOpacity)));
    mist.addColorStop(1, rgba(p.violet, 0));
    ctx.fillStyle = mist;
    ctx.beginPath();
    ctx.arc(50, 50, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // The ring: a gradient from the upper left to the lower right, a soft halo behind it.
  const shade = ctx.createLinearGradient(20, 29, 77, 74);
  shade.addColorStop(0, warn > 0 ? WARN : p.ice);
  shade.addColorStop(0.36, p.blue);
  shade.addColorStop(0.64, p.violet);
  shade.addColorStop(1, p.rose);
  const segmented = state === 'compiling';
  ctx.save();
  if (segmented) {
    // Compiling: the ring breaks into turning segments.
    ctx.translate(50, 50);
    ctx.rotate(f.still ? 0 : (t * 2 * Math.PI) / (2.2 / f.speed));
    ctx.translate(-50, -50);
    ctx.setLineDash([9.4, 4.7]);
  }
  if (glow > 0.01) {
    ctx.save();
    ctx.filter = 'blur(2.6px)';
    ctx.globalAlpha = Math.min(1, 0.35 * glow + light * 0.5);
    ctx.lineWidth = 4;
    ctx.strokeStyle = shade;
    ctx.beginPath();
    ctx.arc(50, 50, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = Math.min(1, (segmented ? 0.85 : 0.48) + light * 0.5);
  ctx.lineWidth = segmented ? 2.2 : 1.45;
  ctx.strokeStyle = shade;
  ctx.beginPath();
  ctx.arc(50, 50, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Particles: searching flies outwards, retrieving flies inwards.
  if ((state === 'searching' || state === 'retrieving') && !f.still) {
    for (let i = 0; i < 14; i++) {
      const seed = (i * 137.5) % 360;
      const life = ((t * 0.6 * f.speed + i / 14) % 1);
      const progress = state === 'searching' ? life : 1 - life;
      const radius = 18 + progress * 30;
      const angle = (seed * Math.PI) / 180 + (state === 'searching' ? 0.3 : -0.3) * progress;
      const alpha = Math.sin(life * Math.PI) * 0.9;
      ctx.fillStyle = rgba(i % 2 ? p.ice : p.rose, alpha);
      ctx.beginPath();
      ctx.arc(50 + Math.cos(angle) * radius, 50 + Math.sin(angle) * radius, 0.9 + 0.9 * Math.sin(life * Math.PI), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The travelling light: clockwise, its head starting at the upper right; not while compiling (the segments turn).
  if (!segmented) {
    const head = 315 + 360 * phase;
    const point = (deg: number, r: number) => [50 + Math.cos((deg * Math.PI) / 180) * r, 50 + Math.sin((deg * Math.PI) / 180) * r];
    for (let i = 0; i < 60; i++) {
      const k = i / 60;
      const [x, y] = point(head - 120 + 120 * k, 30);
      ctx.fillStyle = rgba(warn > 0 ? WARN : p.ice, 0.03 + 0.93 * k * k);
      ctx.beginPath();
      ctx.arc(x, y, 0.6 + 1.14 * k, 0, Math.PI * 2);
      ctx.fill();
    }
    const [tx, ty] = point(head, 30);
    const tip = ctx.createRadialGradient(tx, ty, 0, tx, ty, 11);
    tip.addColorStop(0, rgba(p.core, Math.max(0.35, glow)));
    tip.addColorStop(0.27, rgba(p.ice, 0.85 * Math.max(0.35, glow)));
    tip.addColorStop(1, rgba(p.blue, 0));
    ctx.fillStyle = tip;
    ctx.beginPath();
    ctx.arc(tx, ty, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.core;
    ctx.beginPath();
    ctx.arc(tx, ty, 2.85, 0, Math.PI * 2);
    ctx.fill();
  }
  drawStar(ctx, p, glow * 0.6, light, f.dark, warn);
}

function drawSun(ctx: CanvasRenderingContext2D, f: Frame) {
  const { t, state, p, glow } = f;
  const warn = state === 'error' ? (1 - Math.cos(t * 2 * Math.PI * 1.4)) / 2 : 0;
  const turn = f.still ? 0 : t * (state === 'thinking' ? 0.9 : 0.25) * f.speed;
  let swell = f.still ? 0.5 : (1 - Math.cos(t * 2 * Math.PI / (state === 'listening' ? 1.1 : 4))) / 2;
  if (state === 'editing' && !f.still) swell = Math.max(0, Math.sin(t * 2 * Math.PI * 1.5)) ** 4;
  const light = f.flash + (state === 'approval' ? 0.25 : 0);
  const hot = warn > 0 ? WARN : '#ffb43a';

  // Outer glow.
  const outer = ctx.createRadialGradient(50, 50, 8, 50, 50, 50);
  outer.addColorStop(0, rgba(hot, 0.55 * glow + light * 0.3));
  outer.addColorStop(0.5, rgba(warn > 0 ? WARN : '#ff7a1a', 0.18 * glow + light * 0.15));
  outer.addColorStop(1, rgba('#ff7a1a', 0));
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(50, 50, 50, 0, Math.PI * 2);
  ctx.fill();

  // Corona: tapered rays, two layers turning in opposite directions, each ray flickering.
  const segmented = state === 'compiling';
  for (let layer = 0; layer < 2; layer++) {
    const count = layer ? 12 : 16;
    for (let i = 0; i < count; i++) {
      const base = (i / count) * Math.PI * 2 + (layer ? -turn * 0.7 : turn) + (layer ? Math.PI / count : 0);
      const flicker = f.still ? 0.6 : 0.5 + 0.5 * Math.sin(t * (2.1 + (i % 5) * 0.37) + i * 1.7);
      if (segmented && i % 2) continue;
      const length = (layer ? 34 : 40) + 6 * flicker + 5 * swell;
      const width = (layer ? 0.07 : 0.05) * (0.8 + 0.4 * flicker);
      ctx.beginPath();
      ctx.moveTo(50 + Math.cos(base - width) * 19, 50 + Math.sin(base - width) * 19);
      ctx.lineTo(50 + Math.cos(base) * length, 50 + Math.sin(base) * length);
      ctx.lineTo(50 + Math.cos(base + width) * 19, 50 + Math.sin(base + width) * 19);
      ctx.closePath();
      const ray = ctx.createRadialGradient(50, 50, 18, 50, 50, length);
      ray.addColorStop(0, rgba(warn > 0 ? WARN : '#ffd76e', 0.85));
      ray.addColorStop(1, rgba('#ff8a2a', 0));
      ctx.fillStyle = ray;
      ctx.fill();
    }
  }

  // Particles for searching / retrieving.
  if ((state === 'searching' || state === 'retrieving') && !f.still) {
    for (let i = 0; i < 16; i++) {
      const life = ((t * 0.55 * f.speed + i / 16) % 1);
      const progress = state === 'searching' ? life : 1 - life;
      const angle = (i * 2.39996) % (Math.PI * 2);
      const r = 22 + progress * 27;
      ctx.fillStyle = rgba('#fff1c4', Math.sin(life * Math.PI) * 0.9);
      ctx.beginPath();
      ctx.arc(50 + Math.cos(angle) * r, 50 + Math.sin(angle) * r, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The core: white-hot centre to gold and orange edge, with a slowly moving surface.
  const coreR = 21 + 1.2 * swell + light * 1.5;
  const core = ctx.createRadialGradient(46, 45, 2, 50, 50, coreR);
  core.addColorStop(0, '#fffdf3');
  core.addColorStop(0.35, warn > 0 ? '#ffb199' : '#ffe9a3');
  core.addColorStop(0.75, warn > 0 ? WARN : '#ffb43a');
  core.addColorStop(1, warn > 0 ? '#c2361b' : '#f07a1c');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(50, 50, coreR, 0, Math.PI * 2);
  ctx.fill();
  if (!f.still) {
    for (let i = 0; i < 5; i++) {
      const a = turn * 1.6 + i * 1.3;
      const x = 50 + Math.cos(a) * 9;
      const y = 50 + Math.sin(a * 1.3) * 9;
      const spot = ctx.createRadialGradient(x, y, 0, x, y, 7);
      spot.addColorStop(0, 'rgba(255,255,255,0.22)');
      spot.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = spot;
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // The star in the sun (smaller, without the disc).
  const gold = ctx.createLinearGradient(42, 40, 58, 60);
  gold.addColorStop(0, '#ffffff');
  gold.addColorStop(1, '#ffe08a');
  starPath(ctx, 50, 50, 9.5 + light, 2.2);
  ctx.fillStyle = gold;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.globalAlpha = 1;
  void p;
}

function drawStatic(ctx: CanvasRenderingContext2D, f: Frame) {
  const warn = f.state === 'error' ? 1 : 0;
  const busy = !['idle', 'done', 'error'].includes(f.state);
  drawStar(ctx, f.p, busy ? 0.9 : 0.35 * f.glow, f.flash, f.dark, warn);
  if (busy) {
    // A thin ring so a still star still says "working".
    ctx.strokeStyle = rgba(f.p.blue, 0.6);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(50, 50, 21, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export type OOsheeIconProps = {
  style: IconStyle; size: number; speed: number; glow: number; animations: boolean; colours: IconColours;
  state: ActivityState; className?: string;
};

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const isDark = () => document.documentElement.dataset.theme === 'dark'
  || (!document.documentElement.dataset.theme && window.matchMedia?.('(prefers-color-scheme: dark)').matches);

export default function OOsheeIcon({ style, size, speed, glow, animations, colours, state, className }: OOsheeIconProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ style, speed, glow, animations, colours, state, flashAt: 0 });
  const previous = useRef(state);
  live.current = { ...live.current, style, speed, glow, animations, colours, state };
  // Completed: a brief illumination.
  if (previous.current !== state) {
    if (state === 'done') live.current.flashAt = performance.now();
    previous.current = state;
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let frame = 0;
    let stopped = false;
    const draw = (now: number) => {
      const s = live.current;
      const dpr = window.devicePixelRatio || 1;
      const px = Math.round(size * dpr);
      if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
      ctx.setTransform(px / 100, 0, 0, px / 100, 0, 0);
      ctx.clearRect(0, 0, 100, 100);
      const still = !s.animations || reducedMotion();
      const since = (now - s.flashAt) / 1000;
      const flash = s.flashAt && since < 1.2 ? Math.sin(Math.min(1, since / 1.2) * Math.PI) : 0;
      const dark = isDark();
      const f: Frame = { t: now / 1000, state: s.state, flash, style: s.style, speed: s.speed, glow: s.glow, p: palette(s.colours, dark), dark, still };
      if (s.style === 'sun') drawSun(ctx, f);
      else if (s.style === 'star') drawStatic(ctx, f);
      else drawOrbit(ctx, f);
      // A still star needs no more frames (except to finish a flash); everything else animates.
      const needsMore = !stopped && (!(still || s.style === 'star') || flash > 0);
      if (needsMore) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    // Redraw when the state or the settings change (a still icon draws one frame per change).
    return () => { stopped = true; cancelAnimationFrame(frame); };
  }, [size, style, speed, glow, animations, colours, state]);

  return <canvas ref={canvasRef} className={className} style={{ width: size, height: size }} aria-hidden="true" />;
}
