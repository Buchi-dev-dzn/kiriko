---
name: Timeline
description: What happened, in order
pattern: shippo
order: 40
---

Tell the story as dated events, oldest first. Pick the five to ten events that changed something. Use the most exact date the sources support and never invent one. Set `turning_point` to true for the one or two events that mattered most.

```shape
{
  "summary": "The whole story in one or two sentences",
  "events": [
    { "date": "Mar 1998", "title": "What happened", "detail": "Why it mattered, in one or two sentences [1]", "turning_point": false }
  ]
}
```

```template
<p class="summary">{{summary}}</p>
<ol>
  {{#each events}}
  <li class="{{#if turning_point}}turn{{/if}}">
    <time>{{date}}</time>
    <div><h3>{{title}}</h3><p>{{detail}}</p></div>
  </li>
  {{/each}}
</ol>
```

```style
.summary { font-size: 1.2em; line-height: 1.5; margin: 0 0 1.6em; }
ol { list-style: none; margin: 0; padding: 0; }
li { display: grid; grid-template-columns: 7.5em 1fr; gap: 0 2.4em; margin: 0; position: relative; padding-bottom: 1.5em; }
li::before { content: ""; position: absolute; left: 8.62em; top: .5em; bottom: -.5em; width: 1px; background: var(--line); }
li:last-child::before { display: none; }
li::after { content: ""; position: absolute; left: 8.3em; top: .42em; width: .7em; height: .7em; rotate: 45deg; background: var(--surface); border: 2px solid var(--glass); box-sizing: border-box; }
li.turn::after { background: var(--cut); border-color: var(--cut); }
time { text-align: right; color: var(--muted); font-size: .92em; line-height: 1.8; }
h3 { margin: 0 0 .2em; font-size: 1em; }
li p { margin: 0; }
@container (max-width: 30em) {
  li { grid-template-columns: 1fr; padding-left: 1.6em; }
  li::before { left: .3em; }
  li::after { left: 0; }
  time { text-align: left; }
}
```
