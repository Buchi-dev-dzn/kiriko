// Where Kiriko keeps things, and the two files that configure it.
//   ~/.kiriko/config.yaml    yours, hand written: ports, keys, custom commands
//   ~/.kiriko/settings.json  written by the Settings page
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';

export const home = process.env.KIRIKO_HOME || join(homedir(), '.kiriko');
for (const dir of ['', 'cuts', 'threads']) mkdirSync(join(home, dir), { recursive: true });

function read(file, parser, fallback) {
  let text;
  try {
    text = readFileSync(join(home, file), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return parser(text) ?? fallback;
  } catch (err) {
    throw new Error(`Could not read ${join(home, file)}: ${err.message}`);
  }
}

export const config = read('config.yaml', parse, {});
export const port = Number(process.env.KIRIKO_PORT || config.port || 5454);
export const host = process.env.KIRIKO_HOST || config.host || '127.0.0.1';
export const token = process.env.KIRIKO_TOKEN || config.token || '';

const defaults = {
  provider: '', // '' picks the first one that is ready
  model: '',
  cut: 'answer',
  scope: 'web',
  engine: 'auto',
  results: 8,
  glass: 'lapis',
  theme: 'system',
  css: '',
};

let settings = { ...defaults, ...read('settings.json', JSON.parse, {}) };
export const getSettings = () => settings;

export function saveSettings(patch) {
  const next = { ...settings };
  for (const [key, value] of Object.entries(patch)) {
    if (key in defaults && typeof value === typeof defaults[key]) next[key] = value;
  }
  next.results = Math.min(15, Math.max(1, Math.round(next.results) || defaults.results));
  settings = next;
  writeAtomic(join(home, 'settings.json'), JSON.stringify(settings, null, 2));
  return settings;
}

export function writeAtomic(path, text) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, text, { mode: 0o600 });
  renameSync(temp, path);
}
