import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import { chromium } from "@playwright/test";

const root = new URL("./", import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL("./probe-manifest.json", root), "utf8"));
assert.equal(process.env.QA_HOST_PROBE_MODE, manifest.mode);
assert.equal(process.env.QA_HOST_FIXTURE, manifest.hostFixture);
const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
const port = await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    server.close(() => resolve(port));
  });
});
// This is a host ownership diagnostic. It does not edit metadata or qualify HMR.
assert.equal(typeof port, "number");
const origin = `http://127.0.0.1:${port}`;
const log = fs.openSync(new URL("./dev.log", root), "w");
const child = spawn(process.execPath, ["node_modules/nuxt/bin/nuxt.mjs", "dev", "--host", "127.0.0.1", "--port", String(port)], {
  cwd: root,
  env: { ...process.env, NUXT_TELEMETRY_DISABLED: "1", NO_COLOR: "1" },
  stdio: ["ignore", log, log],
  detached: true,
});
fs.closeSync(log);
const receipt = { kind: "host-control-only diagnostic", productAcceptance: false, mode: process.env.QA_HOST_PROBE_MODE, hostFixture: process.env.QA_HOST_FIXTURE, launcherPid: child.pid, errors: [], passed: false };
let browser;
let page;
async function identity() {
  const response = await fetch(`${origin}/api/qa-identity`, { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  return response.json();
}
try {
  const ready = Date.now() + 90000;
  for (;;) {
    assert.ok(child.exitCode === null && child.signalCode === null, "development process exited");
    assert.ok(Date.now() < ready, "development server did not answer");
    const status = await fetch(origin, { signal: AbortSignal.timeout(5000) }).then((response) => response.status, () => 0);
    if (status === 200) break;
    await pause();
  }
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
  page.on("pageerror", (error) => receipt.errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") receipt.errors.push(message.text()); });
  receipt.identityBefore = await identity();
  await page.goto(`${origin}/host`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => {
    const button = document.getElementById("counter");
    return button && Object.getOwnPropertySymbols(button).some((key) => key.description === "_vei");
  });
  await page.locator("#counter").click();
  await page.waitForFunction(() => document.getElementById("counter")?.textContent === "1");
  const response = await fetch(`${origin}/host`, { signal: AbortSignal.timeout(5000) });
  const html = await response.text();
  fs.writeFileSync(new URL("./host-owned-server.html", root), html);
  receipt.hostMetadata = { status: response.status, client: await page.locator("#host-meta").textContent(), server: /<p[^>]*\bid="host-meta"[^>]*>(.*?)<\/p>/s.exec(html)?.[1] ?? null };
  receipt.counter = await page.locator("#counter").textContent();
  receipt.errorOverlays = await page.locator("vite-error-overlay").count();
  // Capture identity before the strict output assertion, including known failures.
  receipt.identityAfter = await identity();
  receipt.noRestart = child.exitCode === null && child.signalCode === null && JSON.stringify(receipt.identityBefore) === JSON.stringify(receipt.identityAfter);
  assert.deepEqual(receipt.hostMetadata, { status: 200, client: "host-owned", server: "host-owned" });
  assert.equal(receipt.counter, "1");
  assert.equal(receipt.noRestart, true);
  assert.equal(receipt.errorOverlays, 0);
  assert.deepEqual(receipt.errors, []);
  receipt.passed = true;
} catch (error) {
  receipt.error = error.stack ?? String(error);
  process.exitCode = 1;
} finally {
  if (page) fs.writeFileSync(new URL("./final-page.html", root), await page.content().catch(String));
  fs.writeFileSync(new URL("./host-probe-receipt.json", root), JSON.stringify(receipt, null, 2) + "\n");
  await browser?.close();
  if (child.pid && child.exitCode === null) process.kill(-child.pid, "SIGTERM");
  console.log(JSON.stringify(receipt, null, 2));
}
