#!/usr/bin/env node
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    port: { type: 'string', short: 'p' },
    host: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log(`kiriko [--port 5454] [--host 127.0.0.1]

Settings live in ~/.kiriko (change it with KIRIKO_HOME).`);
  process.exit();
}
if (values.port) process.env.KIRIKO_PORT = values.port;
if (values.host) process.env.KIRIKO_HOST = values.host;

try {
  const { start } = await import('../server/index.js');
  const { getProviders } = await import('../server/providers.js');
  const url = await start();
  const names = (await getProviders()).map((p) => p.label);
  console.log(`Kiriko is at ${url}`);
  console.log(names.length ? `Answers can come from: ${names.join(', ')}` : 'No model found yet. Install Claude Code, Codex or Ollama, or edit ~/.kiriko/config.yaml');
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `Port ${err.port} is taken. Try: kiriko --port ${err.port + 1}` : err.message);
  process.exit(1);
}
