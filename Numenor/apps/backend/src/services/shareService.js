// Sharing: one public link (a tunnel) for this Numenor server, started and stopped on demand. Visitors
// still need a per-project invite link — the public URL alone opens nothing (see authUtils).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { STATE_DIR } from '../config/constants.js';
import { checkNgrokDomain, probeNgrok, startTunnel } from './tunnel.js';

// Per-computer sharing settings. `ngrokDomain` is the fixed address a free ngrok account includes, so
// share links stay the same after Numenor or the computer restarts.
const SETTINGS_FILE = path.join(STATE_DIR, 'share-settings.json');

export function getShareSettings() {
  try {
    const data = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'));
    return {
      ngrokDomain: typeof data.ngrokDomain === 'string' ? data.ngrokDomain : '',
      // Sharing was on when Numenor stopped → start it again next time (see index.js).
      resume: data.resume === true,
      resumeMode: typeof data.resumeMode === 'string' ? data.resumeMode : 'auto'
    };
  } catch {
    return { ngrokDomain: '', resume: false, resumeMode: 'auto' };
  }
}

/** Accepts "x.ngrok-free.app", "https://x.ngrok-free.app/", etc. Returns '' for empty, null for invalid. */
export function normalizeDomain(value) {
  const text = String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!text) return '';
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(text) ? text : null;
}

export function saveShareSettings(next) {
  const merged = { ...getShareSettings(), ...next };
  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(SETTINGS_FILE, JSON.stringify(merged, null, 2));
  return merged;
}

const inactiveState = { active: false, starting: false, url: '', provider: '', note: '', error: '', startedAt: null, fixed: false };
let state = inactiveState;
let current = null;
let lastCheck = 0;
let healthCheck = null;
let pendingStart = null;
let port = 0;

export function setSharePort(value) {
  port = value;
}

function shareStatus() {
  const { active, starting, url, provider, note, error, startedAt, fixed } = state;
  return { active, starting, url, provider, note, error, startedAt, fixed, fixedDomain: getShareSettings().ngrokDomain };
}

export async function refreshShareStatus({ force = false } = {}) {
  const tunnel = current;
  if (!tunnel && healthCheck) await healthCheck.promise;
  if (tunnel?.provider === 'ngrok' && (force || Date.now() - lastCheck >= 8000)) {
    if (healthCheck?.tunnel !== tunnel) {
      const promise = probeNgrok(tunnel.url).then(async (health) => {
        if (current !== tunnel) return;
        lastCheck = Date.now();
        if (health.offline) {
          // Keep the saved resume setting and existing invitations so the owner can start sharing again.
          current = null;
          state = { ...inactiveState, error: health.error };
          await tunnel.closeOffline();
        }
      }).finally(() => {
        if (healthCheck?.promise === promise) healthCheck = null;
      });
      healthCheck = { tunnel, promise };
    }
    await healthCheck.promise;
  }
  return shareStatus();
}

export async function startSharing(mode = 'auto') {
  if (pendingStart) return pendingStart;
  if ((await refreshShareStatus({ force: true })).active) return shareStatus();
  if (pendingStart) return pendingStart;
  pendingStart = openShareTunnel(mode);
  try {
    return await pendingStart;
  } finally {
    pendingStart = null;
  }
}

async function openShareTunnel(mode) {
  state = { ...state, starting: true, error: '' };
  const result = await startTunnel(port, mode, { ngrokDomain: getShareSettings().ngrokDomain });
  if (result?.url) {
    current = result;
    lastCheck = Date.now();
    state = { active: true, starting: false, url: result.url.replace(/\/$/, ''), provider: result.provider, note: result.note || '', error: '', startedAt: new Date().toISOString(), fixed: Boolean(result.fixed) };
    console.log(`  Sharing on (${result.provider}): ${state.url}`);
    try { saveShareSettings({ resume: true, resumeMode: mode }); } catch { /* keep going */ }
  } else {
    state = { ...inactiveState, error: result?.error || 'Couldn’t start sharing.' };
  }
  return shareStatus();
}

/** Turned off by the owner (not by Numenor stopping): don't start it again next time. */
export async function stopSharing({ remember = true } = {}) {
  if (pendingStart) await pendingStart;
  await refreshShareStatus({ force: true });
  if (remember) {
    try { saveShareSettings({ resume: false }); } catch { /* keep going */ }
  }
  const tunnel = current;
  current = null;
  try {
    await tunnel?.close?.();
  } catch {
    /* already closed */
  }
  state = inactiveState;
  console.log('  Sharing off');
  return shareStatus();
}

/**
 * Check, then save a new fixed address ('' turns it off); if sharing is on, restart it so the new address
 * takes effect now. Resolves to { error } (nothing saved) when ngrok won't let this account use it.
 */
export async function setFixedDomain(domain, mode = 'auto') {
  if (pendingStart) await pendingStart;
  await refreshShareStatus({ force: true });
  const alreadyLive = domain && state.active && state.provider === 'ngrok' && new URL(state.url).hostname === domain;
  if (domain && !alreadyLive) {
    const problem = await checkNgrokDomain(port, domain);
    if (problem) return { error: `Couldn’t use ${domain}: ${problem}.` };
  }
  saveShareSettings({ ngrokDomain: domain });
  if (alreadyLive) {
    state = { ...state, fixed: true, note: '' };
    return shareStatus();
  }
  if (state.active) {
    await stopSharing({ remember: false });
    return startSharing(mode);
  }
  return shareStatus();
}

// Don't leave a tunnel process behind when the server stops.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    try { current?.close?.(); } catch { /* ignore */ }
    process.exit(0);
  });
}
process.once('exit', () => {
  try { current?.close?.(); } catch { /* ignore */ }
});
