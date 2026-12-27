---
name: Compare
description: Options side by side
pattern: kagome
order: 30
---

Compare the options the question is about. If it names none, pick the two to four most relevant ones. Choose four to seven rows that would really decide between them. Keep each cell under twelve words and put the citation in the cell. In `best`, repeat the option name that wins that row, or leave it empty if it is a tie. The verdict says who should pick what, in two sentences at most.

```shape
{
  "verdict": "Who should pick which option, and why",
  "options": ["Option A", "Option B"],
  "rows": [
    { "label": "What is compared", "cells": ["Option A on this [1]", "Option B on this [2]"], "best": "Option A" }
  ]
}
```

```template
<p class="verdict">{{verdict}}</p>
<div class="scroll">
  <table>
    <thead>
      <tr><th></th>{{#each options}}<th scope="col">{{this}}</th>{{/each}}</tr>
    </thead>
    <tbody>
      {{#each rows}}
      <tr>
        <th scope="row">{{label}}{{#if best}}<small>Best: {{best}}</small>{{/if}}</th>
        {{#each cells}}<td>{{this}}</td>{{/each}}
      </tr>
      {{/each}}
    </tbody>
  </table>
</div>
```

```style
.verdict { font-size: 1.2em; line-height: 1.5; margin: 0 0 1.4em; }
table { min-width: 34em; }
thead th { font-size: 1.05em; border-bottom: 2px solid var(--glass); }
tbody th { width: 9.5em; font-weight: 600; }
tbody th small { display: block; font-weight: 400; color: var(--glass-text); }
```
