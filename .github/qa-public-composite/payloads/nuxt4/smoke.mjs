import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, delimiter } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const requested = JSON.parse(readFileSync(new URL("package.json", import.meta.url))).dependencies["@vizejs/nuxt"];
const installed = JSON.parse(readFileSync(new URL("node_modules/@vizejs/nuxt/package.json", import.meta.url))).version;
assert.equal(installed, requested);
const listener = createServer();
listener.listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const child = spawn(`${root}/node_modules/.bin/nuxt`, ["dev", "--host", "127.0.0.1", "--port", String(port)], {
  cwd: root,
  env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`, NUXT_TELEMETRY_DISABLED: "1", BROWSER: "none" },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
for (const stream of [child.stdout, child.stderr]) {
  stream.on("data", (chunk) => { logs = (logs + chunk).slice(-64000); });
}
const receipts = [];
try {
  const deadline = Date.now() + 120000;
  let response;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Nuxt exited ${child.exitCode}\n${logs}`);
    try {
      response = await fetch(`http://127.0.0.1:${port}/composer`, { signal: AbortSignal.timeout(15000) });
      if (response.status === 503) { response = undefined; await delay(500); continue; }
      break;
    }
    catch { await delay(500); }
  }
  assert.ok(response, `Nuxt did not become ready\n${logs}`);
  for (const [page, expected] of [["composer", "local welcome|en|7"], ["exported", "authored:welcome"], ["computed", "en"], ["initializer", "global welcome|en"]]) {
    const result = page === "composer" ? response : await fetch(`http://127.0.0.1:${port}/${page}`);
    const html = await result.text();
    const marker = html.match(new RegExp(`<p\\b[^>]*\\bid=["']${page}-result["'][^>]*>([\\s\\S]*?)<\\/p>`))?.[1]
      ?.replace(/<!--[\s\S]*?-->/g, "").trim();
    receipts.push({ page, status: result.status, value: marker ?? null, expected });
  }
  const failures = receipts.filter((result) => result.status !== 200 || result.value !== result.expected);
  const receipt = { package: "@vizejs/nuxt", version: installed, passed: failures.length === 0, results: receipts };
  writeFileSync(new URL("receipt.json", import.meta.url), JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify(receipt));
  assert.deepEqual(failures, [], logs);
} finally {
  child.kill("SIGTERM");
  await Promise.race([once(child, "exit"), delay(3000)]);
  if (child.exitCode === null) child.kill("SIGKILL");
}
