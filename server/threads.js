// One JSON file per thread. Easy to read, back up or delete by hand.
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { home, writeAtomic } from './config.js';

const dir = join(home, 'threads');
const ID = /^[a-z0-9]+-[a-f0-9]{8}$/;
export const newId = () => `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;

export function getThread(id) {
  if (!ID.test(id)) return null;
  try {
    return JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

export const saveThread = (thread) => writeAtomic(join(dir, `${thread.id}.json`), JSON.stringify(thread));

export function deleteThread(id) {
  if (ID.test(id)) rmSync(join(dir, `${id}.json`), { force: true });
}

export function listThreads() {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .flatMap((f) => {
      try {
        const { id, title, at, turns } = JSON.parse(readFileSync(join(dir, f), 'utf8'));
        return [{ id, title, at, turns: turns.length }];
      } catch {
        return [];
      }
    });
}
