// Turns a query into [{ title, url, snippet, date? }].
// Every engine is one async function, so adding another is a few lines.
import { JSDOM } from 'jsdom';
import { config } from './config.js';
import { codexOff, onPath, parseLine, runCli } from './providers.js';

const search = config.search || {};
const searxng = (search.searxng_url || 'http://127.0.0.1:8888').replace(/\/$/, '');
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function get(url, { signal, ...init } = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.8,ja;q=0.6', ...init.headers },
    signal: AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

const cli = (name) => config.providers?.[name]?.command || name;
const clean = (s) => (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const key = (name, env) => process.env[env] || search[name];

export function parseDuckDuckGo(html) {
  const { document } = new JSDOM(html).window;
  return [...document.querySelectorAll('a.result-link')].flatMap((a) => {
    const target = new URL(a.getAttribute('href'), 'https://duckduckgo.com');
    const url = target.searchParams.get('uddg') || target.href;
    // Ads go through duckduckgo.com/y.js.
    if (new URL(url).hostname.endsWith('duckduckgo.com')) return [];
    let row = a.closest('tr')?.nextElementSibling;
    while (row && !row.querySelector('.result-snippet, .result-link')) row = row.nextElementSibling;
    return [{ title: clean(a.textContent), url, snippet: clean(row?.querySelector('.result-snippet')?.textContent) }];
  });
}

export function parseFeed(xml, item = 'item') {
  const { document } = new JSDOM(xml, { contentType: 'text/xml' }).window;
  return [...document.getElementsByTagName(item)].map((node) => {
    const text = (tag) => clean(node.getElementsByTagName(tag)[0]?.textContent);
    return {
      title: text('title'),
      url: text('link') || text('id').replace('http://', 'https://'),
      snippet: text('description') || text('summary'),
      date: text('pubDate') || text('published'),
    };
  });
}

export const engines = {
  searxng: {
    label: 'SearXNG',
    // The port docker-compose.yml uses, so a local SearXNG is picked up without configuration.
    ready: async () => {
      if (search.searxng_url) return true;
      try {
        const res = await fetch(`${searxng}/healthz`, { signal: AbortSignal.timeout(800) });
        return res.ok && (await res.text()).trim() === 'OK';
      } catch {
        return false;
      }
    },
    needs: 'docker compose up -d',
    async run(q, o) {
      const data = await (await get(`${searxng}/search?format=json&q=${encodeURIComponent(q)}`, o)).json();
      return data.results.map((r) => ({ title: r.title, url: r.url, snippet: clean(r.content), date: r.publishedDate }));
    },
  },
  brave: {
    label: 'Brave Search API',
    ready: () => Boolean(key('brave_key', 'BRAVE_API_KEY')),
    needs: 'BRAVE_API_KEY',
    async run(q, o) {
      const res = await get(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}`, {
        ...o,
        headers: { 'x-subscription-token': key('brave_key', 'BRAVE_API_KEY'), accept: 'application/json' },
      });
      const data = await res.json();
      return (data.web?.results || []).map((r) => ({ title: clean(r.title), url: r.url, snippet: clean(r.description), date: r.page_age }));
    },
  },
  tavily: {
    label: 'Tavily',
    ready: () => Boolean(key('tavily_key', 'TAVILY_API_KEY')),
    needs: 'TAVILY_API_KEY',
    async run(q, o) {
      const res = await get('https://api.tavily.com/search', {
        ...o,
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key('tavily_key', 'TAVILY_API_KEY')}` },
        body: JSON.stringify({ query: q, max_results: 15 }),
      });
      return (await res.json()).results.map((r) => ({ title: r.title, url: r.url, snippet: clean(r.content) }));
    },
  },
  duckduckgo: {
    label: 'DuckDuckGo',
    ready: () => true,
    async run(q, o) {
      return parseDuckDuckGo(await (await get(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, o)).text());
    },
  },
  // The two below borrow the web search built into a CLI you are signed in to.
  // Slower than an API, but they need no key and rarely get blocked.
  claude: {
    label: 'Claude Code web search',
    ready: () => Boolean(onPath(cli('claude'))),
    needs: 'the claude command',
    async run(q, { signal } = {}) {
      const args = [
        '-p', '--safe-mode', '--strict-mcp-config', '--tools', 'WebSearch', '--allowedTools', 'WebSearch',
        '--no-session-persistence', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--system-prompt',
        'Call WebSearch exactly once with the text of the user as the query, word for word. Then reply with the single word: done',
      ];
      for await (const line of runCli(onPath(cli('claude')), args, { input: q, signal })) {
        const found = parseLine(line)?.tool_use_result?.results?.find((r) => Array.isArray(r?.content));
        if (found) return found.content.map((r) => ({ title: r.title, url: r.url, snippet: '' }));
      }
      return [];
    },
  },
  codex: {
    label: 'Codex web search',
    ready: () => Boolean(onPath(cli('codex'))),
    needs: 'the codex command',
    async run(q, { signal } = {}) {
      const command = onPath(cli('codex'));
      const args = [
        'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
        '--sandbox', 'read-only', ...(await codexOff(command)), '-c', 'web_search="live"', '-c', 'model_reasoning_effort="low"',
        '-c', 'developer_instructions="Search the web once with the text of the user as the query. Then reply with the single word: done"', '-',
      ];
      for await (const line of runCli(command, args, { input: q, signal })) {
        const event = parseLine(line);
        if (event?.type === 'item.completed' && event.item.type === 'web_search' && event.item.results?.length) {
          return event.item.results.map((r) => ({ title: r.title, url: r.url, snippet: clean(r.snippet) }));
        }
      }
      return [];
    },
  },
};

const scopes = {
  async wikipedia(q, o) {
    const lang = /[\u3040-\u30ff]/.test(q) ? 'ja' : /[\uac00-\ud7af]/.test(q) ? 'ko' : /[\u4e00-\u9fff]/.test(q) ? 'zh' : 'en';
    const res = await get(
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=10&srsearch=${encodeURIComponent(q)}`,
      { ...o, headers: { 'user-agent': 'Kiriko/0.1 (https://github.com/Buchi-dev-dzn/kiriko)' } },
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error.info);
    return data.query.search.map((r) => ({
      title: r.title,
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(r.title.replaceAll(' ', '_'))}`,
      snippet: clean(r.snippet),
    }));
  },
  async papers(q, o) {
    const res = await get(`https://export.arxiv.org/api/query?max_results=12&sortBy=relevance&search_query=${encodeURIComponent(`all:${q}`)}`, o);
    return parseFeed(await res.text(), 'entry');
  },
};

export const listEngines = () =>
  Promise.all(Object.entries(engines).map(async ([id, e]) => ({ id, label: e.label, needs: e.needs, ready: await e.ready() })));

/** Tries the chosen engine, then every other ready one, so a rate limit does not end the search. */
export async function searchWeb(q, { scope = 'web', engine = 'auto', limit = 8, signal } = {}) {
  const queue = scopes[scope]
    ? [[scope, scopes[scope]]]
    : (await listEngines())
        .filter((e) => e.ready)
        .map(({ id }) => [id, engines[id]])
        .sort(([a], [b]) => (b === engine) - (a === engine))
        .map(([id, e]) => [id, e.run]);
  const problems = [];
  for (const [id, run] of queue) {
    try {
      const seen = new Set();
      const results = (await run(q, { signal })).filter(
        (r) => r.title && /^https?:/.test(r.url) && !seen.has(r.url) && seen.add(r.url),
      );
      if (results.length) return { engine: id, results: results.slice(0, limit) };
      problems.push(`${id}: no results`);
    } catch (err) {
      if (signal?.aborted) throw err;
      problems.push(`${id}: ${err.message}`);
    }
  }
  throw new Error(`Search came back empty (${problems.join('; ')}). Try other words, or start SearXNG (docker compose up -d) for steadier results.`);
}
