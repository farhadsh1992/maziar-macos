// Token use per day and provider (reported by the provider, or estimated at 4 characters a token when it reports
// nothing — the CLIs and Apple's model). Settings → OO-shee → Advanced → Daily token limit stops new requests once
// today's total reaches it. Kept for the last 30 days, per computer.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { aiDirectory, atomicJSON } from '../ai/storage.js';

const FILE = path.join(aiDirectory, 'ooshee-usage.json');
let cache;
let writing = Promise.resolve();

const today = () => new Date().toISOString().slice(0, 10);

async function load() {
  cache ??= await fs.readFile(FILE, 'utf8').then(JSON.parse).catch(() => ({}));
  return cache;
}

export async function usageToday() {
  const all = await load();
  const day = all[today()] || {};
  return { date: today(), total: Object.values(day).reduce((sum, value) => sum + value, 0), byProvider: day };
}

export async function checkBudget(settings) {
  const limit = settings.advanced.dailyTokenLimit;
  if (!limit) return;
  const { total } = await usageToday();
  if (total >= limit) {
    throw new Error(`Today's OO-shee token limit (${limit.toLocaleString('en')}) is reached. Raise it in Settings → OO-shee → Advanced, or wait until tomorrow.`);
  }
}

export async function addUsage(provider, tokens) {
  const all = await load();
  const day = today();
  all[day] = all[day] || {};
  all[day][provider] = (all[day][provider] || 0) + Math.max(0, Math.round(tokens) || 0);
  for (const key of Object.keys(all).sort().slice(0, -30)) delete all[key];
  writing = writing.then(async () => {
    await fs.mkdir(aiDirectory, { recursive: true, mode: 0o700 });
    await atomicJSON(FILE, all);
  }).catch(() => {});
  return writing;
}
