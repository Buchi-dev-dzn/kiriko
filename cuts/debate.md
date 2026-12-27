---
name: Both sides
description: The best case for and against
pattern: asanoha
order: 60
---

Lay out the strongest honest case on each side, two to four points each, as the people who hold that view would put it. Do not balance for the sake of balance: if the evidence leans one way, say so in `verdict` and say how far. In `unknown`, name what nobody has settled yet.

```shape
{
  "claim": "The claim being debated, as a statement",
  "for": [{ "point": "Short point", "why": "The evidence, in one or two sentences [1]" }],
  "against": [{ "point": "Short point", "why": "The evidence, in one or two sentences [2]" }],
  "verdict": "Where the evidence points, and how strongly",
  "unknown": "What is still open"
}
```

```template
<p class="claim">{{claim}}</p>
<div class="sides">
  <section>
    <h3>For</h3>
    {{#each for}}<h4>{{point}}</h4><p>{{why}}</p>{{/each}}
  </section>
  <section class="against">
    <h3>Against</h3>
    {{#each against}}<h4>{{point}}</h4><p>{{why}}</p>{{/each}}
  </section>
</div>
{{#if verdict}}<h3>Where it lands</h3><p>{{verdict}}</p>{{/if}}
{{#if unknown}}<h3>Still open</h3><p>{{unknown}}</p>{{/if}}
```

```style
.claim { font-size: 1.35em; line-height: 1.4; font-weight: 600; margin: 0 0 1.2em; }
.sides { display: grid; grid-template-columns: 1fr 1fr; gap: 2em; margin-bottom: 2em; }
.sides h3 { margin: 0 0 .8em; padding-bottom: .4em; border-bottom: 3px solid var(--glass); }
.sides .against h3 { border-color: var(--cut); }
h4 { margin: 1em 0 .2em; font-size: 1em; }
.sides p { margin: 0; }
@container (max-width: 36em) { .sides { grid-template-columns: 1fr; } }
```
