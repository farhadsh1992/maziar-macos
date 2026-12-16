import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const STORAGE_KEY = 'numenor-pdf-dimming';
const MAX_DIMMING = 60;

function parseDimming(saved: string | null) {
  const value = Number(saved);
  return Number.isInteger(value) && value >= 0 && value <= MAX_DIMMING ? value : 0;
}

export function usePdfDimming() {
  const [value, setValue] = useState(() => {
    try {
      return parseDimming(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) setValue(parseDimming(event.newValue));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function onChange(next: number) {
    setValue(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // The preview can still be dimmed when browser storage is unavailable.
    }
  }

  return { value, onChange };
}

const STEP = 5;

/** "Dim PDF pages  −  20%  +" — each click darkens or lightens the pages by 5% (0–60%). */
export function PdfDimmingControl({ value, onChange, disabled }: ReturnType<typeof usePdfDimming> & { disabled?: boolean }) {
  const { t } = useTranslation();
  const change = (delta: number) => onChange(Math.min(MAX_DIMMING, Math.max(0, Math.round((value + delta) / STEP) * STEP)));
  return (
    <div className="nm-pdf-dimming" role="group" aria-label={t('Dim PDF pages')} onClick={(event) => event.stopPropagation()}>
      <span>{t('Dim PDF pages')}</span>
      <span className="nm-pdf-dimming-stepper">
        <button type="button" className="nm-pdf-dimming-btn" disabled={disabled || value <= 0}
          onClick={() => change(-STEP)} aria-label={t('Lighter')} title={t('Lighter')}>−</button>
        <output className="nm-pdf-dimming-value" aria-live="polite">{value}%</output>
        <button type="button" className="nm-pdf-dimming-btn" disabled={disabled || value >= MAX_DIMMING}
          onClick={() => change(STEP)} aria-label={t('Darker')} title={t('Darker')}>+</button>
      </span>
    </div>
  );
}
