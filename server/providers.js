// Everything that can write an answer. A provider is
//   { id, label, kind, models, run({ model, system, prompt, shape, signal }) }
// where run() is an async generator that yields text as it arrives.
import { spawn, execFile } from 'node:child_process';
import { accessSync, constants, mkdtempSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { config } from './config.js';

const exec = promisify(execFile);

export function onPath(command) {
  if (command.includes('/')) return command;
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    try {
      const full = join(dir, command);
      accessSync(full, constants.X_OK);
      return full;
    } catch {}
  }
  return null;
}

/** Runs a CLI in an empty folder, feeds it stdin, yields stdout lines (or raw chunks). */
export async function* runCli(command, args, { input, signal, raw = false }) {
  signal?.throwIfAborted();
  const cwd = mkdtempSync(join(tmpdir(), 'kiriko-'));
  const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  const stop = () => {
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), 2000).unref();
  };
  signal?.addEventListener('abort', stop, { once: true });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (d) => (stderr = (stderr + d).slice(-4000)));
  child.stdin.on('error', () => {}); // the CLI may exit before reading everything
  const closed = new Promise((resolve) => {
    child.on('error', (err) => resolve({ err }));
    child.on('close', (code) => resolve({ code }));
  });
  child.stdin.end(input);
  try {
    child.stdout.setEncoding('utf8');
    yield* raw ? child.stdout : createInterface({ input: child.stdout });
    const { code, err } = await closed;
    signal?.throwIfAborted();
    if (err) throw new Error(`Could not start ${command}: ${err.message}`);
    if (code) throw new Error(`${command.split('/').pop()} stopped with code ${code}. ${stderr.trim().split('\n').slice(-4).join('\n')}`);
  } finally {
    signal?.removeEventListener('abort', stop);
    if (child.exitCode === null) stop();
    rmSync(cwd, { recursive: true, force: true });
  }
}

export const parseLine = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

/** Claude Code. All tools, plugins, hooks and memory are off: it only ever sees the prompt. */
function claude(id, options) {
  const command = onPath(options.command || 'claude');
  if (!command) return null;
  return {
    id,
    label: options.label || 'Claude Code',
    kind: 'cli',
    models: options.models || ['sonnet', 'haiku', 'opus'],
    async *run({ model, system, prompt, signal }) {
      const args = [
        '-p', '--safe-mode', '--strict-mcp-config', '--tools', '', '--no-session-persistence',
        '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--system-prompt', system,
        ...(model ? ['--model', model] : []),
        ...(options.args || []),
      ];
      for await (const line of runCli(command, args, { input: prompt, signal })) {
        const event = parseLine(line);
        if (event?.type === 'stream_event' && event.event.delta?.type === 'text_delta') yield event.event.delta.text;
        if (event?.type === 'result' && event.is_error) throw new Error(event.result || 'Claude Code reported an error');
      }
    },
  };
}

// Codex features that would let a web page talk it into doing something.
const CODEX_OFF = /^(shell_tool|unified_exec|apps|plugins|browser_use.*|in_app_browser|computer_use|image_generation|view_image|multi_agent.*|goals|hooks|memories|skill_mcp_dependency_install|tool_suggest)$/;
let codexFlags;
// Unknown feature names are an error, so only switch off what this version has.
export const codexOff = (command) => (codexFlags ??= exec(command, ['features', 'list']).then(
  ({ stdout }) => stdout.split('\n').map((l) => l.trim().split(/\s{2,}/))
    .filter(([name, stage]) => CODEX_OFF.test(name) && stage !== 'removed')
    .flatMap(([name]) => ['--disable', name]),
  () => [],
));

const isCodexAnswer = (event) =>
  event?.type === 'item.completed' && event.item.type === 'agent_message' && event.item.phase !== 'commentary';

/** Codex CLI. Read-only sandbox, user config ignored, tools switched off. It answers in one piece, not a stream. */
function codex(id, options) {
  const command = onPath(options.command || 'codex');
  if (!command) return null;
  return {
    id,
    label: options.label || 'Codex',
    kind: 'cli',
    models: options.models || [],
    async *run({ model, system, prompt, signal }) {
      const args = [
        'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
        '--sandbox', 'read-only', ...(await codexOff(command)), '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0',
        // As developer instructions these outrank a personal ~/.codex/AGENTS.md. JSON strings are valid TOML.
        '-c', `developer_instructions=${JSON.stringify(system)}`,
        ...(model ? ['--model', model] : []),
        ...(options.args || []),
        '-',
      ];
      for await (const line of runCli(command, args, { input: prompt, signal })) {
        const event = parseLine(line);
        if (isCodexAnswer(event)) yield event.item.text;
        if (event?.type === 'turn.failed') throw new Error(event.error?.message || 'Codex reported an error');
      }
    },
  };
}

/** Any other CLI: `command: [llm, -m, "{model}"]`. The prompt goes to stdin unless {prompt} appears. */
function customCommand(id, options) {
  if (!Array.isArray(options.command) || !options.command.length) {
    throw new Error(`Provider "${id}" needs command: [program, arg, ...] in config.yaml`);
  }
  const [program, ...rest] = options.command.map(String);
  const command = onPath(program);
  if (!command) return null;
  return {
    id,
    label: options.label || id,
    kind: 'cli',
    models: options.models || [],
    async *run({ model, system, prompt, signal }) {
      const values = { model: model || '', system, prompt };
      const args = rest.map((arg) => arg.replace(/\{(model|system|prompt)\}/g, (_, name) => values[name]));
      const has = (name) => rest.some((arg) => arg.includes(`{${name}}`));
      const input = has('prompt') ? '' : has('system') ? prompt : `${system}\n\n${prompt}`;
      for await (const chunk of runCli(command, args, { input, signal, raw: true })) {
        yield chunk.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '');
      }
    },
  };
}

async function* lines(res) {
  let rest = '';
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop();
    yield* parts;
  }
  if (rest) yield rest;
}

async function post(url, body, headers, signal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}: ${(await res.text()).slice(0, 400)}`);
  return res;
}

async function listModels(url, headers, pick) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(2500) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return pick(await res.json());
}

/** Turns an example object into a JSON schema, for servers that can enforce one. */
export function schemaFrom(example) {
  if (Array.isArray(example)) return { type: 'array', items: schemaFrom(example[0] ?? '') };
  if (example && typeof example === 'object') {
    return {
      type: 'object',
      properties: Object.fromEntries(Object.entries(example).map(([k, v]) => [k, schemaFrom(v)])),
      required: Object.keys(example),
    };
  }
  return { type: typeof example === 'number' ? 'number' : typeof example === 'boolean' ? 'boolean' : 'string' };
}

async function ollama(id, options) {
  const base = (options.base_url || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const root = /^https?:/.test(base) ? base : `http://${base}`;
  let models;
  try {
    models = await listModels(`${root}/api/tags`, {}, (d) => d.models.map((m) => m.name));
  } catch {
    return null;
  }
  return {
    id,
    label: options.label || 'Ollama',
    kind: 'local',
    small: true,
    models: options.models || models,
    async *run({ model, system, prompt, shape, signal }) {
      const res = await post(`${root}/api/chat`, {
        model,
        stream: true,
        think: false,
        ...(shape ? { format: schemaFrom(shape) } : {}),
        options: { num_ctx: options.num_ctx || 16384 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
      }, {}, signal);
      for await (const line of lines(res)) {
        const event = parseLine(line);
        if (event?.error) throw new Error(event.error);
        if (event?.message?.content) yield event.message.content;
      }
    },
  };
}

/** Anything that speaks the OpenAI chat API: LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI. */
async function openai(id, options) {
  if (!options.base_url) throw new Error(`Provider "${id}" needs a base_url in config.yaml`);
  const base = options.base_url.replace(/\/$/, '');
  const secret = options.api_key_env ? process.env[options.api_key_env] : options.api_key;
  if (options.api_key_env && !secret) return null;
  const headers = secret ? { authorization: `Bearer ${secret}` } : {};
  let models = options.models;
  if (!models) {
    try {
      models = await listModels(`${base}/models`, headers, (d) => d.data.map((m) => m.id));
    } catch {
      return null;
    }
  }
  return {
    id,
    label: options.label || id,
    kind: options.kind || (/\/\/(localhost|127\.)/.test(base) ? 'local' : 'api'),
    small: options.small,
    models,
    async *run({ model, system, prompt, signal }) {
      const res = await post(`${base}/chat/completions`, {
        model,
        stream: true,
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
      }, headers, signal);
      for await (const line of lines(res)) {
        const event = line.startsWith('data:') ? parseLine(line.slice(5)) : null;
        if (event?.error) throw new Error(event.error.message || 'The model server reported an error');
        const text = event?.choices?.[0]?.delta?.content;
        if (text) yield text;
      }
    },
  };
}

const kinds = { claude, codex, command: customCommand, ollama, openai };

const builtin = {
  claude: { type: 'claude' },
  codex: { type: 'codex' },
  ollama: { type: 'ollama' },
  lmstudio: { type: 'openai', label: 'LM Studio', base_url: 'http://127.0.0.1:1234/v1', small: true },
  openai: { type: 'openai', label: 'OpenAI API', base_url: 'https://api.openai.com/v1', api_key_env: 'OPENAI_API_KEY' },
  openrouter: { type: 'openai', label: 'OpenRouter', base_url: 'https://openrouter.ai/api/v1', api_key_env: 'OPENROUTER_API_KEY' },
};

let cache = { at: 0, list: null };

/** Providers that can answer right now. Looked up again every 15 seconds. */
export function getProviders() {
  if (cache.list && Date.now() - cache.at < 15_000) return cache.list;
  const entries = { ...builtin };
  for (const [id, options] of Object.entries(config.providers || {})) {
    if (options === false) delete entries[id];
    else entries[id] = { ...entries[id], ...options };
  }
  const list = Promise.all(
    Object.entries(entries).map(([id, options]) => {
      const make = kinds[options.type];
      if (!make) throw new Error(`Provider "${id}" has unknown type "${options.type}"`);
      return make(id, options);
    }),
  ).then((all) => all.filter(Boolean));
  cache = { at: Date.now(), list };
  list.catch(() => (cache.list = null));
  return list;
}

/** Drops a leading <think>…</think> block that some open models put in their reply. */
export async function* withoutThinking(stream) {
  let held = '';
  let state = 'start';
  for await (const text of stream) {
    if (state === 'open') {
      yield text;
      continue;
    }
    held += text;
    if (state === 'start') {
      const lead = held.trimStart();
      if (lead.startsWith('<think>')) state = 'thinking';
      else if ('<think>'.startsWith(lead)) continue;
      else {
        state = 'open';
        yield held;
        continue;
      }
    }
    const end = held.indexOf('</think>');
    if (end >= 0) {
      state = 'open';
      const after = held.slice(end + 8).trimStart();
      if (after) yield after;
    }
  }
  if (state === 'start' && held) yield held;
}
