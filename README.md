<p align="center">
  <img src="web/icon.svg" width="112" alt="Kiriko icon: a cut glass tumbler with one red diamond">
</p>

<h1 align="center">Kiriko</h1>

<p align="center">
  A search engine that answers, running on your own computer.<br>
  It writes with the AI you already have, and you decide what an answer looks like.
</p>

<p align="center">
  <a href="https://github.com/Buchi-dev-dzn/kiriko/actions/workflows/test.yml"><img src="https://github.com/Buchi-dev-dzn/kiriko/actions/workflows/test.yml/badge.svg" alt="Test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-17339b" alt="MIT license"></a>
</p>

![The Kiriko start page: a search bar on blue cut glass, with a row of answer formats below it](docs/images/home.png)

Ask a question. Kiriko searches the web, reads the pages, and writes an answer with a source for every claim.

What makes it different is the **cut**. Edo Kiriko is Japanese cut glass: the same blue glass becomes something else depending on the pattern you grind into it. Here, the same sources become a comparison table, a timeline, a set of steps, or a layout you made up yourself. Switching cuts doesn't search again.

| Compare | Timeline |
| --- | --- |
| ![Heat pump and gas boiler compared in a table, with numbered sources](docs/images/compare.png) | ![The history of the James Webb telescope as a timeline](docs/images/timeline.png) |

## Start

You need [Node.js](https://nodejs.org) 22.22 or newer, and at least one of the models below.

```sh
git clone https://github.com/Buchi-dev-dzn/kiriko.git
cd kiriko
npm install
npm start
```

Open <http://localhost:5454>. There is no account and no build step.

## Use the AI you have

Kiriko looks for these when it starts and lists what it finds:

| | How it connects |
| --- | --- |
| **Claude Code** | The `claude` command, with your existing sign-in |
| **Codex** | The `codex` command, with your existing sign-in. Answers arrive in one piece |
| **Ollama** | Any model you have pulled |
| **LM Studio** | Its local server on port 1234 |
| **OpenAI, OpenRouter** | `OPENAI_API_KEY` or `OPENROUTER_API_KEY` |
| **Any other CLI** | One entry in the config file |
| **Any OpenAI-style server** | llama.cpp, vLLM and the like, one entry in the config file |

Adding a CLI takes four lines in `~/.kiriko/config.yaml`:

```yaml
providers:
  llm:
    type: command
    command: [llm, -m, "{model}", -s, "{system}"]
    models: [gpt-4o-mini, mistral-small]
```

Every option is explained in [config.example.yaml](config.example.yaml). Under each answer you can pick another model and have it write the same cut again, which is a quick way to compare models.

Small local models follow simple cuts well. For the ones with a layout, Kiriko asks Ollama to enforce the format, so even a 4B model fills in a table.

## Make your own cut

Describe the answer you want to see. Your model drafts the cut, and you adjust it with a live preview.

![The cut editor, showing a recipe card next to the prompt that produces it](docs/images/editor.png)

A cut is one Markdown file: a prompt and, if you want a layout of your own, an example of the data, an HTML template and some CSS. This is a whole one:

```markdown
---
name: Like I'm ten
description: Short words, one good comparison
pattern: shippo
---

Explain it to a curious ten-year-old in under 120 words.
Use one comparison from everyday life.
```

Save it in `~/.kiriko/cuts/` or paste it into the editor. The [guide to cuts](docs/cuts.md) covers templates and styling. Six come built in: Answer, Brief, Compare, Timeline, Steps and Both sides.

The rest of the look is yours too: six glass colours, light and dark, and a box for your own CSS.

![A recipe card made with a custom cut, in dark mode with emerald glass](docs/images/recipe-dark.png)

## Where results come from

It works without a key or an account. Kiriko uses the first of these that is available and moves to the next one if it fails:

1. **SearXNG**, your own private search engine. This gives the steadiest results. With Docker, run `docker compose up -d` in this folder and Kiriko finds it.
2. **Brave Search** or **Tavily**, if you set `BRAVE_API_KEY` or `TAVILY_API_KEY`.
3. **DuckDuckGo**. No setup, but it blocks you for a while after many searches.
4. The **web search inside Claude Code or Codex**. Slower, and rarely blocked.

You can also search only Wikipedia or arXiv papers, or skip the search.

**As your browser's search engine:** add `http://localhost:5454/?q=%s` as a custom search engine. Append `&cut=brief` to choose a cut.

## Privacy and safety

- Questions, sources and answers are plain files in `~/.kiriko` on your computer. Kiriko collects nothing.
- Your question goes to the search engine, and the question and page text go to the model you chose. With Ollama, the writing happens on your machine.
- Web pages can contain text that tries to give an AI orders. Claude Code therefore runs with every tool off. Codex runs in a read-only sandbox with its shell, apps and browser off. If you add another CLI, switch its tools off yourself.
- The page never loads anything from other sites, and Kiriko refuses to read addresses on your local network.
- Kiriko only listens on this computer. To open it to others you have to set a token first. Put HTTPS in front of it if it leaves your home network.

## Working on Kiriko

```sh
npm run dev    # restarts when server files change
npm test
```

It is plain JavaScript with no build step, so what you read is what runs.

| | |
| --- | --- |
| `server/ask.js` | The path from question to answer, and the prompt |
| `server/providers.js` | Models and CLIs |
| `server/search.js`, `server/read.js` | Search engines, and reading pages |
| `web/` | The interface |
| `cuts/` | The built-in cuts |

New cuts, search engines and providers are the most useful things to contribute. It has been developed on macOS and is tested on Linux. Windows is untested.

## License

[MIT](LICENSE). The typeface is [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) under the SIL Open Font License.
