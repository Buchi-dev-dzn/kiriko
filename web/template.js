// The small template language cuts use, and a JSON parser that copes with half-written JSON.
//   {{name}}                     value, with inline Markdown and [1] citations
//   {{block name}}               value, with full Markdown (paragraphs, lists, code)
//   {{raw name}}                 value, as plain text
//   {{#each list}}…{{/each}}     {{this}}, {{@index}} and {{@number}} work inside
//   {{#if name}}…{{else}}…{{/if}}

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function compile(source) {
  const root = { type: 'root', body: [] };
  const stack = [root];
  const top = () => stack.at(-1);
  const add = (node) => (top().alt || top().body).push(node);
  for (const part of source.split(/(\{\{[^{}]*\}\})/)) {
    const tag = /^\{\{\s*([^{}]*?)\s*\}\}$/.exec(part)?.[1];
    if (tag === undefined) {
      if (part) add(part);
      continue;
    }
    const open = /^#(each|if)\s+(\S+)$/.exec(tag);
    const close = /^\/(each|if)$/.exec(tag);
    const value = /^(?:(raw|block)\s+)?([\w@][\w.-]*)$/.exec(tag);
    if (open) {
      const node = { type: open[1], path: open[2], body: [] };
      add(node);
      stack.push(node);
    } else if (close) {
      if (top().type !== close[1]) throw new Error(`{{/${close[1]}}} has no matching {{#${close[1]} …}}`);
      stack.pop();
    } else if (tag === 'else') {
      if (top().type !== 'if') throw new Error('{{else}} only works inside {{#if …}}');
      top().alt = [];
    } else if (value) add({ type: value[1] || 'inline', path: value[2] });
    else throw new Error(`Did not understand {{${tag}}}`);
  }
  if (stack.length > 1) throw new Error(`{{#${top().type} ${top().path}}} is never closed`);
  return root;
}

function lookup(scopes, path) {
  const [first, ...rest] = path.split('.');
  let value;
  if (first === 'this') value = scopes.at(-1).data;
  else if (first.startsWith('@')) value = scopes.at(-1)[first.slice(1)];
  else {
    const owner = scopes.findLast(({ data }) => data && typeof data === 'object' && Object.hasOwn(data, first));
    value = owner?.data[first];
  }
  for (const name of rest) value = value && Object.hasOwn(Object(value), name) ? value[name] : undefined;
  return value;
}

const truthy = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(v));

/** `format` supplies { inline, block }, which turn Markdown into HTML. */
export function renderTemplate(tree, data, format) {
  const walk = (nodes, scopes) => nodes.map((node) => {
    if (typeof node === 'string') return node;
    const value = lookup(scopes, node.path);
    if (node.type === 'each') {
      return Array.isArray(value)
        ? value.map((item, index) => walk(node.body, [...scopes, { data: item, index, number: index + 1 }])).join('')
        : '';
    }
    if (node.type === 'if') return walk(truthy(value) ? node.body : node.alt || [], scopes);
    if (value === undefined || value === null) return '';
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return node.type === 'raw' ? escapeHtml(text) : format[node.type](text);
  }).join('');
  return walk(tree.body, [{ data }]);
}

/** Reads the first JSON object in the text, closing whatever is still open. Returns null if there is nothing yet. */
export function parsePartial(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  const source = text.slice(start);
  const closers = [];
  let inString = false;
  let escaped = false;
  let safe = null; // last spot where cutting leaves valid JSON
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{' || c === '[') {
      closers.push(c === '{' ? '}' : ']');
      safe = { at: i + 1, closers: [...closers] };
    } else if (c === '}' || c === ']') {
      closers.pop();
      if (!closers.length) return attempt(source.slice(0, i + 1));
      safe = { at: i + 1, closers: [...closers] };
    } else if (c === ',') safe = { at: i, closers: [...closers] };
  }
  const close = (list) => list.toReversed().join('');
  const open = inString ? (escaped ? source.slice(0, -1) : source.replace(/\\u[0-9a-f]{0,3}$/i, '')) + '"' : source;
  return attempt(open + close(closers)) ?? (safe && attempt(source.slice(0, safe.at) + close(safe.closers)));
}

function attempt(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
