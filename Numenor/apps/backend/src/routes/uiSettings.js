// The owner's editor preferences (font, bold, colour, PDF dimming, shortcuts, chat commands, language…),
// kept in STATE_DIR/ui-settings.json on this computer. The page keeps them in localStorage too, but localStorage
// belongs to one address (host + port): when Numenor starts on another port (8788 because 8787 was busy) the
// page would start from defaults. The frontend (src/uiSettings.ts) loads this file at startup and saves changes.
// Local only — an invited person never reads or changes the owner's settings. Never put secrets here.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { STATE_DIR } from '../config/constants.js';
import { isLocalRequest } from '../utils/authUtils.js';

const file = path.join(STATE_DIR, 'ui-settings.json');
// Only these keys are stored (the frontend sends the same list); anything else is dropped.
const allowed = /^(numenor-settings-v1|numenor-pdf-dimming|numenor-shortcuts-v1|numenor-chat-prefixes-v1|numenor-lang|numenor-outline-height|numenor\.pdfTranslate\.target|maziar\.editor\.fontSize|maziar\.spell\.enabled|maziar\.spell\.language|numenor-pdf-window-outline|numenor-tabs-v1|numenor-pdf-outline-width|numenor-ooshee-panel-v1|numenor-ooshee-history-v1|numenor-glass-v1|numenor-pdf-outline-open-v1)$/;
const secret = /api.?key|token|password|secret/i;

async function read() {
  try {
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    return stored && typeof stored.values === 'object' ? stored : { values: {} };
  } catch { return { values: {} }; }
}

function clean(values) {
  const result = {};
  if (!values || typeof values !== 'object') return result;
  for (const [key, value] of Object.entries(values)) {
    if (!allowed.test(key) || typeof value !== 'string' || value.length > 20000) continue;
    if (key === 'numenor-settings-v1') {
      // Older versions kept AI endpoints and keys in this object: never copy those.
      try {
        const parsed = JSON.parse(value);
        for (const name of Object.keys(parsed)) if (secret.test(name)) delete parsed[name];
        result[key] = JSON.stringify(parsed);
      } catch {}
      continue;
    }
    result[key] = value;
  }
  return result;
}

export function registerUISettingsRoutes(fastify) {
  fastify.get('/api/ui-settings', async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send({ error: 'Only on the computer that runs Numenor.' });
    return read();
  });
  fastify.put('/api/ui-settings', { bodyLimit: 512 * 1024 }, async (req, reply) => {
    if (!isLocalRequest(req)) return reply.code(403).send({ error: 'Only on the computer that runs Numenor.' });
    const current = await read();
    const next = { values: { ...current.values, ...clean(req.body?.values) }, updatedAt: new Date().toISOString() };
    await fs.mkdir(STATE_DIR, { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
    return { ok: true };
  });
}
