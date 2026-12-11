import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Join the finalized server manifest to every physical public asset and HTML entry. */
export function assertEnvironmentManifest(manifest, publicRoot) {
  assert.ok(manifest && typeof manifest === "object" && !Array.isArray(manifest));
  const entries = Object.values(manifest).filter((chunk) => chunk.isEntry);
  assert.equal(entries.length, 1, "the complete SPA manifest must own one entry");
  const assets = new Map();
  for (const [key, chunk] of Object.entries(manifest)) {
    assert.equal(typeof chunk.file, "string", `${key}: a physical chunk is required`);
    for (const field of ["imports", "dynamicImports"]) {
      assert.ok(chunk[field] === undefined || Array.isArray(chunk[field]));
      for (const dependency of chunk[field] ?? [])
        assert.ok(Object.hasOwn(manifest, dependency), `${key}: unowned ${field} ${dependency}`);
    }
    for (const field of ["css", "assets"])
      assert.ok(chunk[field] === undefined || Array.isArray(chunk[field]));
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      assert.equal(typeof file, "string");
      assert.ok(!path.isAbsolute(file) && !file.split(/[\\/]/u).includes(".."));
      const filename = path.join(publicRoot, "_nuxt", file);
      const bytes = fs.readFileSync(filename);
      assets.set(`/_nuxt/${file}`, {
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }
  }
  for (const page of ["pages/index.vue", "pages/about.vue"])
    assert.equal(manifest[page]?.src, page, `${page}: preserve the authored manifest owner`);
  const entryPath = `/_nuxt/${entries[0].file}`;
  for (const page of ["index.html", "200.html", "404.html"]) {
    const html = fs.readFileSync(path.join(publicRoot, page), "utf8");
    const scripts = [...html.matchAll(/<script\b[^>]*>/gu)]
      .map(([tag]) => ({
        module: /\btype=(["'])module\1/u.test(tag),
        source: /\bsrc=(["'])([^"']+)\1/u.exec(tag)?.[2],
      }))
      .filter((script) => script.module && script.source !== undefined);
    assert.equal(scripts.length, 1, `${page}: one finalized client entry`);
    const source = new URL(scripts[0].source, "http://fixture.local");
    assert.equal(source.origin, "http://fixture.local");
    assert.equal(source.pathname, entryPath, `${page}: entry must belong to the final manifest`);
  }
  return { manifest, entryPath, assets: [...assets] };
}

/** Visible authored behavior, including a client-side route transition in the same document. */
export function assertEnvironmentRuntime(result) {
  assert.deepEqual(result.errors, [], "runtime page errors");
  assert.deepEqual(result.consoleErrors, [], "runtime console errors");
  assert.deepEqual(result.failed, [], "runtime failed requests");
  assert.deepEqual(
    result.responses.filter((response) => response.status >= 400),
    [],
    "runtime HTTP failures",
  );
  assert.deepEqual(result.home, { greeting: "generated", href: "/about" }, "runtime home");
  assert.deepEqual(result.clientAbout, { about: "about", witness: "kept" }, "runtime client route");
  assert.deepEqual(result.back, { greeting: "generated" }, "runtime history repair");
  assert.deepEqual(result.directAbout, { about: "about" }, "runtime direct route");
}

/** Keep real Chromium packets. Faults alter controlled HTTP responses, never built output files. */
export async function observeEnvironmentGenerate(workspace, root, artifacts, fault = "none") {
  assert.ok(["none", "missing-entry", "throwing-entry"].includes(fault));
  fs.mkdirSync(artifacts, { recursive: true });
  const publicRoot = path.join(workspace, ".output/public");
  const manifestPath = path.join(workspace, ".nuxt/dist/server/client.manifest.mjs");
  const { default: manifest } = await import(
    pathToFileURL(manifestPath).href + `?arm=${path.basename(artifacts)}`
  );
  fs.copyFileSync(manifestPath, path.join(artifacts, "client.manifest.mjs"));
  const graph = assertEnvironmentManifest(manifest, publicRoot);
  fs.writeFileSync(path.join(artifacts, "manifest.json"), JSON.stringify(graph, null, 2) + "\n");
  const result = {
    fault,
    entryPath: graph.entryPath,
    phase: "home",
    serverRequests: [],
    responses: [],
    failed: [],
    errors: [],
    consoleErrors: [],
    consoleWarnings: [],
  };
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, "http://fixture.local").pathname;
    result.serverRequests.push({
      phase: result.phase,
      url: request.url,
      method: request.method,
      headers: request.headers,
    });
    response.setHeader("Cache-Control", "no-store");
    if (pathname === graph.entryPath && fault === "missing-entry") {
      response.statusCode = 404;
      response.end("missing entry control");
      return;
    }
    if (pathname === graph.entryPath && fault === "throwing-entry") {
      response.setHeader("Content-Type", "text/javascript");
      response.end('throw new Error("vize-environment-entry-control");');
      return;
    }
    const relative = pathname === "/" ? "index.html" : pathname.slice(1);
    let filename = path.resolve(publicRoot, relative);
    if (!filename.startsWith(publicRoot + path.sep)) {
      response.statusCode = 404;
      response.end();
      return;
    }
    if (pathname === "/about") {
      filename = fs.existsSync(path.join(publicRoot, "about/index.html"))
        ? path.join(publicRoot, "about/index.html")
        : path.join(publicRoot, "200.html");
    }
    try {
      const bytes = fs.readFileSync(filename);
      response.setHeader(
        "Content-Type",
        filename.endsWith(".js")
          ? "text/javascript"
          : filename.endsWith(".css")
            ? "text/css"
            : filename.endsWith(".json")
              ? "application/json"
              : "text/html",
      );
      response.end(bytes);
    } catch {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    const { chromium } = createRequire(path.join(root, "tests/package.json"))("@playwright/test");
    browser = await chromium.launch();
    result.browser = browser.version();
    const page = await browser.newPage();
    page.on("pageerror", (error) => result.errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") result.consoleErrors.push(message.text());
      if (message.type() === "warning") result.consoleWarnings.push(message.text());
    });
    page.on("requestfailed", (request) =>
      result.failed.push({ phase: result.phase, url: request.url(), failure: request.failure() }),
    );
    page.on("response", (response) =>
      result.responses.push({
        phase: result.phase,
        url: response.url(),
        path: new URL(response.url()).pathname,
        status: response.status(),
      }),
    );
    const origin = `http://127.0.0.1:${server.address().port}`;
    result.origin = origin;
    const text = async (selector) =>
      (await page.locator(selector).count()) ? page.locator(selector).textContent() : null;
    const snapshot = async () =>
      fs.writeFileSync(path.join(artifacts, `${result.phase}.html`), await page.content());
    await page.goto(origin, { waitUntil: "networkidle" });
    result.home = {
      greeting: await text("#greeting"),
      href: (await page.getByRole("link", { name: "About", exact: true }).count())
        ? await page.getByRole("link", { name: "About", exact: true }).getAttribute("href")
        : null,
    };
    await snapshot();
    // Reject either controlled fault before attempting navigation through an unmounted app.
    assert.deepEqual(result.errors, [], "runtime page errors");
    assert.deepEqual(
      result.responses.filter((response) => response.status >= 400),
      [],
      "runtime HTTP failures",
    );
    assert.deepEqual(result.home, { greeting: "generated", href: "/about" }, "runtime home");
    await page.evaluate(() => {
      window.__vizeEnvironmentWitness = "kept";
    });
    result.phase = "client-about";
    await page.getByRole("link", { name: "About", exact: true }).click();
    await page.waitForURL(`${origin}/about`);
    await page.locator("#about").waitFor();
    await page.waitForLoadState("networkidle");
    result.clientAbout = {
      about: await text("#about"),
      witness: await page.evaluate(() => window.__vizeEnvironmentWitness ?? null),
    };
    await snapshot();
    result.phase = "back";
    await page.goBack({ waitUntil: "networkidle" });
    await page.locator("#greeting").waitFor();
    result.back = { greeting: await text("#greeting") };
    await snapshot();
    result.phase = "direct-about";
    await page.goto(`${origin}/about`, { waitUntil: "networkidle" });
    await page.locator("#about").waitFor();
    result.directAbout = { about: await text("#about") };
    await snapshot();
    assertEnvironmentRuntime(result);
    return result;
  } finally {
    fs.writeFileSync(
      path.join(artifacts, "browser-raw.json"),
      JSON.stringify(result, null, 2) + "\n",
    );
    try {
      await browser?.close();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
}
