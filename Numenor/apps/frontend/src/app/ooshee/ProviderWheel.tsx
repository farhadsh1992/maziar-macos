// The provider "wheel" left of the ask box: the active provider's badge and model. Two-finger scroll (or the mouse
// wheel) over it steps through the providers in Settings → OO-shee → AI Providers order (Apple Intelligence, Claude,
// OpenAI Codex first), Alt+↑ / Alt+↓ in the ask box does the same, and a click opens the list. Providers that aren't
// ready are listed with what they need, but scrolling skips them.
//
// Badges show the provider's logo (providerLogos.ts): Apple for Apple Intelligence, Claude for Claude and the Claude API,
// ChatGPT (OpenAI) for Codex and OpenAI, Google's G for Gemini and Gemini CLI, Ollama's llama. The built-in model and
// custom servers keep a monogram.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ProviderEntry } from './api';
import { APPLE_PATH, CLAUDE_PATH, GOOGLE_PATH, OLLAMA_PATH, OPENAI_PATH } from './providerLogos';

type Logo = { path: string; bg: string; fg: string } | { google: true; bg: string };
const LOGOS: Record<string, Logo> = {
  apple: { path: APPLE_PATH, bg: '#ffffff', fg: '#000000' },
  claude: { path: CLAUDE_PATH, bg: '#fbf5ee', fg: '#d97757' },
  'claude-api': { path: CLAUDE_PATH, bg: '#fbf5ee', fg: '#d97757' },
  codex: { path: OPENAI_PATH, bg: '#000000', fg: '#ffffff' },
  openai: { path: OPENAI_PATH, bg: '#000000', fg: '#ffffff' },
  gemini: { google: true, bg: '#ffffff' },
  'gemini-cli': { google: true, bg: '#ffffff' },
  ollama: { path: OLLAMA_PATH, bg: '#ffffff', fg: '#000000' }
};

const MONOGRAMS: Record<string, { text: string; bg: string; fg: string }> = {
  local: { text: 'L', bg: 'linear-gradient(135deg,#f0c867,#b8860b)', fg: '#1c1404' }
};

/** A wedge from the centre of the 24×24 box, angles in degrees clockwise from the right. */
function wedge(from: number, to: number) {
  const points = ['12,12'];
  for (let a = from; a <= to; a += 10) points.push(`${(12 + 20 * Math.cos((a * Math.PI) / 180)).toFixed(2)},${(12 + 20 * Math.sin((a * Math.PI) / 180)).toFixed(2)}`);
  return points.join(' ');
}

/** Google's G in its four colours: the one-colour shape masks blue / green / yellow / red wedges. */
function GoogleG({ size }: { size: number }) {
  const id = `oo-g-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <defs><mask id={id}><path d={GOOGLE_PATH} fill="#fff" /></mask></defs>
      <g mask={`url(#${id})`}>
        <polygon points={wedge(-35, 25)} fill="#4285f4" />
        <polygon points={wedge(25, 150)} fill="#34a853" />
        <polygon points={wedge(150, 215)} fill="#fbbc05" />
        <polygon points={wedge(215, 325)} fill="#ea4335" />
      </g>
    </svg>
  );
}

export function ProviderBadge({ id, label, size = 26 }: { id: string; label?: string; size?: number }) {
  const logo = LOGOS[id];
  if (logo) {
    const inner = Math.round(size * 0.62);
    return (
      <span className="oo-badge oo-badge-logo" style={{ width: size, height: size, background: logo.bg }} aria-hidden="true">
        {'google' in logo ? <GoogleG size={inner} /> : (
          <svg viewBox="0 0 24 24" width={inner} height={inner} aria-hidden="true"><path d={logo.path} fill={logo.fg} /></svg>
        )}
      </span>
    );
  }
  const badge = MONOGRAMS[id] || { text: (label || id.replace(/^custom:/, '')).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?', bg: 'linear-gradient(135deg,#8796ab,#4a5670)', fg: '#fff' };
  return (
    <span className="oo-badge" style={{ width: size, height: size, background: badge.bg, color: badge.fg, fontSize: size * (badge.text.length > 1 ? 0.36 : 0.48) }} aria-hidden="true">
      {badge.text}
    </span>
  );
}

type Props = {
  providers: ProviderEntry[];
  /** The provider in use ('' = automatic). */
  active: string;
  /** The provider 'automatic' resolves to. */
  resolved: string;
  onChange: (id: string) => void;
  disabled?: boolean;
};

export default function ProviderWheel({ providers, active, resolved, onChange, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<'up' | 'down' | ''>('');
  const [animKey, setAnimKey] = useState(0);
  const wheelAccum = useRef(0);
  const lastStep = useRef(0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const shown = providers.filter((item) => !item.hidden);
  const usable = useMemo(() => shown.filter((item) => item.ready && !item.blocked), [shown]);
  const currentId = active && active !== 'auto' ? active : resolved;
  const current = providers.find((item) => item.id === currentId);

  const step = (delta: number) => {
    if (!usable.length || disabled) return;
    const index = usable.findIndex((item) => item.id === currentId);
    const next = usable[(index + delta + usable.length) % usable.length];
    if (!next || next.id === currentId) return;
    setDirection(delta > 0 ? 'down' : 'up');
    setAnimKey((key) => key + 1);
    onChange(next.id);
  };

  // Trackpad scrolling sends many small events: step once per ~40 px, at most every 180 ms.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      wheelAccum.current += Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      const now = performance.now();
      if (Math.abs(wheelAccum.current) >= 40 && now - lastStep.current > 180) {
        stepRef.current(wheelAccum.current > 0 ? 1 : -1);
        wheelAccum.current = 0;
        lastStep.current = now;
      }
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, []);
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!boxRef.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div className="oo-wheel" ref={boxRef}>
      <button type="button" className="oo-wheel-face" disabled={disabled} onClick={() => setOpen((value) => !value)}
        title={`${current?.label || 'No provider ready'}${current?.model ? ` — ${current.model}` : ''}\nScroll with two fingers to switch, click for the list.`}
        aria-haspopup="listbox" aria-expanded={open}>
        <span key={animKey} className={`oo-wheel-logo${direction ? ` from-${direction}` : ''}`}>
          <ProviderBadge id={currentId || 'none'} label={current?.short} />
        </span>
      </button>
      {open && (
        <div className="oo-wheel-menu" role="listbox">
          <button type="button" role="option" aria-selected={!active || active === 'auto'} className={`oo-wheel-item${!active || active === 'auto' ? ' on' : ''}`}
            onClick={() => { onChange('auto'); setOpen(false); }}>
            <span className="oo-badge oo-badge-auto">A</span>
            <span className="oo-wheel-text"><b>Automatic</b><small>{resolved ? `Now: ${providers.find((item) => item.id === resolved)?.label || resolved}` : 'No provider is ready'}</small></span>
          </button>
          {shown.map((item) => (
            <button type="button" role="option" key={item.id} aria-selected={item.id === active}
              className={`oo-wheel-item${item.id === active ? ' on' : ''}${!item.ready || item.blocked ? ' off' : ''}`}
              disabled={!item.ready || item.blocked}
              title={item.status}
              onClick={() => { onChange(item.id); setOpen(false); }}>
              <ProviderBadge id={item.id} label={item.short} />
              <span className="oo-wheel-text">
                <b>{item.label}{item.external ? '' : ' · on this Mac'}</b>
                <small>{item.blocked ? 'Blocked: local-only mode is on' : item.ready ? (item.model || 'Ready') : item.status}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The provider name and model shown next to the wheel. */
export function providerCaption(providers: ProviderEntry[], active: string, resolved: string) {
  const id = active && active !== 'auto' ? active : resolved;
  const entry = providers.find((item) => item.id === id);
  if (!entry) return { name: 'No provider', model: 'Set one up in Settings → OO-shee' };
  return { name: `${entry.short}${!active || active === 'auto' ? ' (auto)' : ''}`, model: entry.model || '' };
}
