import { createAnswer, userSheet } from '/render.js';
import { engrave, patterns } from '/patterns.js';
import { parsePartial } from '/template.js';

const app = document.getElementById('app');
const hues = { lapis: '#17339b', copper: '#a3192f', emerald: '#07594a', amethyst: '#522a8c', amber: '#8a4508', sumi: '#2a2e38' };
const scopes = { web: 'The web', papers: 'Papers (arXiv)', wikipedia: 'Wikipedia', none: 'No search' };

let state; // { settings, cuts, providers, engines, home }
let running = null; // AbortController of the answer being written
let leave = null; // what to undo when the page changes

// ---- small helpers ----

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && !key.includes('-')) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

async function api(method, path, body) {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: body || method !== 'GET' ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

let toastTimer;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ''), 4000);
}
const report = (promise) => promise.catch((err) => toast(err.message));

function go(path, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  route();
}

const cutById = (id) => state.cuts.find((c) => c.id === id);
const providerLabel = (id) => state.providers.find((p) => p.id === id)?.label || id;

function applyLook() {
  const { glass, theme, css } = state.settings;
  const root = document.documentElement;
  root.dataset.glass = glass;
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.toggleAttribute('data-dark', dark);
  userSheet.replaceSync(css);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => state && applyLook());

async function saveSettings(patch) {
  state.settings = await api('PUT', 'settings', patch);
  applyLook();
}

// ---- shared pieces ----

function header(current) {
  const link = (path, label) => h('a', { href: path, 'aria-current': current === path ? 'page' : null }, label);
  return h('header', {},
    h('a', { href: '/', className: 'brand' }, h('img', { src: '/icon.svg', alt: '' }), 'Kiriko'),
    h('nav', {}, link('/history', 'History'), link('/cuts', 'Cuts'), link('/settings', 'Settings')));
}

function band(pattern, current) {
  return h('div', { className: 'glass band' }, engrave(pattern, 0.8), h('div', { className: 'wrap' }, header(current)));
}

const modelValue = (provider, model) => `${provider}|${model || ''}`;
const readModel = (value) => {
  const at = value.indexOf('|');
  return { provider: value.slice(0, at), model: value.slice(at + 1) };
};

function currentModel() {
  const { provider, model } = state.settings;
  const found = state.providers.find((p) => p.id === provider) || state.providers[0];
  if (!found) return '|';
  return modelValue(found.id, found.id === provider && model ? model : found.models[0]);
}

function modelPicker(value, onchange, label = 'Model') {
  const select = h('select', { className: 'pick', 'aria-label': label, onchange: () => onchange(readModel(select.value)) },
    state.providers.map((p) => p.models.length > 1
      ? h('optgroup', { label: p.label }, p.models.map((m) => h('option', { value: modelValue(p.id, m) }, `${p.label}: ${m}`)))
      : h('option', { value: modelValue(p.id, p.models[0]) }, p.models[0] ? `${p.label}: ${p.models[0]}` : p.label)));
  if (!state.providers.length) select.append(h('option', { value: '|' }, 'No model found'));
  if (![...select.options].some((o) => o.value === value)) {
    const { provider, model } = readModel(value);
    if (state.providers.some((p) => p.id === provider)) select.append(h('option', { value }, `${providerLabel(provider)}: ${model}`));
  }
  select.value = value;
  return select;
}

function askBox({ placeholder, value = '', onask, autofocus }) {
  const input = h('textarea', {
    rows: 1, placeholder, value, 'aria-label': placeholder,
    oninput: () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; },
    onkeydown: (e) => {
      // Enter also confirms Japanese and Chinese input, which must not send.
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        submit();
      }
    },
  });
  const submit = () => {
    const question = input.value.trim();
    if (!question) return input.focus();
    if (running) return toast('Still writing. Stop the current answer first.');
    input.value = '';
    input.style.height = 'auto';
    onask(question);
  };
  const scope = h('select', { className: 'pick', 'aria-label': 'Where to look', onchange: () => report(saveSettings({ scope: scope.value })) },
    Object.entries(scopes).map(([id, label]) => h('option', { value: id }, label)));
  scope.value = state.settings.scope;
  if (autofocus) requestAnimationFrame(() => input.focus({ preventScroll: true }));
  return h('form', { className: 'ask', onsubmit: (e) => { e.preventDefault(); submit(); } },
    input,
    h('div', { className: 'bar' }, scope, modelPicker(currentModel(), (choice) => report(saveSettings(choice))),
      h('button', { className: 'primary' }, 'Ask')));
}

// ---- home ----

function homePage(params) {
  const question = params.get('q')?.trim();
  if (question) {
    // http://localhost:5454/?q=%s makes Kiriko a search engine for the browser.
    const cut = cutById(params.get('cut')) ? params.get('cut') : state.settings.cut;
    history.replaceState(null, '', '/');
    return startThread(question, cut);
  }
  const hero = h('div', { className: 'glass hero' });
  const draw = () => {
    hero.querySelector('.engraving')?.remove();
    hero.prepend(engrave(cutById(state.settings.cut)?.pattern, 1.5));
  };
  hero.append(h('div', { className: 'wrap' },
    header('/'),
    h('h1', {}, 'What do you want to know?'),
    askBox({ placeholder: 'Ask the web anything', autofocus: true, onask: (q) => startThread(q, state.settings.cut) })));
  draw();

  const tiles = state.cuts.map((cut) => {
    const pane = h('span', { className: 'pane' }, engrave(cut.pattern, 0.8));
    const tile = h('button', {
      className: 'cut', type: 'button', 'aria-pressed': String(cut.id === state.settings.cut),
      onclick: () => {
        state.settings.cut = cut.id;
        report(saveSettings({ cut: cut.id }));
        tiles.forEach((t) => t.setAttribute('aria-pressed', String(t === tile)));
        draw();
        hero.querySelector('textarea').focus();
      },
    }, pane, h('b', {}, cut.name), h('small', {}, cut.description));
    return tile;
  });
  app.replaceChildren(hero, h('main', { className: 'wrap choose' },
    state.providers.length ? null : h('p', { className: 'problem' }, `No model found. Install Claude Code, Codex or Ollama, or add one to ${state.home}/config.yaml, then reload.`),
    h('h2', { id: 'choose' }, 'Cut the answer as'),
    h('div', { className: 'cuts', role: 'group', 'aria-labelledby': 'choose' }, tiles,
      h('a', { className: 'cut', href: '/cuts/new' }, h('span', { className: 'pane new' }, '+'), h('b', {}, 'Your own'), h('small', {}, 'Describe it or write it')))));
}

// ---- thread ----

async function* stream(body, signal) {
  const res = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error((await res.json()).error);
  let rest = '';
  for (const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); ;) {
    const { value, done } = await reader.read();
    if (done) break;
    const parts = (rest + value).split('\n');
    rest = parts.pop();
    for (const line of parts) if (line) yield JSON.parse(line);
  }
}

/** One question with its cuts and sources. Redraws itself from `turn`. */
function turnView(page, turn) {
  let selected = turn.answers.at(-1) || null;
  let live = null; // { cut, provider, model, text, step }
  let problem = '';
  let frame = 0;
  const answer = createAnswer();
  const tabs = h('div', { className: 'tabs', role: 'tablist', 'aria-label': 'Cuts' });
  const content = h('div', { className: 'content' });
  const aside = h('aside', { className: 'sources' });
  const root = h('article', { className: 'turn' }, h('div', { className: 'head' }, h('h1', {}, turn.question), tabs), content, aside);

  const shown = () => live || selected;

  function drawTabs() {
    const ids = [...state.cuts.map((c) => c.id), ...turn.answers.map((a) => a.cut).filter((id) => !cutById(id))];
    tabs.replaceChildren(...[...new Set(ids)].map((id) => {
      const ready = turn.answers.findLast((a) => a.cut === id);
      return h('button', {
        className: `tab${ready ? ' ready' : ''}`, type: 'button', role: 'tab',
        'aria-selected': String(shown()?.cut === id), disabled: Boolean(live) || !turn.id,
        title: ready ? '' : 'Write this cut from the same sources',
        onclick: () => {
          problem = '';
          if (ready) { selected = ready; draw(); } else run({ cut: id, ...readModel(currentModel()) });
        },
      }, cutById(id)?.name || id);
    }));
  }

  function drawSources() {
    if (!turn.sources.length) return aside.replaceChildren();
    aside.replaceChildren(h('h2', {}, 'Sources'), h('ol', {}, turn.sources.map((s, i) =>
      h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.snippet || '' },
        h('span', {}, i + 1),
        h('span', {}, s.title, h('small', {}, new URL(s.url).hostname.replace(/^www\./, '') + (s.read || live?.step ? '' : ' (summary only)'))))))),
    turn.query && turn.query !== turn.question ? h('p', { className: 'query' }, `Searched for “${turn.query}”`) : '');
  }

  function drawContent() {
    const now = shown();
    if (live && !live.text) {
      return content.replaceChildren(h('p', { className: 'status', role: 'status' }, live.step || 'Starting'), h('div', { className: 'foot' }, stopButton()));
    }
    const nodes = [];
    if (problem) nodes.push(h('p', { className: 'problem', role: 'alert' }, problem));
    if (now?.text) {
      const cut = cutById(now.cut);
      let fits = true;
      try {
        fits = answer.update(cut, now.text, turn.sources, { live: Boolean(live) });
      } catch (err) {
        nodes.push(h('p', { className: 'problem' }, `This cut's template has a mistake: ${err.message}`));
      }
      if (!fits) nodes.push(h('p', { className: 'problem' }, `The model did not follow the shape of “${cut.name}”, so this is its raw reply. A larger model usually does.`));
      nodes.push(answer.host);
    }
    nodes.push(live ? h('div', { className: 'foot' }, stopButton()) : footer(now));
    // Leave the answer in place while it streams, so text selection survives.
    if (live && answer.host.isConnected && nodes.length === 2) return;
    content.replaceChildren(...nodes);
  }

  const stopButton = () => h('button', { className: 'plain', type: 'button', onclick: () => running?.abort() }, 'Stop');

  function footer(now) {
    const picker = modelPicker(now ? modelValue(now.provider, now.model) : currentModel(), (choice) => {
      const cut = now?.cut || state.settings.cut;
      const existing = turn.answers.findLast((a) => a.cut === cut && a.provider === choice.provider && a.model === choice.model);
      problem = '';
      if (existing) { selected = existing; draw(); } else run({ cut, ...choice });
    }, 'Written by. Choose another model to write it again');
    return h('div', { className: 'foot' }, picker,
      now?.ms && h('span', {}, `${Math.max(1, Math.round(now.ms / 1000))} s`),
      h('button', { className: 'plain', type: 'button', onclick: () => run({ cut: now?.cut || state.settings.cut, ...readModel(picker.value) }) }, problem ? 'Try again' : 'Write again'),
      now && h('button', { className: 'plain', type: 'button', onclick: () => report(navigator.clipboard.writeText(copyText(now)).then(() => toast('Copied'))) }, 'Copy'),
      now && cutById(now.cut) && h('a', { className: 'plain', href: `/cuts/${now.cut}`, onclick: () => rememberSample(now, turn) }, 'Edit this cut'));
  }

  const copyText = (now) => `${now.text.trim()}\n\n${turn.sources.map((s, i) => `[${i + 1}] ${s.title} ${s.url}`).join('\n')}`.trim();

  function draw() {
    drawTabs();
    drawContent();
    // On a narrow screen the row of tabs scrolls: keep the current one in sight.
    const current = tabs.querySelector('[aria-selected="true"]');
    if (current) tabs.scrollLeft = current.offsetLeft - tabs.offsetLeft - 40;
    page.onshow(shown()?.cut);
  }

  async function run(choice, first) {
    if (running) return toast('Still writing. Stop the current answer first.');
    const control = (running = new AbortController());
    problem = '';
    live = { ...choice, text: '', step: '' };
    draw();
    const request = first ? { ...first, ...choice } : { threadId: page.threadId, turnId: turn.id, ...choice };
    try {
      for await (const event of stream(request, control.signal)) {
        if (event.type === 'start') {
          page.started(event.threadId);
          turn.id = event.turnId;
        } else if (event.type === 'step') {
          live.step = event.text;
          drawContent();
        } else if (event.type === 'sources') {
          turn.sources = event.sources;
          turn.query = event.query;
          drawSources();
        } else if (event.type === 'delta') {
          live.text += event.text;
          frame ||= requestAnimationFrame(() => { frame = 0; if (live) drawContent(); });
        } else if (event.type === 'done') {
          turn.answers.push(event.answer);
          selected = event.answer;
        } else if (event.type === 'error') problem = event.message;
      }
    } catch (err) {
      if (!control.signal.aborted) problem = `Lost the connection to Kiriko: ${err.message}`;
    }
    if (control.signal.aborted && live.text) {
      selected = { ...choice, text: live.text };
      turn.answers.push(selected);
    }
    live = null;
    if (running === control) running = null;
    draw();
    drawSources();
  }

  const light = (e, on) => {
    const n = e.composedPath()[0]?.closest?.('.cite')?.dataset.source;
    if (n) aside.querySelector(`li:nth-child(${n}) a`)?.classList.toggle('lit', on);
  };
  for (const [type, on] of [['mouseover', true], ['mouseout', false], ['focusin', true], ['focusout', false]]) {
    answer.host.shadowRoot.addEventListener(type, (e) => light(e, on));
  }
  drawSources();
  drawTabs();
  return { root, run, draw };
}

// The cut editor previews with the last answer you looked at.
function rememberSample(answer, turn) {
  sessionStorage.setItem(`sample:${answer.cut}`, JSON.stringify({ text: answer.text, sources: turn.sources }));
}

function threadPage(thread, cutId) {
  let pattern = cutById(cutId)?.pattern;
  const top = band(pattern);
  const main = h('main', { className: 'wrap' });
  const page = {
    threadId: thread.id,
    started(id) {
      page.threadId = id;
      if (location.pathname !== `/t/${id}`) history.replaceState(null, '', `/t/${id}`);
    },
    onshow(id) {
      if (id) cutId = id; // follow-ups keep the cut you are looking at
      const next = cutById(id)?.pattern;
      if (!next || next === pattern) return;
      pattern = next;
      top.querySelector('.engraving').replaceWith(engrave(next, 0.8));
    },
  };
  const add = (turn) => {
    const view = turnView(page, turn);
    main.append(view.root);
    return view;
  };
  const askMore = (question) => {
    const cut = cutId;
    const turn = { question, sources: [], answers: [] };
    thread.turns.push(turn);
    const view = add(turn);
    view.run({ cut, ...readModel(currentModel()) }, { question, threadId: page.threadId, scope: state.settings.scope });
    if (thread.turns.length > 1) view.root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  document.title = `${thread.title} - Kiriko`;
  app.replaceChildren(top, main, h('div', { className: 'wrap follow' }, askBox({ placeholder: 'Ask a follow-up', onask: (q) => askMore(q) })));
  for (const turn of thread.turns) add(turn).draw();
  leave = () => running?.abort();
  return askMore;
}

function startThread(question, cut) {
  leave?.();
  running = null;
  // A real entry in the history, so Back returns to the search page.
  history.pushState(null, '', '/t/new');
  threadPage({ id: undefined, title: question, turns: [] }, cut)(question);
  scrollTo(0, 0);
}

// ---- history ----

async function historyPage() {
  const threads = await api('GET', 'threads');
  const list = h('ul', { className: 'history' });
  const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const draw = (filter = '') => list.replaceChildren(...threads
    .filter((t) => t.title.toLowerCase().includes(filter.toLowerCase()))
    .map((t) => h('li', {}, h('a', { href: `/t/${t.id}` }, t.title), h('time', {}, day.format(t.at)),
      h('button', {
        className: 'plain', type: 'button', 'aria-label': `Delete ${t.title}`,
        onclick: () => report(api('DELETE', `threads/${t.id}`).then(() => { threads.splice(threads.indexOf(t), 1); draw(filter); })),
      }, 'Delete'))));
  draw();
  app.replaceChildren(band('nanako', '/history'), h('main', { className: 'wrap page' }, h('h1', {}, 'History'),
    threads.length
      ? h('label', { className: 'field form' }, h('span', {}, 'Find a question'), h('input', { type: 'search', oninput: (e) => draw(e.target.value) }))
      : h('p', {}, 'Nothing here yet. Questions you ask show up in this list and stay on this computer.'),
    list));
}

// ---- cuts ----

function cutsPage() {
  app.replaceChildren(band('kiku', '/cuts'), h('main', { className: 'wrap page' }, h('h1', {}, 'Cuts'),
    h('p', { className: 'hint' }, `A cut decides what the model writes and how it looks. Each one is a single file in ${state.home}/cuts, easy to share.`),
    h('div', { className: 'cuts', style: 'margin-top:2rem' },
      state.cuts.map((cut) => h('a', { className: 'cut', href: `/cuts/${cut.id}` },
        h('span', { className: 'pane' }, engrave(cut.pattern, 0.8)), h('b', {}, cut.name), h('small', {}, cut.custom ? 'Yours' : 'Built in'))),
      h('a', { className: 'cut', href: '/cuts/new' }, h('span', { className: 'pane new' }, '+'), h('b', {}, 'New cut'), h('small', {}, 'Describe it or write it')))));
}

const sampleText = `The first sentence answers the question [1]. The rest explains it, with **emphasis** where it helps and a source for every claim [2].

## A heading

- One point worth listing
- Another, with a [link](https://example.com)`;
const sampleSources = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ title: `Example source ${n}`, url: `https://example.com/${n}` }));

function editorPage(id) {
  const existing = cutById(id);
  if (!existing && id !== 'new') return notFound('This cut does not exist.');
  const cut = existing ? { ...existing } : { name: '', description: '', pattern: 'kiku', prompt: '', shape: '', template: '', style: '', order: 100 };
  let sample = null;
  try {
    sample = JSON.parse(sessionStorage.getItem(`sample:${id}`));
  } catch {}

  const answer = createAnswer();
  const note = h('p', { className: 'problem', hidden: true });
  const preview = () => {
    note.hidden = true;
    try {
      if (cut.shape.trim()) {
        const shape = JSON.parse(cut.shape);
        const usable = sample && parsePartial(sample.text);
        answer.update(cut, usable ? sample.text : JSON.stringify(shape), usable ? sample.sources : sampleSources);
      } else answer.update(cut, sample?.text ?? sampleText, sample?.sources ?? sampleSources);
    } catch (err) {
      note.textContent = err instanceof SyntaxError ? `The shape is not valid JSON yet: ${err.message}` : err.message;
      note.hidden = false;
    }
  };

  const inputs = {};
  const field = (name, label, hint, rows) => {
    const input = h(rows ? 'textarea' : 'input', {
      value: cut[name], rows, spellcheck: ['name', 'description', 'prompt'].includes(name),
      className: ['shape', 'template', 'style'].includes(name) ? 'code' : '',
      oninput: () => { cut[name] = input.value; preview(); },
    });
    inputs[name] = input;
    return h('label', { className: 'field' }, h('span', {}, label), hint && h('small', {}, hint), input);
  };
  const pattern = h('select', { onchange: () => { cut.pattern = pattern.value; top.querySelector('.engraving').replaceWith(engrave(cut.pattern, 0.8)); } },
    Object.entries(patterns).map(([key, p]) => h('option', { value: key }, p.label)));
  pattern.value = cut.pattern in patterns ? cut.pattern : 'yarai';

  const wish = h('textarea', { rows: 2, placeholder: 'A recipe card: ingredients on the left, method on the right, cooking time up top' });
  const draftButton = h('button', {
    className: 'primary', type: 'button',
    onclick: async () => {
      draftButton.disabled = true;
      draftButton.textContent = 'Drafting';
      try {
        const draft = await api('POST', 'draft', { description: wish.value, ...readModel(currentModel()) });
        sample = null;
        for (const name of ['name', 'description', 'prompt', 'shape', 'template', 'style']) inputs[name].value = cut[name] = draft[name];
        if (draft.pattern in patterns) {
          pattern.value = draft.pattern;
          pattern.dispatchEvent(new Event('change'));
        }
        preview();
      } catch (err) {
        toast(err.message);
      }
      draftButton.disabled = false;
      draftButton.textContent = 'Draft it';
    },
  }, 'Draft it');

  const save = async () => {
    const slug = existing ? id : cut.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || `cut-${Date.now().toString(36)}`;
    if (!existing && cutById(slug)) return toast(`There is already a cut called “${cutById(slug).name}”. Pick another name.`);
    await api('PUT', `cuts/${slug}`, cut);
    state = await api('GET', 'state');
    toast(`Saved to ${state.home}/cuts/${slug}.md`);
    if (!existing) go(`/cuts/${slug}`, { replace: true });
    else editorPage(slug);
  };
  const remove = async () => {
    const question = existing.builtin ? 'Go back to the built-in version? Your changes to this cut will be lost.' : `Delete “${existing.name}”?`;
    if (!confirm(question)) return;
    await api('DELETE', `cuts/${id}`);
    state = await api('GET', 'state');
    if (cutById(id)) editorPage(id);
    else go('/cuts');
  };

  const top = band(cut.pattern, '/cuts');
  app.replaceChildren(top, h('main', { className: 'wrap page' },
    h('h1', {}, existing ? cut.name : 'New cut'),
    h('div', { className: 'editor' },
      h('form', { onsubmit: (e) => { e.preventDefault(); report(save()); } },
        !existing && h('div', { className: 'draft' },
          h('label', { className: 'field' }, h('span', {}, 'Describe the answer you want to see'),
            h('small', {}, `${providerLabel(readModel(currentModel()).provider)} fills in the form below. You can change everything afterwards.`), wish),
          h('p', { style: 'margin-bottom:1rem' }, draftButton)),
        field('name', 'Name'),
        field('description', 'Description'),
        h('label', { className: 'field' }, h('span', {}, 'Pattern'), pattern),
        field('prompt', 'What the model should write', null, 7),
        field('shape', 'Shape', 'Leave empty for normal text. For a custom layout, give an example of the JSON you want back.', 9),
        field('template', 'Template', 'HTML with {{name}}, {{#each list}} and {{#if name}}, filled from the shape.', 11),
        field('style', 'Style', 'CSS for this cut only. Colours: --glass, --glass-text, --cut, --ink, --muted, --line, --tint.', 8),
        h('div', { className: 'row' },
          h('button', { className: 'primary' }, 'Save cut'),
          existing && h('a', { className: 'plain', href: `/api/cuts/${id}/file`, download: `${id}.md` }, 'Download file'),
          existing?.custom && h('button', { className: 'plain', type: 'button', onclick: () => report(remove()) }, existing.builtin ? 'Restore built-in version' : 'Delete cut'))),
      h('section', { className: 'preview' }, h('h2', {}, sample ? 'Preview with your last answer' : 'Preview'), note, h('div', { className: 'sheet' }, answer.host)))));
  preview();
}

// ---- settings ----

function settingsPage() {
  const s = state.settings;
  const select = (key, options) => {
    const el = h('select', { onchange: () => report(saveSettings({ [key]: el.value })) },
      options.map(([value, label, disabled]) => h('option', { value, disabled }, label)));
    el.value = s[key];
    return el;
  };
  const field = (label, hint, control) => h('label', { className: 'field' }, h('span', {}, label), hint && h('small', {}, hint), control);
  const model = modelPicker(currentModel(), (choice) => report(saveSettings(choice)));
  model.className = '';
  const swatches = Object.entries(hues).map(([id, colour]) => {
    const el = h('button', {
      className: 'hue', type: 'button', 'aria-pressed': String(id === s.glass),
      onclick: () => {
        report(saveSettings({ glass: id }));
        swatches.forEach((x) => x.setAttribute('aria-pressed', String(x === el)));
      },
    }, h('i', { style: `background:${colour}` }), id[0].toUpperCase() + id.slice(1));
    return el;
  });
  const css = h('textarea', { className: 'code', rows: 8, value: s.css, spellcheck: false, placeholder: '.body { font-family: Georgia, serif; }', onchange: () => report(saveSettings({ css: css.value }).then(() => toast('Saved'))) });
  const results = h('input', { type: 'number', min: 1, max: 15, value: s.results, onchange: () => report(saveSettings({ results: Number(results.value) }).then(() => (results.value = state.settings.results))) });

  app.replaceChildren(band('hishi', '/settings'), h('main', { className: 'wrap page' }, h('h1', {}, 'Settings'), h('div', { className: 'form' },
    h('p', { className: 'hint' }, 'Changes are saved as you make them.'),
    h('h2', {}, 'Writing'),
    field('Model', `Found on this computer. Add any other CLI or server in ${state.home}/config.yaml.`, model),
    field('Usual cut', null, select('cut', state.cuts.map((c) => [c.id, c.name]))),
    h('h2', {}, 'Searching'),
    field('Search engine', 'If one fails, Kiriko tries the next.', select('engine', [['auto', 'Automatic'], ...state.engines.map((e) => [e.id, e.ready ? e.label : `${e.label} (needs ${e.needs})`, !e.ready])])),
    field('Pages to read', 'More pages give fuller answers and take longer.', results),
    h('h2', {}, 'Look'),
    h('div', { className: 'field' }, h('span', {}, 'Glass'), h('div', { className: 'hues', role: 'group', 'aria-label': 'Glass' }, swatches)),
    field('Theme', null, select('theme', [['system', 'Match the system'], ['light', 'Light'], ['dark', 'Dark']])),
    field('Your CSS', 'Applied to every answer, after the cut\'s own style.', css))));
}

function notFound(text) {
  app.replaceChildren(band('yarai'), h('main', { className: 'wrap page' }, h('h1', {}, text), h('a', { className: 'primary', href: '/' }, 'Ask something new')));
}

// ---- routing ----

async function route() {
  leave?.();
  leave = null;
  running = null;
  document.title = 'Kiriko';
  const { pathname, searchParams } = new URL(location.href);
  const [, page, id] = pathname.split('/');
  try {
    if (!page) homePage(searchParams);
    else if (page === 't' && id && id !== 'new') {
      const thread = await api('GET', `threads/${id}`);
      if (location.pathname === pathname) threadPage(thread, thread.turns.at(-1)?.answers.at(-1)?.cut || state.settings.cut);
    } else if (page === 'history') await historyPage();
    else if (page === 'cuts') id ? editorPage(id) : cutsPage();
    else if (page === 'settings') settingsPage();
    else go('/', { replace: true });
  } catch (err) {
    notFound(err.message);
  }
  scrollTo(0, 0);
}

addEventListener('popstate', route);
addEventListener('click', (e) => {
  const link = e.target.closest?.('a[href^="/"]');
  if (!link || link.target || link.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  go(link.getAttribute('href'));
});
addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  const box = document.querySelector('.ask textarea');
  if (box) { e.preventDefault(); box.focus(); }
});

try {
  state = await api('GET', 'state');
  applyLook();
  await route();
} catch (err) {
  app.textContent = `Kiriko could not start: ${err.message}`;
}
