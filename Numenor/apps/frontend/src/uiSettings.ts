// The owner's preferences live in localStorage, which belongs to one address (host + port). Maziar starts
// Numenor on the first free port from 8787, so after a restart on another port they would look reset.
// This keeps a copy on the server (STATE_DIR/ui-settings.json, local only — backend routes/uiSettings.js):
//   - at startup, before the app's modules read localStorage, the server's copy is written into localStorage
//     (the first time, when the server has none, this browser's values are sent up instead);
//   - afterwards every localStorage.setItem of one of the keys below is sent to the server (debounced).
// Only harmless preferences are listed — never tokens or keys. Invited people (remote pages) get 403: no sync.
const SYNCED = new Set([
  // Not 'numenor-style': Maziar sets it itself before the page loads (NumenorTheme.pageScript), and the copy here
  // would put an older choice back.
  'numenor-settings-v1', 'numenor-pdf-dimming', 'numenor-shortcuts-v1', 'numenor-chat-prefixes-v1',
  'numenor-lang', 'numenor-outline-height', 'numenor.pdfTranslate.target', 'maziar.editor.fontSize',
  'maziar.spell.enabled', 'maziar.spell.language', 'numenor-pdf-window-outline', 'numenor-tabs-v1', 'numenor-pdf-outline-width',
  'numenor-ooshee-panel-v1', 'numenor-ooshee-history-v1', 'numenor-glass-v1',
  'numenor-pdf-outline-open-v1'
]);

let enabled = false;
let timer = 0;
const pending: Record<string, string> = {};

function flush() {
  timer = 0;
  const values = { ...pending };
  for (const key of Object.keys(pending)) delete pending[key];
  if (!Object.keys(values).length) return;
  void fetch('/api/ui-settings', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }), keepalive: true
  }).catch(() => {});
}

function queue(key: string, value: string) {
  if (!enabled || !SYNCED.has(key)) return;
  pending[key] = value;
  if (!timer) timer = window.setTimeout(flush, 600);
}

function localValues() {
  const values: Record<string, string> = {};
  for (const key of SYNCED) {
    const value = localStorage.getItem(key);
    if (value !== null) values[key] = value;
  }
  return values;
}

/** Loads the saved preferences into localStorage (waits at most ~1.5 s), then starts saving changes. */
export async function loadUISettings() {
  if (typeof window === 'undefined' || !window.localStorage || !window.fetch) return;
  try {
    const controller = new AbortController();
    const stop = window.setTimeout(() => controller.abort(), 1500);
    const response = await fetch('/api/ui-settings', { signal: controller.signal });
    window.clearTimeout(stop);
    if (!response.ok) return; // an invited person's page, or an older server
    const stored = await response.json() as { values?: Record<string, string> };
    const values = stored.values ?? {};
    if (Object.keys(values).length) {
      for (const [key, value] of Object.entries(values)) {
        if (SYNCED.has(key) && typeof value === 'string') localStorage.setItem(key, value);
      }
    }
    enabled = true;
    // Keys this browser has but the server doesn't (first run, or new settings) go up once.
    const missing = Object.entries(localValues()).filter(([key]) => !(key in values));
    for (const [key, value] of missing) queue(key, value);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function patched(this: Storage, key: string, value: string) {
      setItem.call(this, key, value);
      if (this === window.localStorage) queue(key, String(value));
    };
    window.addEventListener('pagehide', flush);
  } catch {
    // Server not reachable in time: keep using this browser's own values.
  }
}
