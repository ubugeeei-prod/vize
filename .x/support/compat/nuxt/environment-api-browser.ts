import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  asStringArray,
  at,
  readJson,
} from "../../json-value.ts";
import { loadChromium, type Browser } from "./host-types.ts";

interface EnvironmentObservation {
  fault: string;
  entryPath: string;
  phase: string;
  serverRequests: Array<{
    phase: string;
    url: string | undefined;
    method: string | undefined;
    headers: http.IncomingHttpHeaders;
  }>;
  responses: Array<{ phase: string; url: string; path: string; status: number }>;
  failed: Array<{ phase: string; url: string; failure: { errorText: string } | null }>;
  errors: string[];
  consoleErrors: string[];
  consoleWarnings: string[];
  browser?: string;
  origin?: string;
  home?: { greeting: string | null; href: string | null };
  clientAbout?: { about: string | null; witness: string | null };
  back?: { greeting: string | null };
  directAbout?: { about: string | null };
}

/** Join the finalized server manifest to every physical public asset and HTML entry. */
export function assertEnvironmentManifest(value: unknown, publicRoot: string) {
  const manifest = asRecord(value, "complete finalized manifest");
  const entries = Object.values(manifest).filter((chunk) => at(chunk, "isEntry") === true);
  assert.equal(entries.length, 1, "the complete SPA manifest must own one entry");
  const assets = new Map<string, { bytes: number; sha256: string }>();
  for (const [key, value] of Object.entries(manifest)) {
    const chunk = asRecord(value, key);
    const chunkFile = asString(chunk.file, `${key}: a physical chunk is required`);
    for (const field of ["imports", "dynamicImports"]) {
      for (const dependency of asStringArray(chunk[field] ?? [], `${key}.${field}`))
        assert.ok(Object.hasOwn(manifest, dependency), `${key}: unowned ${field} ${dependency}`);
    }
    for (const file of [
      chunkFile,
      ...asStringArray(chunk.css ?? []),
      ...asStringArray(chunk.assets ?? []),
    ]) {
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
    assert.equal(at(manifest, page, "src"), page, `${page}: preserve the authored manifest owner`);
  const entryPath = `/_nuxt/${asString(at(entries[0], "file"))}`;
  for (const page of ["index.html", "200.html", "404.html"]) {
    const html = fs.readFileSync(path.join(publicRoot, page), "utf8");
    const scripts = [...html.matchAll(/<script\b[^>]*>/gu)]
      .map(([tag]) => ({
        module: /\btype=(["'])module\1/u.test(tag),
        source: /\bsrc=(["'])([^"']+)\1/u.exec(tag)?.[2],
      }))
      .filter((script) => script.module && script.source !== undefined);
    assert.equal(scripts.length, 1, `${page}: one finalized client entry`);
    const source = new URL(asString(scripts[0]?.source), "http://fixture.local");
    assert.equal(source.origin, "http://fixture.local");
    assert.equal(source.pathname, entryPath, `${page}: entry must belong to the final manifest`);
  }
  return { manifest, entryPath, assets: [...assets] };
}

/** Visible authored behavior, including a client-side route transition in the same document. */
export function assertEnvironmentRuntime(value: unknown) {
  const result = asRecord(value, "runtime observation");
  assert.deepEqual(result.errors, [], "runtime page errors");
  assert.deepEqual(result.consoleErrors, [], "runtime console errors");
  assert.deepEqual(result.failed, [], "runtime failed requests");
  assert.deepEqual(
    asArray(result.responses).filter((response) => asNumber(at(response, "status")) >= 400),
    [],
    "runtime HTTP failures",
  );
  assert.deepEqual(result.home, { greeting: "generated", href: "/about" }, "runtime home");
  assert.deepEqual(result.clientAbout, { about: "about", witness: "kept" }, "runtime client route");
  assert.deepEqual(result.back, { greeting: "generated" }, "runtime history repair");
  assert.deepEqual(result.directAbout, { about: "about" }, "runtime direct route");
}

/** Keep real Chromium packets. Faults alter controlled HTTP responses, never built output files. */
export async function observeEnvironmentGenerate(
  workspace: string,
  root: string,
  artifacts: string,
  fault = "none",
) {
  assert.ok(["none", "missing-entry", "throwing-entry"].includes(fault));
  fs.mkdirSync(artifacts, { recursive: true });
  const publicRoot = path.join(workspace, ".output/public");
  // Environment API builds keep this output virtually; classic builds also emit an .mjs.
  // Capture after every build:manifest listener, immediately before Nuxt precomputes it.
  const manifests = fs.readdirSync(path.join(workspace, "manifest-observations")).sort();
  assert.ok(manifests.length > 0, "Nuxt must finalize a complete client manifest");
  const manifestPath = path.join(workspace, "manifest-observations", manifests.at(-1)!);
  const manifest = readJson(manifestPath);
  fs.copyFileSync(manifestPath, path.join(artifacts, "client.manifest.json"));
  const graph = assertEnvironmentManifest(manifest, publicRoot);
  fs.writeFileSync(path.join(artifacts, "manifest.json"), JSON.stringify(graph, null, 2) + "\n");
  const result: EnvironmentObservation = {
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
    const pathname = new URL(request.url ?? "/", "http://fixture.local").pathname;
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
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser: Browser | undefined;
  try {
    browser = await loadChromium(root).launch();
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
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const origin = `http://127.0.0.1:${address.port}`;
    result.origin = origin;
    const text = async (selector: string) =>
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
      (globalThis as unknown as { __vizeEnvironmentWitness?: string }).__vizeEnvironmentWitness =
        "kept";
    });
    result.phase = "client-about";
    await page.getByRole("link", { name: "About", exact: true }).click();
    await page.waitForURL(`${origin}/about`);
    await page.locator("#about").waitFor();
    await page.waitForLoadState("networkidle");
    result.clientAbout = {
      about: await text("#about"),
      witness: await page.evaluate(
        () =>
          (globalThis as unknown as { __vizeEnvironmentWitness?: string })
            .__vizeEnvironmentWitness ?? null,
      ),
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
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }
}
