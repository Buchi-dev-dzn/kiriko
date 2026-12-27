import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, escapeHtml, parsePartial, renderTemplate } from '../web/template.js';

const format = { inline: escapeHtml, block: (s) => `<p>${escapeHtml(s)}</p>` };
const render = (template, data) => renderTemplate(compile(template), data, format);

test('templates: values, loops, conditions and escaping', () => {
  assert.equal(render('<b>{{name}}</b>', { name: '<i>' }), '<b>&lt;i&gt;</b>');
  assert.equal(render('{{#each list}}{{@number}}{{this}} {{/each}}', { list: ['a', 'b'] }), '1a 2b ');
  assert.equal(render('{{#each rows}}{{title}}{{x}}{{/each}}', { title: 'T', rows: [{ x: 1 }] }), 'T1');
  assert.equal(render('{{#if a}}yes{{else}}no{{/if}}', { a: [] }), 'no');
  assert.equal(render('{{missing}}{{a.b}}{{constructor}}', { a: {} }), '');
  assert.equal(render('{{raw a}}|{{block a}}', { a: '*x*' }), '*x*|<p>*x*</p>');
});

test('templates: mistakes are reported', () => {
  assert.throws(() => compile('{{#each a}}'), /never closed/);
  assert.throws(() => compile('{{/if}}'), /no matching/);
  assert.throws(() => compile('{{a b c}}'), /Did not understand/);
});

test('parsePartial never throws and always gives the longest usable prefix', () => {
  const full = { a: 'x "q" \\ é', list: [{ n: 1.5, ok: true }, { n: 2, ok: null }], end: 'z' };
  const text = JSON.stringify(full);
  assert.deepEqual(parsePartial(`Sure!\n\`\`\`json\n${text}\n\`\`\``), full);
  for (let i = 1; i <= text.length; i++) assert.equal(typeof parsePartial(text.slice(0, i)), 'object', text.slice(0, i));
  assert.deepEqual(parsePartial('{"a":"hel'), { a: 'hel' });
  assert.deepEqual(parsePartial('{"a":"b\\u00e'), { a: 'b' });
  assert.deepEqual(parsePartial('{"a":1,"b'), { a: 1 });
  assert.deepEqual(parsePartial('{"a":[{"b":1},{"c":tr'), { a: [{ b: 1 }, {}] });
  assert.equal(parsePartial('no json'), null);
});
