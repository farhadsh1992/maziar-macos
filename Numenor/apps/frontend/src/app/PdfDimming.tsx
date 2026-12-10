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

export function PdfDimmingControl({ value, onChange, disabled }: ReturnType<typeof usePdfDimming> & { disabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <label className="nm-pdf-dimming" onClick={(event) => event.stopPropagation()}>
      {t('Dim PDF pages')}
      <input type="range" min={0} max={MAX_DIMMING} step={1} value={value}
        disabled={disabled} aria-valuetext={t('{{amount}}% dimmed', { amount: value })}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
      <span>{value}%</span>
    </label>
  );
}
