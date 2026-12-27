import { parentPort } from 'node:worker_threads';
import { Readability } from '@mozilla/readability';
import { JSDOM, VirtualConsole } from 'jsdom';

parentPort.on('message', ({ id, html, url }) => {
  try {
    // Scripts never run: JSDOM leaves them inert unless told otherwise.
    const dom = new JSDOM(html, { url, virtualConsole: new VirtualConsole() });
    const { document } = dom.window;
    const article = new Readability(document.cloneNode(true)).parse();
    let text;
    if (article?.content) {
      const body = new JSDOM(article.content).window.document.body;
      // Keep table cells and blocks apart, textContent glues them together.
      for (const cell of body.querySelectorAll('td, th')) cell.append(' | ');
      for (const block of body.querySelectorAll('p, li, tr, h1, h2, h3, h4, h5, h6, pre, blockquote, br, div')) block.append('\n');
      text = body.textContent;
    }
    if (!text || text.trim().length < 200) {
      for (const el of document.querySelectorAll('script, style, noscript, nav, footer')) el.remove();
      text = document.body?.textContent || '';
    }
    dom.window.close();
    parentPort.postMessage({ id, text });
  } catch (err) {
    parentPort.postMessage({ id, error: err.message });
  }
});
