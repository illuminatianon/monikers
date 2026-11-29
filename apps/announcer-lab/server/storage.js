import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const dataDir = fileURLToPath(new URL('../data/', import.meta.url));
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

export async function saveJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    await rename(tmp, path);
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
