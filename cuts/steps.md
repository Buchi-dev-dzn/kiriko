---
name: Steps
description: How to do it, one step at a time
pattern: hishi
order: 50
---

Turn the answer into instructions someone can follow right now. List what they need first. Each step starts with a verb and does one thing. If a step has a command, put it alone in `command`; otherwise leave that empty. Use `watch_out` only for mistakes the sources actually warn about.

```shape
{
  "goal": "What will be true at the end",
  "time": "About 20 minutes, or empty if the sources do not say",
  "needs": ["Something to have ready"],
  "steps": [
    { "do": "Start with a verb", "detail": "How, in one to three sentences [1]", "command": "", "watch_out": "" }
  ]
}
```

```template
<p class="goal">{{goal}}{{#if time}} <span>{{time}}</span>{{/if}}</p>
{{#if needs}}
<h3>Have ready</h3>
<ul>{{#each needs}}<li>{{this}}</li>{{/each}}</ul>
{{/if}}
<ol>
  {{#each steps}}
  <li>
    <h3>{{do}}</h3>
    <p>{{detail}}</p>
    {{#if command}}<pre><code>{{raw command}}</code></pre>{{/if}}
    {{#if watch_out}}<p class="warn">{{watch_out}}</p>{{/if}}
  </li>
  {{/each}}
</ol>
```

```style
.goal { font-size: 1.2em; line-height: 1.5; margin: 0 0 1.2em; }
.goal span { color: var(--muted); font-size: .84em; white-space: nowrap; }
ol { list-style: none; counter-reset: step; padding: 0; margin: 1.8em 0 0; }
ol > li { counter-increment: step; position: relative; padding: 0 0 1.4em 3em; margin: 0; }
ol > li::before { content: counter(step); position: absolute; left: 0; top: -.1em; width: 1.8em; text-align: right; font-size: 1.1em; font-weight: 700; color: var(--glass-text); font-variant-numeric: tabular-nums; }
h3 { margin: 0 0 .25em; font-size: 1em; }
li p { margin: 0; }
.warn { margin-top: .5em; padding-left: .8em; border-left: 3px solid var(--cut); }
```
