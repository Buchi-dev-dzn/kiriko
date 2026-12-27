// Fetches a page and keeps the passages that matter to the question.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { Worker } from 'node:worker_threads';

const MAX_BYTES = 3_000_000;

// Search results are untrusted URLs. Never let one point back into this network.
const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) {
  blocked.addSubnet(net, bits, 'ipv6');
}

export function isPrivate(address) {
  const bare = address.replace(/^\[|\]$/g, '');
  // BlockList checks IPv4-mapped IPv6 addresses against the IPv4 rules itself.
  return blocked.check(bare, isIP(bare) === 6 ? 'ipv6' : 'ipv4');
}

// Checked at connection time, so a DNS answer cannot change between check and use.
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const safe = addresses.filter((a) => !isPrivate(a.address));
    if (!safe.length) return callback(new Error('address is not public'));
    if (options.all) callback(null, safe);
    else callback(null, safe[0].address, safe[0].family);
  });
}

function fetchPage(url, signal, hops = 4) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (!/^https?:$/.test(target.protocol)) throw new Error('not a web address');
    if (isIP(target.hostname.replace(/^\[|\]$/g, '')) && isPrivate(target.hostname)) throw new Error('address is not public');
    const req = (target.protocol === 'https:' ? https : http).get(
      target,
      {
        lookup: publicLookup,
        signal,
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; Kiriko/0.1; +https://github.com/Buchi-dev-dzn/kiriko)',
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
          'accept-language': 'en;q=0.9,*;q=0.7',
          'accept-encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (!hops) return reject(new Error('too many redirects'));
          return resolve(fetchPage(new URL(res.headers.location, target), signal, hops - 1));
        }
        const type = res.headers['content-type'] || '';
        if (res.statusCode !== 200 || !/html|text\/plain/.test(type)) {
          res.destroy();
          return reject(new Error(res.statusCode === 200 ? `unsupported type ${type}` : `HTTP ${res.statusCode}`));
        }
        const unzip = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate }[res.headers['content-encoding']]?.();
        const body = unzip ? res.pipe(unzip) : res;
        const chunks = [];
        let size = 0;
        body.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            res.destroy();
            reject(new Error('page is too large'));
          } else chunks.push(chunk);
        });
        body.on('end', () => resolve({ html: decode(Buffer.concat(chunks), type), plain: /text\/plain/.test(type) }));
        body.on('error', reject);
        res.on('error', reject);
      },
    );
    req.on('error', reject);
  });
}

export function decode(bytes, contentType = '') {
  const head = bytes.subarray(0, 2048).toString('latin1');
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] || 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

// Parsing happens in a worker with a deadline, so one hostile page cannot freeze the server.
let worker;
let nextJob = 0;
const jobs = new Map();

function extract(html, url) {
  if (!worker) {
    worker = new Worker(new URL('./extract-worker.js', import.meta.url));
    worker.unref();
    const mine = worker;
    const failAll = (err) => {
      if (worker === mine) worker = null;
      for (const [id, job] of jobs) if (job.worker === mine) { jobs.delete(id); job.reject(err); }
    };
    worker.on('message', ({ id, text, error }) => {
      const job = jobs.get(id);
      jobs.delete(id);
      if (error) job?.reject(new Error(error));
      else job?.resolve(text);
    });
    worker.on('error', failAll);
    worker.on('exit', () => failAll(new Error('page took too long to parse')));
  }
  const id = nextJob++;
  const mine = worker;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => mine.terminate(), 8000);
    const settle = (fn) => (value) => { clearTimeout(timer); fn(value); };
    jobs.set(id, { worker: mine, resolve: settle(resolve), reject: settle(reject) });
    mine.postMessage({ id, html, url });
  });
}

export async function readPage(url, signal) {
  const { html, plain } = await fetchPage(url, AbortSignal.any([AbortSignal.timeout(7000), ...(signal ? [signal] : [])]));
  return plain ? html : extract(html, url);
}

/** Words for spaced scripts, character pairs for Japanese and Chinese. */
export function terms(text) {
  const lower = text.toLowerCase();
  const words = lower.match(/[\p{L}\p{N}]+/gu) || [];
  return new Set(
    words.flatMap((w) =>
      /[\u3040-\u30ff\u4e00-\u9fff]/.test(w)
        ? Array.from({ length: Math.max(1, w.length - 1) }, (_, i) => w.slice(i, i + 2))
        : w.length > 2 ? [w] : [],
    ),
  );
}

/** Splits text into passages and returns the best ones, in page order, within a character budget. */
export function pickPassages(text, question, budget) {
  const clean = text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  if (clean.length <= budget) return clean;
  const passages = [];
  let current = '';
  for (const line of clean.split('\n').flatMap((l) => l.match(/.{1,700}/gsu) || [])) {
    if (current && current.length + line.length > 700) {
      passages.push(current);
      current = '';
    }
    current += (current ? '\n' : '') + line;
  }
  if (current) passages.push(current);

  const wanted = [...terms(question)];
  const lowered = passages.map((p) => p.toLowerCase());
  const weight = new Map(wanted.map((t) => [t, Math.log(1 + passages.length / (1 + lowered.filter((p) => p.includes(t)).length))]));
  const scored = lowered
    .map((p, i) => ({ i, score: wanted.reduce((sum, t) => sum + (p.includes(t) ? weight.get(t) : 0), i === 0 ? 0.5 : 0) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const kept = [];
  let used = 0;
  for (const { i } of scored) {
    if (used + passages[i].length > budget) continue;
    kept.push(i);
    used += passages[i].length;
  }
  return kept.sort((a, b) => a - b).map((i, n) => (n && kept[n - 1] !== i - 1 ? '[…]\n' : '') + passages[i]).join('\n');
}
