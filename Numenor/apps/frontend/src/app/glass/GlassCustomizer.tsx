// The Jelly Liquid Glass customizer: a live preview, the built-in presets, your own presets (save, rename, duplicate,
// update, delete, export, import), every glass setting, and how OO-shee's glass relates to the window's.
// Opened from the Projects page Settings → Appearance, or the ✎ next to the style switch (openGlassCustomizer()).
// Every change is saved and applied at once (glassSettings.ts), in this window and the others.
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from 'react';
import { setStyle, useNumenorStyle } from '../StyleSwitch';
import {
  cleanSettings, computeGlassVars, DEFAULT_STATE, resolve, GLASS_CUSTOMIZE_EVENT, GLASS_EVENT, loadGlass, PRESETS, saveGlass,
  type GlassSettings, type GlassState, type SavedPreset
} from './glassSettings';

const uid = () => Math.random().toString(36).slice(2, 10);
/** A colour input needs #rrggbb: theme colours are read from the theme. */
const asHex = (value: string) => {
  const hex = resolve(value);
  return /^#[0-9a-f]{6}/i.test(hex) ? hex.slice(0, 7) : /^#[0-9a-f]{3}$/i.test(hex) ? `#${hex.slice(1).split('').map((c) => c + c).join('')}` : '#888888';
};

function Slider({ label, value, min, max, step = 1, unit = '%', onChange }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void;
}) {
  return (
    <label className="lg-field">
      <span className="lg-field-label">{label}<b>{unit === '×' ? `${value.toFixed(2)}×` : `${value}${unit}`}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const themed = value.startsWith('theme:');
  return (
    <label className="lg-field lg-colour">
      <span className="lg-field-label">{label}{themed && <b>from the theme</b>}</span>
      <input type="color" value={asHex(value)} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="lg-section"><h4>{title}</h4><div className="lg-grid">{children}</div></section>;
}

/** A small window drawn with the settings being edited, over its own backdrop. */
function Preview({ settings }: { settings: GlassSettings }) {
  const vars = useMemo(() => computeGlassVars(settings) as CSSProperties, [settings]);
  return (
    <div className="lg-preview lg-scope" style={vars} aria-label="Preview">
      <div className="lg-preview-window">
        <div className="lg-preview-bar"><span className="lg-dot" /><span className="lg-dot" /><span className="lg-dot" /><b>Numenor</b></div>
        <div className="lg-preview-body">
          <div className="lg-preview-side">
            <div className="lg-preview-item on">main.tex</div>
            <div className="lg-preview-item">chapters</div>
            <div className="lg-preview-item">references.bib</div>
          </div>
          <div className="lg-preview-content">
            <p><b>\section</b>{'{Introduction}'}</p>
            <p>Glass is a solid with the structure of a liquid.</p>
            <div className="lg-preview-actions">
              <button type="button" className="btn">Compile PDF</button>
              <button type="button" className="btn ghost">Share</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function GlassCustomizer({ onClose }: { onClose: () => void }) {
  const [style] = useNumenorStyle();
  const [state, setState] = useState<GlassState>(loadGlass);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [note, setNote] = useState('');

  // Other windows (or the ✎ elsewhere) changed it: follow.
  useEffect(() => {
    const sync = () => setState(loadGlass());
    window.addEventListener(GLASS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(GLASS_EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const commit = (next: GlassState) => { setState(next); saveGlass(next); };
  const s = state.settings;
  const edit = (patch: Partial<GlassSettings>) => commit({ ...state, preset: 'custom', settings: cleanSettings({ ...s, ...patch }) });
  const pick = (preset: string, settings: GlassSettings) => commit({ ...state, preset, settings });

  const savedActive = state.preset.startsWith('saved:') ? state.saved.find((p) => `saved:${p.id}` === state.preset) : undefined;
  const saveAs = () => {
    const name = window.prompt('Name of the preset', 'My glass');
    if (!name?.trim()) return;
    const preset: SavedPreset = { id: uid(), name: name.trim().slice(0, 60), settings: s };
    commit({ ...state, saved: [...state.saved, preset], preset: `saved:${preset.id}` });
  };
  const rename = (preset: SavedPreset) => {
    const name = window.prompt('New name', preset.name);
    if (!name?.trim()) return;
    commit({ ...state, saved: state.saved.map((p) => (p.id === preset.id ? { ...p, name: name.trim().slice(0, 60) } : p)) });
  };
  const duplicate = (preset: SavedPreset) => {
    const copy = { ...preset, id: uid(), name: `${preset.name} copy`.slice(0, 60) };
    commit({ ...state, saved: [...state.saved, copy] });
  };
  const update = (preset: SavedPreset) => commit({ ...state, saved: state.saved.map((p) => (p.id === preset.id ? { ...p, settings: s } : p)), preset: `saved:${preset.id}` });
  const remove = (preset: SavedPreset) => {
    if (!window.confirm(`Delete the preset “${preset.name}”?`)) return;
    commit({ ...state, saved: state.saved.filter((p) => p.id !== preset.id), preset: state.preset === `saved:${preset.id}` ? 'custom' : state.preset });
  };
  const exportPresets = () => {
    const data = JSON.stringify({ format: 'numenor-glass-presets', version: 1, current: s, presets: state.saved }, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'numenor-glass-presets.json'; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importPresets = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const list: SavedPreset[] = (Array.isArray(data?.presets) ? data.presets : [])
        .filter((p: SavedPreset) => p && typeof p.name === 'string')
        .map((p: SavedPreset) => ({ id: uid(), name: String(p.name).slice(0, 60), settings: cleanSettings(p.settings) }));
      if (!list.length && !data?.current) throw new Error('No presets in this file.');
      commit({ ...state, saved: [...state.saved, ...list] });
      setNote(`Imported ${list.length} preset${list.length === 1 ? '' : 's'}.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'This file could not be read.');
    }
  };

  return (
    <div className="modal-backdrop lg-customizer-backdrop" onClick={onClose}>
      <div className="modal lg-customizer" role="dialog" aria-label="Jelly Liquid Glass" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>Jelly Liquid Glass</div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body lg-customizer-body">
          {style !== 'glass' && (
            <div className="lg-off">
              <span>Jelly Liquid Glass isn’t the current style. Changes here show in the preview until you turn it on.</span>
              <button type="button" className="btn" onClick={() => setStyle('glass')}>Use Jelly Liquid Glass</button>
            </div>
          )}
          <div className="lg-layout">
            <div className="lg-left">
              <Preview settings={s} />
              <h4>Presets</h4>
              <div className="lg-presets">
                {PRESETS.map((preset) => (
                  <button key={preset.id} type="button" className={`lg-preset${state.preset === preset.id ? ' on' : ''}`} title={preset.note}
                    onClick={() => pick(preset.id, preset.settings)}>
                    <span className="lg-swatch lg-scope" style={computeGlassVars(preset.settings) as CSSProperties} />
                    {preset.name}
                  </button>
                ))}
                <button type="button" className={`lg-preset${state.preset === 'custom' ? ' on' : ''}`} title="Your own settings (any change below lands here)"
                  onClick={() => pick('custom', s)}>
                  <span className="lg-swatch lg-scope" style={computeGlassVars(s) as CSSProperties} />Custom Glass
                </button>
              </div>
              <h4>My presets</h4>
              {!state.saved.length && <div className="muted lg-small">None yet. Adjust the glass, then “Save as preset”.</div>}
              {state.saved.map((preset) => (
                <div key={preset.id} className={`lg-saved${state.preset === `saved:${preset.id}` ? ' on' : ''}`}>
                  <button type="button" className="lg-saved-name" onClick={() => pick(`saved:${preset.id}`, preset.settings)}>
                    <span className="lg-swatch lg-scope" style={computeGlassVars(preset.settings) as CSSProperties} />{preset.name}
                  </button>
                  <button type="button" className="oo-mini" title="Save the current settings into this preset" onClick={() => update(preset)}>Update</button>
                  <button type="button" className="oo-mini" onClick={() => rename(preset)}>Rename</button>
                  <button type="button" className="oo-mini" onClick={() => duplicate(preset)}>Duplicate</button>
                  <button type="button" className="oo-mini" onClick={() => remove(preset)} aria-label={`Delete ${preset.name}`}>Delete</button>
                </div>
              ))}
              <div className="lg-row">
                <button type="button" className="btn" onClick={saveAs}>Save as preset…</button>
                <button type="button" className="btn ghost" onClick={exportPresets}>Export…</button>
                <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>Import…</button>
                <button type="button" className="btn ghost" title="Back to Adaptive Glass, keeping your saved presets"
                  onClick={() => commit({ ...DEFAULT_STATE, saved: state.saved, ooshee: state.ooshee })}>Restore defaults</button>
                <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={importPresets} />
              </div>
              {note && <div className="muted lg-small">{note}</div>}
              {savedActive && <div className="muted lg-small">Editing a setting switches to Custom Glass; “Update” saves it into “{savedActive.name}”.</div>}
            </div>

            <div className="lg-right">
              <Section title="Appearance">
                <label className="lg-field">
                  <span className="lg-field-label">Appearance</span>
                  <select value={s.appearance} onChange={(event) => edit({ appearance: event.target.value as GlassSettings['appearance'] })}>
                    <option value="auto">Automatic (system or Maziar)</option>
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                    <option value="scheduled">Scheduled</option>
                  </select>
                </label>
                {s.appearance === 'scheduled' && (
                  <div className="lg-field lg-times">
                    <label>Dark from <input type="time" value={s.darkFrom} onChange={(event) => edit({ darkFrom: event.target.value })} /></label>
                    <label>Light from <input type="time" value={s.lightFrom} onChange={(event) => edit({ lightFrom: event.target.value })} /></label>
                  </div>
                )}
              </Section>
              <Section title="Glass">
                <Slider label="Glass transparency" value={s.transparency} min={0} max={100} onChange={(v) => edit({ transparency: v })} />
                <Slider label="Glass thickness" value={s.thickness} min={0} max={100} onChange={(v) => edit({ thickness: v })} />
                <Colour label="Glass tint" value={s.tint} onChange={(v) => edit({ tint: v })} />
                <Slider label="Tint intensity" value={s.tintIntensity} min={0} max={100} onChange={(v) => edit({ tintIntensity: v })} />
                <Slider label="Glass reflection" value={s.reflection} min={0} max={100} onChange={(v) => edit({ reflection: v })} />
                <Slider label="Refraction intensity" value={s.refraction} min={0} max={100} onChange={(v) => edit({ refraction: v })} />
                <label className="lg-field lg-check">
                  <input type="checkbox" checked={s.dynamicReflections} onChange={(event) => edit({ dynamicReflections: event.target.checked })} />
                  Dynamic reflections (follow the pointer)
                </label>
              </Section>
              <Section title="Background">
                <Slider label="Background blur" value={s.blur} min={0} max={100} unit="" onChange={(v) => edit({ blur: v })} />
                <Slider label="Colour saturation" value={s.saturation} min={0} max={200} onChange={(v) => edit({ saturation: v })} />
                <Slider label="Background darkness" value={s.darkness} min={0} max={100} onChange={(v) => edit({ darkness: v })} />
                <Slider label="Background brightness" value={s.brightness} min={0} max={100} onChange={(v) => edit({ brightness: v })} />
                <div className="lg-field lg-gradient">
                  <span className="lg-field-label">Gradient tint</span>
                  <div className="lg-gradient-stops">
                    {s.gradient.map((stop, index) => (
                      <span key={index} className="lg-stop">
                        <input type="color" value={asHex(stop)} title={stop.startsWith('theme:') ? 'From the theme' : stop}
                          onChange={(event) => edit({ gradient: s.gradient.map((c, i) => (i === index ? event.target.value : c)) })} />
                        {s.gradient.length > 2 && (
                          <button type="button" className="lg-stop-x" aria-label="Remove this colour"
                            onClick={() => edit({ gradient: s.gradient.filter((_, i) => i !== index) })}>✕</button>
                        )}
                      </span>
                    ))}
                    {s.gradient.length < 6 && <button type="button" className="oo-mini" onClick={() => edit({ gradient: [...s.gradient, '#ffffff'] })}>+ Colour</button>}
                  </div>
                </div>
              </Section>
              <Section title="Edges">
                <Colour label="Border colour" value={s.borderColor} onChange={(v) => edit({ borderColor: v })} />
                <Slider label="Border thickness" value={s.borderWidth} min={0} max={6} step={0.5} unit=" pt" onChange={(v) => edit({ borderWidth: v })} />
                <Slider label="Border opacity" value={s.borderOpacity} min={0} max={100} onChange={(v) => edit({ borderOpacity: v })} />
                <Slider label="Shadow intensity" value={s.shadow} min={0} max={100} onChange={(v) => edit({ shadow: v })} />
                <Slider label="Corner radius" value={s.radius} min={0} max={60} unit=" pt" onChange={(v) => edit({ radius: v })} />
              </Section>
              <Section title="Jelly motion">
                <Slider label="Jelly intensity" value={s.jelly} min={0} max={100} onChange={(v) => edit({ jelly: v })} />
                <Slider label="Animation speed" value={s.speed} min={0.25} max={3} step={0.05} unit="×" onChange={(v) => edit({ speed: v })} />
              </Section>
              <Section title="OO-shee">
                <label className="lg-field">
                  <span className="lg-field-label">OO-shee’s glass</span>
                  <select value={state.ooshee} onChange={(event) => commit({ ...state, ooshee: event.target.value === 'own' ? 'own' : 'follow' })}>
                    <option value="follow">Match the window glass</option>
                    <option value="own">Keep OO-shee’s own glass</option>
                  </select>
                </label>
              </Section>
              <p className="muted lg-small">Reduce Motion stops the jelly movement; Reduce Transparency makes the glass solid. Text, the editor and the PDF stay sharp.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Mounted once (App.tsx): opens the customizer when anything asks for it. */
export function GlassCustomizerHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(GLASS_CUSTOMIZE_EVENT, show);
    return () => window.removeEventListener(GLASS_CUSTOMIZE_EVENT, show);
  }, []);
  return open ? <GlassCustomizer onClose={() => setOpen(false)} /> : null;
}
