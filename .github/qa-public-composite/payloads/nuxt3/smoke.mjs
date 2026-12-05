import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import { chromium } from "@playwright/test";

const root = new URL("./", import.meta.url);
const baseline = process.argv.includes("--baseline");
const port = await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    server.close(() => resolve(port));
  });
});
const origin = `http://127.0.0.1:${port}`;
const log = fs.openSync(new URL("./dev.log", root), "w");
const child = spawn(process.execPath, ["node_modules/nuxt/bin/nuxt.mjs", "dev", "--host", "127.0.0.1", "--port", String(port)], {
  cwd: root,
  env: { ...process.env, NUXT_TELEMETRY_DISABLED: "1", NO_COLOR: "1" },
  stdio: ["ignore", log, log],
  detached: true,
});
fs.closeSync(log);
const receipt = { baseline, package: "@vizejs/nuxt", version: JSON.parse(fs.readFileSync(new URL("./node_modules/@vizejs/nuxt/package.json", root))).version, nuxt: "3.19.3", launcherPid: child.pid, errors: [], passed: false };
let browser;
let page;
const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
async function serverMeta(file) {
  const response = await fetch(origin, { signal: AbortSignal.timeout(5000) });
  const html = await response.text();
  fs.writeFileSync(new URL(file, root), html);
  return { status: response.status, value: /<p[^>]*\bid="page-meta"[^>]*>(.*?)<\/p>/s.exec(html)?.[1] ?? null };
}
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
  page.on("console", (message) => {
    if (message.type() === "error") receipt.errors.push(message.text());
  });
  await page.goto(origin, { waitUntil: "networkidle" });
  await page.waitForFunction(() => {
    const button = document.getElementById("counter");
    return button && Object.getOwnPropertySymbols(button).some((key) => key.description === "_vei");
  });
  await page.locator("#counter").click();
  await page.waitForFunction(() => document.getElementById("counter")?.textContent === "1");
  receipt.initial = { counter: await page.locator("#counter").textContent(), clientMeta: await page.locator("#page-meta").textContent(), server: await serverMeta("./initial-server.html") };
  assert.deepEqual(receipt.initial, { counter: "1", clientMeta: "meta-one", server: { status: 200, value: "meta-one" } });
  receipt.identityBefore = await identity();

  const file = new URL("./app/pages/index.vue", root);
  const source = fs.readFileSync(file, "utf8");
  assert.equal(source.split('"meta-one"').length, 2);
  fs.writeFileSync(file, source.replace('"meta-one"', '"meta-two"'));
  const deadline = Date.now() + 30000;
  let stable = 0;
  do {
    receipt.after = { clientMeta: await page.locator("#page-meta").textContent(), server: await serverMeta("./edited-server.html") };
    const matches = receipt.after.clientMeta === "meta-two" && receipt.after.server.status === 200 && receipt.after.server.value === "meta-two";
    stable = matches ? stable + 1 : 0;
    if (stable >= 4) break;
    await pause();
  } while (Date.now() < deadline);
  fs.writeFileSync(new URL("./edited-page.html", root), await page.content());
  receipt.metadataErrorOverlays = await page.locator("vite-error-overlay").count();
  assert.equal(receipt.metadataErrorOverlays, 0);
  // This compatibility control is green before and after the unpublished bridge:
  // a different plugin supplies its own macro module for this physical page.
  await page.goto(`${origin}/host`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => {
    const button = document.getElementById("counter");
    return button && Object.getOwnPropertySymbols(button).some((key) => key.description === "_vei");
  });
  await page.locator("#counter").click();
  await page.waitForFunction(() => document.getElementById("counter")?.textContent === "1");
  const hostResponse = await fetch(`${origin}/host`, { signal: AbortSignal.timeout(5000) });
  const hostHtml = await hostResponse.text();
  fs.writeFileSync(new URL("./host-owned-server.html", root), hostHtml);
  receipt.hostMetadata = {
    status: hostResponse.status,
    client: await page.locator("#host-meta").textContent(),
    server: /<p[^>]*\bid="host-meta"[^>]*>(.*?)<\/p>/s.exec(hostHtml)?.[1] ?? null,
  };
  receipt.identityAfter = await identity();
  receipt.errorOverlays = await page.locator("vite-error-overlay").count();
  receipt.noRestart = child.exitCode === null && child.signalCode === null && JSON.stringify(receipt.identityBefore) === JSON.stringify(receipt.identityAfter);
  assert.deepEqual(receipt.hostMetadata, { status: 200, client: "host-owned", server: "host-owned" });
  receipt.passed = stable >= 4 && receipt.noRestart && receipt.errors.length === 0 && receipt.errorOverlays === 0;
  if (baseline) {
    assert.equal(receipt.passed, false, "negative control unexpectedly passed");
    assert.deepEqual(receipt.after, { clientMeta: "meta-one", server: { status: 200, value: "meta-one" } });
    assert.equal(receipt.noRestart, true);
    assert.equal(receipt.errorOverlays, 0);
    assert.deepEqual(receipt.errors, []);
  } else assert.equal(receipt.passed, true, "client/SSR metadata must update without restarting the server");
} catch (error) {
  receipt.error = error.stack ?? String(error);
  process.exitCode = 1;
} finally {
  if (page) fs.writeFileSync(new URL("./final-page.html", root), await page.content().catch(String));
  fs.writeFileSync(new URL("./receipt.json", root), JSON.stringify(receipt, null, 2) + "\n");
  await browser?.close();
  if (child.pid && child.exitCode === null) process.kill(-child.pid, "SIGTERM");
  console.log(JSON.stringify(receipt, null, 2));
}
