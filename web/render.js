// Turns what the model wrote into a finished, sanitised answer inside its own shadow root,
// so a cut's CSS cannot leak into the app.
import { Marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';
import { compile, escapeHtml, parsePartial, renderTemplate } from '/template.js';

export const userSheet = new CSSStyleSheet();
const baseSheet = new CSSStyleSheet();
await baseSheet.replace(await (await fetch('/answer.css')).text());

let sources = []; // the sources [n] points at while rendering
const citation = {
  name: 'citation',
  level: 'inline',
  start: (src) => src.match(/\[\d/)?.index,
  tokenizer(src) {
    const match = /^\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\](?!\()/.exec(src);
    if (!match) return;
    const numbers = match[1].split(',').map(Number);
    if (numbers.every((n) => sources[n - 1])) return { type: 'citation', raw: match[0], numbers };
  },
  renderer: ({ numbers }) => numbers.map((n) => {
    const s = sources[n - 1];
    return `<a class="cite" href="${escapeHtml(s.url)}" title="${escapeHtml(s.title)}" data-source="${n}">${n}</a>`;
  }).join(''),
};
const markdown = new Marked({ gfm: true, extensions: [citation] });
// HTML in the model's text is shown, not interpreted. Only the cut's own template makes markup.
markdown.use({ renderer: { html: ({ text }) => escapeHtml(text) } });

const format = {
  inline: (text) => markdown.parseInline(text),
  block: (text) => markdown.parse(text),
};

const purify = DOMPurify(window);
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    if (!/^https?:/.test(node.getAttribute('href') || '')) node.removeAttribute('href');
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});
const rules = { FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'img', 'video', 'audio', 'picture', 'dialog'] };

const compiled = new Map();
const template = (source) => {
  if (!compiled.has(source)) compiled.set(source, compile(source));
  return compiled.get(source);
};

export function createAnswer() {
  const host = document.createElement('div');
  host.className = 'answer';
  const root = host.attachShadow({ mode: 'open' });
  const cutSheet = new CSSStyleSheet();
  root.adoptedStyleSheets = [baseSheet, cutSheet, userSheet];
  const body = document.createElement('div');
  body.className = 'body';
  root.append(body);
  let css = '';

  return {
    host,
    /** Returns false when the model did not produce the shape this cut needs. */
    update(cut, text, list = [], { live = false } = {}) {
      sources = list;
      if (css !== (cut?.style || '')) cutSheet.replaceSync((css = cut?.style || ''));
      body.classList.toggle('live', live);
      let html;
      let ok = true;
      if (cut?.shape) {
        const data = parsePartial(text);
        if (data) html = renderTemplate(template(cut.template), data, format);
        else if (live) html = '';
        else {
          ok = false;
          html = format.block(text);
        }
      } else html = format.block(text);
      body.innerHTML = purify.sanitize(html, rules);
      return ok;
    },
  };
}
