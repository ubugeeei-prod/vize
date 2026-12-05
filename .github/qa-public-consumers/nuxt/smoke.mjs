import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const requested = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).dependencies['@vizejs/nuxt'];
const installed = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/@vizejs/nuxt/package.json'))).version;
assert.equal(installed, requested);
const raw = path.join(root, 'raw');
fs.mkdirSync(raw);
const listener = createServer();
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const argv = ['dev', '--host', '127.0.0.1', '--port', String(port)];
fs.writeFileSync(path.join(raw, 'nuxt-server-command.json'), JSON.stringify({ command: path.join(root, 'node_modules/.bin/nuxt'), argv, cwd: root, node: process.version }, null, 2));
const child = spawn(path.join(root, 'node_modules/.bin/nuxt'), argv, { cwd: root, env: { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}`, NUXT_TELEMETRY_DISABLED: '1', BROWSER: 'none' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
for (const [stream, filename] of [[child.stdout, 'nuxt-server.stdout'], [child.stderr, 'nuxt-server.stderr']]) stream.on('data', chunk => { logs += chunk; fs.appendFileSync(path.join(raw, filename), chunk); });
const receipt = { package: '@vizejs/nuxt', version: installed, results: [] };
let childError;
child.on('error', error => { childError = error.message; });
try {
  const deadline = Date.now() + 120000;
  let ready = false;
  while (Date.now() < deadline && child.exitCode === null && !childError) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(5000) });
      await response.text();
      if (response.status !== 503) { ready = true; break; }
    } catch { /* Server startup; individual route errors are captured below. */ }
    await delay(500);
  }
  receipt.ready = ready;
  for (const page of ['composer', 'exported', 'computed', 'initializer']) {
    const offset = logs.length;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/${page}`, { signal: AbortSignal.timeout(30000) });
      const html = await response.text();
      fs.writeFileSync(path.join(raw, `nuxt-${page}.html`), html);
      await delay(100);
      const routeLogs = logs.slice(offset);
      fs.writeFileSync(path.join(raw, `nuxt-${page}.logs`), routeLogs);
      const value = html.match(new RegExp(`<p\\b[^>]*\\bid=["']${page}-result["'][^>]*>([\\s\\S]*?)<\\/p>`))?.[1]?.replace(/<!--[\s\S]*?-->/g, '').trim() ?? null;
      const combined = html + '\n' + routeLogs;
      const symptoms = ['count is not defined', "Cannot access '$t' before initialization"].filter(text => combined.includes(text) || combined.includes(text.replaceAll("'", '&#39;')));
      receipt.results.push({ page, status: response.status, value, symptoms, headers: Object.fromEntries(response.headers) });
    } catch (error) { receipt.results.push({ page, status: null, value: null, error: { message: error.message, stack: error.stack } }); }
  }
} catch (error) { receipt.error = { message: error.message, stack: error.stack }; }
finally {
  receipt.childError = childError ?? null;
  receipt.serverBeforeCleanup = { status: child.exitCode, signal: child.signalCode };
  child.kill('SIGTERM');
  await Promise.race([once(child, 'exit'), delay(3000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
  receipt.serverAfterCleanup = { status: child.exitCode, signal: child.signalCode };
  fs.writeFileSync(path.join(root, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt));
}
