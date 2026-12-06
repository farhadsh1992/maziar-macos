import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

/* Colour style of the whole app, on top of light/dark: Numenor's own navy-and-gold, or the Green / Blue
   study-notes styles. index.html applies the saved choice before the first paint (html[data-style]);
   this switches it, saves it in localStorage and keeps every open Numenor window in step. */

export type NumenorStyle = 'numenor' | 'green' | 'blue';
export const STYLE_KEY = 'numenor-style';
export const STYLE_EVENT = 'numenor-style-change';

const STYLES: { id: NumenorStyle; label: string; dot: string }[] = [
  { id: 'numenor', label: 'Numenor', dot: '#d9ad45' },
  { id: 'green', label: 'Green', dot: '#1f7a66' },
  { id: 'blue', label: 'Blue', dot: '#3f74b8' }
];

export function currentStyle(): NumenorStyle {
  const value = document.documentElement.dataset.style;
  return value === 'green' || value === 'blue' ? value : 'numenor';
}

export function setStyle(style: NumenorStyle) {
  const root = document.documentElement;
  root.classList.add('nm-theme-switching');
  if (style === 'numenor') delete root.dataset.style;
  else root.dataset.style = style;
  try { localStorage.setItem(STYLE_KEY, style); } catch { /* private mode: still applies for this page */ }
  window.dispatchEvent(new CustomEvent(STYLE_EVENT, { detail: style }));
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('nm-theme-switching')));
}

export function useNumenorStyle(): [NumenorStyle, (style: NumenorStyle) => void] {
  const [style, setLocal] = useState<NumenorStyle>(currentStyle);
  useEffect(() => {
    const sync = () => setLocal(currentStyle());
    // Changes from this window (event), other windows (index.html's storage listener updates the
    // attribute) and Maziar's Appearance menu (sets the attribute directly) all end up on data-style.
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-style'] });
    window.addEventListener(STYLE_EVENT, sync);
    return () => { observer.disconnect(); window.removeEventListener(STYLE_EVENT, sync); };
  }, []);
  return [style, setStyle];
}

/** Pill bar of style buttons. `onBand` styles it for a dark header band. */
export default function StyleSwitch({ onBand = false, className = '' }: { onBand?: boolean; className?: string }) {
  const { t } = useTranslation();
  const [style, choose] = useNumenorStyle();
  return (
    <div className={`nm-style-switch ${onBand ? 'on-band' : ''} ${className}`} role="group" aria-label={t('Colour style')}>
      {STYLES.map((item) => (
        <button
          key={item.id}
          type="button"
          className="nm-style-btn"
          aria-pressed={style === item.id}
          title={t('{{name}} style', { name: t(item.label) })}
          onClick={() => choose(item.id)}
        >
          <span className="nm-style-dot" style={{ background: item.dot }} aria-hidden="true" />
          {t(item.label)}
        </button>
      ))}
    </div>
  );
}
