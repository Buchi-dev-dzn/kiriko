# Writing a cut

A cut is one Markdown file. It tells the model what to write and tells Kiriko how to show it. Your cuts live in `~/.kiriko/cuts/<id>.md`. A file with the same name as a built-in cut replaces it.

You can write one in the browser (Cuts, then New cut), have your model draft one from a description, or drop a file into the folder.

## The simplest cut

Frontmatter and a prompt. The answer is Markdown.

````markdown
---
name: Like I'm ten
description: Short words, one good comparison
pattern: shippo
---

Explain it to a curious ten-year-old in under 120 words. Use one comparison from everyday life.
````

`pattern` is the engraving shown on the glass: `yarai`, `nanako`, `kagome`, `shippo`, `hishi`, `asanoha` or `kiku`. `order` (a number) sets its place in the list.

## A cut with its own layout

Add three fenced blocks. The model replies with JSON in your `shape`, and Kiriko pours it into your `template`.

````markdown
---
name: Scorecard
description: A mark out of ten, and why
pattern: hishi
---

Judge the thing in question. Give an honest score out of ten and three to five reasons.

```shape
{
  "score": 7,
  "verdict": "One sentence",
  "reasons": [{ "good": true, "text": "The reason [1]" }]
}
```

```template
<p class="score">{{score}}<small>/10</small></p>
<p>{{verdict}}</p>
<ul>
  {{#each reasons}}<li class="{{#if good}}good{{else}}bad{{/if}}">{{text}}</li>{{/each}}
</ul>
```

```style
.score { font-size: 4em; font-weight: 700; line-height: 1; color: var(--glass-text); }
.score small { font-size: .35em; color: var(--muted); }
.bad::marker { color: var(--cut); }
```
````

### Shape

An example JSON object. The values describe what belongs there, and a list needs only one example item. Kiriko shows the answer while it is still being written, so put what should appear first at the top.

### Template

| Write | Get |
| --- | --- |
| `{{name}}` | The value, with inline Markdown and `[1]` citations |
| `{{block name}}` | The value, with paragraphs, lists and code blocks |
| `{{raw name}}` | The value as plain text. Use it inside HTML attributes and `<code>` |
| `{{#each list}}…{{/each}}` | Repeats. Inside: `{{this}}`, `{{@index}}` (from 0), `{{@number}}` (from 1) |
| `{{#if name}}…{{else}}…{{/if}}` | Empty text, empty lists, `false` and `0` count as no |

Scripts, forms, images and remote files are removed.

### Style

Ordinary CSS that only touches this answer. Use the theme's variables and the cut works with every glass colour and in dark mode:

`--glass` strong colour, put white text on it · `--glass-text` the same colour, readable as text · `--cut` accent · `--ink` text · `--muted` quiet text · `--line` borders · `--tint` soft fill · `--surface` panels

The answer is a CSS container, so `@container (max-width: 30em)` handles narrow screens.

## Sharing

Send someone the file, or open a pull request that adds it to `cuts/`.
