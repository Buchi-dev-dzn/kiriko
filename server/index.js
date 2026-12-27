import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual, createHash } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, getSettings, home, host, port, saveSettings, token } from './config.js';
import { ask, publicSource } from './ask.js';
import { deleteCut, formatCut, listCuts, saveCut } from './cuts.js';
import { draftCut } from './draft.js';
import { listEngines } from './search.js';
import { getProviders } from './providers.js';
import { deleteThread, getThread, listThreads } from './threads.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const vendor = {
  'marked.js': fileURLToPath(import.meta.resolve('marked')),
  'purify.js': fileURLToPath(new URL('./purify.es.mjs', import.meta.resolve('dompurify'))),
  'font.woff2': fileURLToPath(new URL('./files/schibsted-grotesk-latin-wght-normal.woff2', import.meta.resolve('@fontsource-variable/schibsted-grotesk/package.json'))),
  'font-ext.woff2': fileURLToPath(new URL('./files/schibsted-grotesk-latin-ext-wght-normal.woff2', import.meta.resolve('@fontsource-variable/schibsted-grotesk/package.json'))),
};
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'application/xml' };

// No remote images, scripts or requests: a page quoted in an answer cannot phone home.
const headers = {
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
const allowedHosts = new Set([...loopback, host, ...(config.allowed_hosts || [])]);
const digest = (s) => createHash('sha256').update(s).digest();
const matches = (value) => timingSafeEqual(digest(value), digest(token));

/** Kiriko can start programs on this machine, so other websites must not be able to reach it. */
function guard(req, res, url) {
  const name = (req.headers.host || '').replace(/:\d+$/, '');
  if (!allowedHosts.has(name)) throw new HttpError(403, `"${name}" is not in allowed_hosts`);
  if (!['GET', 'HEAD'].includes(req.method)) {
    if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new HttpError(403, 'Wrong origin');
    if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Send JSON');
  }
  if (!token) return true;
  const given = url.searchParams.get('token');
  if (given && matches(given)) {
    url.searchParams.delete('token');
    res.writeHead(303, { location: url.pathname + url.search, 'set-cookie': `kiriko=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000` }).end();
    return false;
  }
  const cookie = /(?:^|;\s*)kiriko=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if ((cookie && matches(decodeURIComponent(cookie))) || (bearer && matches(bearer))) return true;
  throw new HttpError(401, 'Open Kiriko once with ?token=… to sign in');
}

async function readJson(req) {
  let text = '';
  for await (const chunk of req.setEncoding('utf8')) {
    text += chunk;
    if (text.length > 500_000) throw new HttpError(413, 'Too large');
  }
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new HttpError(400, 'Not valid JSON');
  }
}

const send = (res, data, status = 200) =>
  res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(data));

async function state() {
  return {
    settings: getSettings(),
    cuts: listCuts(),
    providers: (await getProviders()).map(({ id, label, kind, models }) => ({ id, label, kind, models })),
    engines: await listEngines(),
    home: home.replace(process.env.HOME || '\0', '~'),
  };
}

async function api(req, res, path) {
  const [, , name, id, extra] = path.split('/');
  const route = `${req.method} ${name}`;
  if (route === 'GET state') return send(res, await state());
  if (route === 'PUT settings') return send(res, saveSettings(await readJson(req)));
  if (route === 'PUT cuts') {
    const input = await readJson(req);
    try {
      return send(res, saveCut(id, input));
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  }
  if (route === 'POST draft') {
    const input = await readJson(req);
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    try {
      return send(res, await draftCut(input, stop.signal));
    } catch (err) {
      throw new HttpError(422, err.message);
    }
  }
  if (route === 'DELETE cuts') return deleteCut(id), send(res, { ok: true });
  if (route === 'GET cuts' && extra === 'file') {
    const cut = listCuts().find((c) => c.id === id);
    if (!cut) throw new HttpError(404, 'No such cut');
    return res.writeHead(200, { ...headers, 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${cut.id}.md"` }).end(formatCut(cut));
  }
  if (route === 'GET threads' && !id) return send(res, listThreads());
  if (route === 'GET threads') {
    const thread = getThread(id);
    if (!thread) throw new HttpError(404, 'This thread no longer exists');
    return send(res, { ...thread, turns: thread.turns.map((t) => ({ ...t, sources: t.sources.map(publicSource) })) });
  }
  if (route === 'DELETE threads') return deleteThread(id), send(res, { ok: true });
  if (route === 'POST ask') {
    const input = await readJson(req);
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    res.writeHead(200, { ...headers, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
    const write = (event) => res.write(`${JSON.stringify(event)}\n`);
    try {
      for await (const event of ask(input, stop.signal)) write(event);
    } catch (err) {
      if (!stop.signal.aborted) write({ type: 'error', message: err.message });
    }
    return res.end();
  }
  throw new HttpError(404, 'Not found');
}

async function file(res, path) {
  let target;
  if (path.startsWith('/vendor/')) target = vendor[path.slice(8)];
  else if (extname(path)) target = join(root, 'web', normalize(path));
  else target = join(root, 'web', 'index.html');
  if (!target) throw new HttpError(404, 'Not found');
  let data;
  try {
    data = await readFile(target);
  } catch {
    throw new HttpError(404, 'Not found');
  }
  res.writeHead(200, { ...headers, 'content-type': types[extname(target)] || 'application/octet-stream', 'cache-control': path.startsWith('/vendor/') ? 'max-age=86400' : 'no-cache' }).end(data);
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://kiriko');
    if (!guard(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) await api(req, res, url.pathname);
    else await file(res, decodeURIComponent(url.pathname));
  } catch (err) {
    if (!err.status) console.error(err);
    if (res.headersSent) res.end();
    else send(res, { error: err.message }, err.status || 500);
  }
});

export function start() {
  if (!loopback.has(host) && !token) {
    throw new Error(`host is ${host}, so other machines could reach Kiriko and the CLIs behind it.\nSet a token in ${join(home, 'config.yaml')} or KIRIKO_TOKEN first.`);
  }
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(`http://${loopback.has(host) ? 'localhost' : host}:${server.address().port}`));
  });
}
