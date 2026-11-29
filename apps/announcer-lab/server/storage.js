import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const dataDir = process.env.ANNOUNCER_LAB_DATA_DIR
  ? resolve(process.env.ANNOUNCER_LAB_DATA_DIR)
  : fileURLToPath(new URL('../data/', import.meta.url));
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/;
let suppliedKey = '';

export function safeId(id) {
  if (typeof id !== 'string' || !idPattern.test(id)) throw Object.assign(new Error('Invalid identifier'), { status: 400 });
  return id;
}

export function dataPath(group, id, extension = '.json') {
  if (!['personas', 'scenarios', 'sessions', 'auditions'].includes(group)) throw new Error('Invalid storage group');
  return join(dataDir, group, safeId(id) + extension);
}

export async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function listJson(group) {
  const dir = join(dataDir, group);
  await mkdir(dir, { recursive: true });
  const names = (await readdir(dir)).filter(name => name.endsWith('.json') && idPattern.test(name.slice(0, -5)));
  return Promise.all(names.map(name => readJson(join(dir, name))));
}
export async function listSessionSummaries(project) {
  const dir = join(dataDir, 'sessions');
  await mkdir(dir, { recursive: true });
  const names = (await readdir(dir)).filter(name => name.endsWith('.json') && idPattern.test(name.slice(0, -5)));
  return Promise.all(names.map(async name => {
    const id = name.slice(0, -5);
    const path = join(dir, name);
    const { size, mtimeMs, ctimeMs } = await stat(path);
    const summaryPath = dataPath('sessions', id, '.summary.json');
    try {
      const cached = await readJson(summaryPath);
      if (cached.size === size && cached.mtimeMs === mtimeMs && cached.ctimeMs === ctimeMs)
        return cached.summary;
    } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
    const summary = project(await readJson(path));
    await saveJson(summaryPath, { size, mtimeMs, ctimeMs, summary }, { compact: true });
    return summary;
  }));
}

export async function saveJson(path, value, { compact = false } = {}) {
  await mkdir(dirname(path), { recursive: true });
  const started = performance.now();
  const serialized = JSON.stringify(value, null, compact ? undefined : 2) + '\n';
  const serializationMs = performance.now() - started;
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, serialized, { flag: 'wx' });
    await rename(tmp, path);
    return { serializationMs, saveMs: performance.now() - started - serializationMs };
  } finally {
    await unlink(tmp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

export async function getKey() {
  return process.env.OPENROUTER_API_KEY || suppliedKey;
}

export async function saveKey(key) {
  suppliedKey = key;
}

export function newId() { return randomUUID(); }
