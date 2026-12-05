import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
const binary = process.argv[2];
const child = spawn(binary, ['lsp'], { stdio: ['pipe', 'pipe', 'pipe'] });
const client = [], server = [], messages = [], requests = [];
const pending = new Map();
let buffered = Buffer.alloc(0), stderr = '', processError = null;
const ended = new Promise(resolve => {
  child.on('error', error => { processError = error.message; });
  child.on('close', (code, signal) => resolve({ code, signal }));
});
child.stdin.on('error', error => { processError = error.message; });
child.stderr.on('data', chunk => { stderr += chunk; });
child.stdout.on('data', chunk => {
  server.push(Buffer.from(chunk));
  buffered = Buffer.concat([buffered, chunk]);
  try {
    for (;;) {
      const split = buffered.indexOf('\r\n\r\n');
      if (split < 0) return;
      const match = /^Content-Length: (\d+)$/mi.exec(buffered.subarray(0, split).toString('ascii'));
      if (!match) throw new Error('Invalid LSP Content-Length');
      const end = split + 4 + Number(match[1]);
      if (buffered.length < end) return;
      const message = JSON.parse(buffered.subarray(split + 4, end).toString('utf8'));
      buffered = buffered.subarray(end);
      messages.push(message);
      if (Object.hasOwn(message, 'id') && !Object.hasOwn(message, 'method')) {
        const waiter = pending.get(message.id);
        if (waiter) { clearTimeout(waiter.timer); pending.delete(message.id); waiter.resolve(message); }
      }
    }
  } catch (error) { processError = error.message; }
});
function send(packet) {
  const body = Buffer.from(JSON.stringify(packet));
  const frame = Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  client.push(frame);
  child.stdin.write(frame);
}
function request(id, method, params) {
  return new Promise(resolve => {
    const timer = setTimeout(() => { pending.delete(id); resolve(null); }, 5000);
    pending.set(id, { resolve, timer });
    send({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
  });
}
const report = { initialized: false, requests, shutdown: null, exit: null };
let exitTimer;
try {
  const initialize = await request(1, 'initialize', { capabilities: {}, initializationOptions: { enabled: false } });
  report.initializeResponse = initialize;
  report.initialized = initialize?.jsonrpc === '2.0' && initialize.id === 1 && !Object.hasOwn(initialize, 'error') && typeof initialize.result?.capabilities === 'object';
  if (report.initialized) {
    send({ jsonrpc: '2.0', method: 'initialized', params: {} });
    send({ jsonrpc: '2.0', method: '$/unknownNotification', params: {} });
    send({ jsonrpc: '2.0', method: '$/cancelRequest', params: { id: 99999 } });
    for (const [id, method, params] of [[0, '$/unknownRequest', {}], ['request-雪', '$/anotherRequest', null], [3, '$/cancelRequest', { id: 42 }]]) {
      const response = await request(id, method, params);
      requests.push({ id, method, response, timedOut: response === null });
    }
    report.shutdown = await request(4, 'shutdown');
    send({ jsonrpc: '2.0', method: 'exit' });
    report.exit = await Promise.race([ended, new Promise(resolve => { exitTimer = setTimeout(() => resolve({ timedOut: true }), 5000); })]);
  }
} catch (error) { report.error = { message: error.message, stack: error.stack }; }
finally {
  clearTimeout(exitTimer);
  for (const waiter of pending.values()) clearTimeout(waiter.timer);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  const clientBytes = Buffer.concat(client), serverBytes = Buffer.concat(server);
  Object.assign(report, { messages, stderr, processError, buffered: buffered.length, clientWireBase64: clientBytes.toString('base64'), serverWireBase64: serverBytes.toString('base64'), clientSha256: createHash('sha256').update(clientBytes).digest('hex'), serverSha256: createHash('sha256').update(serverBytes).digest('hex') });
  console.log(JSON.stringify(report, null, 2));
}
