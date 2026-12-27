// "A recipe card with ingredients on the left" -> a cut, ready to edit.
import { readFileSync } from 'node:fs';
import { parseCut } from './cuts.js';
import { choose } from './ask.js';
import { withoutThinking } from './providers.js';

const example = readFileSync(new URL('../cuts/debate.md', import.meta.url), 'utf8');

const SYSTEM = `You design "cuts" for Kiriko, a search engine that answers questions from web sources. A cut is one Markdown file that tells the model what to write and how it looks on screen. Reply with that file only: no explanation and no fence around it.

The file has:
- frontmatter: name (one or two words), description (under eight words), pattern (one of yarai, nanako, kagome, shippo, hishi, asanoha, kiku)
- the prompt: instructions to the model that will write the answer. Say what to include, how long, and what to leave out.
- optional \`\`\`shape: an example JSON object. Values describe what goes there. A list holds one example item.
- optional \`\`\`template: HTML filled with that JSON.
- optional \`\`\`style: CSS for this answer only.
Leave out all three blocks if plain Markdown prose is enough.

Template language: {{name}} is text with inline Markdown and [1] citations. {{block name}} allows paragraphs and lists. {{raw name}} is plain text, for attributes and code. {{#each list}}…{{/each}} with {{this}}, {{@number}}. {{#if name}}…{{else}}…{{/if}}. Nothing else exists. Images, scripts, forms and remote files are removed.

CSS variables: --glass (strong brand colour, white text on it), --glass-text (brand colour for text), --cut (accent), --ink, --muted, --line, --tint (soft fill), --surface. Always use them so that every theme works. Fonts are inherited. The answer is a container up to 46rem wide: use @container for narrow screens.

An example of a complete file:

${example}`;

export async function draftCut({ description, provider, model }, signal) {
  const text = String(description || '').trim().slice(0, 2000);
  if (!text) throw new Error('Describe the cut you want first.');
  const chosen = await choose({ provider, model });
  let file = '';
  for await (const part of withoutThinking(chosen.provider.run({
    model: chosen.model,
    system: SYSTEM,
    prompt: `Write a cut for this wish:\n\n${text}`,
    signal,
  }))) file += part;
  // A fence around the whole file is the most common slip.
  file = file.trim();
  if (file.startsWith('```')) file = file.replace(/^```.*\n/, '').replace(/\n```$/, '');
  try {
    return parseCut('draft', `${file.slice(Math.max(0, file.search(/^---$/m)))}\n`);
  } catch (err) {
    throw new Error(`${chosen.provider.label} wrote a cut that does not work (${err.message}). Try again, or use a stronger model.`);
  }
}
