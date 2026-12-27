// A cut is one Markdown file that says what to write and how to show it.
// The file keeps frontmatter, a prompt, and up to three fenced blocks:
// shape (example JSON), template (HTML) and style (CSS).
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { home, writeAtomic } from './config.js';

const builtinDir = fileURLToPath(new URL('../cuts', import.meta.url));
const userDir = join(home, 'cuts');
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const blocks = ['shape', 'template', 'style'];

export function parseCut(id, text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error('A cut starts with a --- block that holds its name');
  const meta = parse(match[1]) || {};
  const cut = { id, name: String(meta.name || id), description: String(meta.description || ''), pattern: String(meta.pattern || 'yarai'), order: Number(meta.order ?? 100) };
  let prompt = match[2];
  for (const name of blocks) {
    cut[name] = '';
    prompt = prompt.replace(new RegExp(`^(\`{3,})${name}[^\\n]*\\n([\\s\\S]*?)\\n?^\\1[ \\t]*$\\n?`, 'm'), (_, fence, body) => {
      cut[name] = body;
      return '';
    });
  }
  cut.prompt = prompt.replace(/\n{3,}/g, '\n\n').trim();
  validate(cut);
  return cut;
}

export function formatCut(cut) {
  const head = stringify({ name: cut.name, description: cut.description, pattern: cut.pattern, order: cut.order }).trim();
  const body = blocks.filter((name) => cut[name]?.trim()).map((name) => {
    let fence = '```';
    while (cut[name].includes(fence)) fence += '`';
    return `${fence}${name}\n${cut[name].replace(/\s+$/, '')}\n${fence}`;
  });
  return `---\n${head}\n---\n\n${[cut.prompt.trim(), ...body].join('\n\n')}\n`;
}

function validate(cut) {
  if (!ID.test(cut.id)) throw new Error('A cut id uses lowercase letters, numbers and dashes');
  if (!cut.prompt) throw new Error('Tell the model what to write: the prompt is empty');
  if (!cut.shape) {
    if (cut.template) throw new Error('A template needs a shape, so there is data to fill it with');
    return;
  }
  let shape;
  try {
    shape = JSON.parse(cut.shape);
  } catch (err) {
    throw new Error(`The shape is not valid JSON: ${err.message}`);
  }
  if (!shape || typeof shape !== 'object' || Array.isArray(shape)) throw new Error('The shape has to be a JSON object');
  if (!cut.template) throw new Error('A shape needs a template to show it');
}

function readDir(dir, custom) {
  return readdirSync(dir).filter((f) => f.endsWith('.md') && ID.test(f.slice(0, -3))).flatMap((file) => {
    try {
      return [{ ...parseCut(file.slice(0, -3), readFileSync(join(dir, file), 'utf8')), custom }];
    } catch (err) {
      console.warn(`Skipped ${join(dir, file)}: ${err.message}`);
      return [];
    }
  });
}

/** Built-in cuts, with yours on top. A file of yours with the same id replaces the built-in one. */
export function listCuts() {
  const all = new Map(readDir(builtinDir, false).map((c) => [c.id, { ...c, builtin: true }]));
  for (const cut of readDir(userDir, true)) all.set(cut.id, { ...cut, builtin: all.has(cut.id) });
  return [...all.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export const getCut = (id) => listCuts().find((c) => c.id === id);

export function saveCut(id, input) {
  const text = (name) => (typeof input[name] === 'string' ? input[name].replaceAll('\r\n', '\n') : '');
  const cut = { id, name: text('name').trim() || id, description: text('description').trim(), pattern: text('pattern') || 'yarai', order: Number(input.order) || 100 };
  for (const name of ['prompt', ...blocks]) cut[name] = text(name).trim() ? text(name) : '';
  validate(cut);
  const file = formatCut(cut);
  parseCut(id, file); // what we write must be readable again
  writeAtomic(join(userDir, `${id}.md`), file);
  return getCut(id);
}

export function deleteCut(id) {
  if (!ID.test(id)) throw new Error('No such cut');
  rmSync(join(userDir, `${id}.md`), { force: true });
}
