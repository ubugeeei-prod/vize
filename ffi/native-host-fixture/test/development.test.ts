import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { startNativeDevelopment } from "../scripts/development.ts";
import {
  createNativeRefreshFixture,
  type NativeRefreshFixture,
} from "../scripts/refresh-fixture.ts";

void test("native development refuses invalid ports before starting a compiler or listener", async () => {
  for (const port of [-1, 65536, NaN, Infinity, 1.5]) {
    await assert.rejects(startNativeDevelopment({ port }), /port must be an integer/);
  }
});

void test("native development refuses an inherited production mode before compiling or listening", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(
      startNativeDevelopment({ compilerPath: "/unavailable-native-development-compiler.node" }),
      /requires a development runtime/,
    );
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

void test("failed progress setup closes the real owned server and preserves its filesystem error", () => {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./fixture-setup-failure.ts", import.meta.url))],
    {
      encoding: "utf8",
      env: process.env,
      timeout: 30_000,
      maxBuffer: 1024 * 1024,
    },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const packet = JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "null") as {
    readonly code: string;
    readonly before: number;
    readonly after: number;
  };
  assert.equal(packet.code, "EISDIR");
  assert.equal(packet.before, packet.after);
});

void test("two default native development servers own separate available loopback ports", async () => {
  const output = mkdtempSync(path.join(os.tmpdir(), "vize-native-independent-ports-"));
  let first: NativeRefreshFixture | undefined;
  let second: NativeRefreshFixture | undefined;
  const cleanupErrors: unknown[] = [];
  try {
    first = await createNativeRefreshFixture(
      path.join(output, "first"),
      process.env.VIZE_NATIVE_HOST_COMPILER_PATH,
    );
    second = await createNativeRefreshFixture(
      path.join(output, "second"),
      process.env.VIZE_NATIVE_HOST_COMPILER_PATH,
    );
    assert.notEqual(first.origin, second.origin);
    for (const fixture of [first, second]) {
      const origin = new URL(fixture.origin);
      assert.equal(origin.hostname, "127.0.0.1");
      assert.ok(Number(origin.port) > 0);
      assert.equal((await fetch(fixture.origin)).status, 200);
    }
  } finally {
    const closed = await Promise.allSettled([first?.close(), second?.close()]);
    rmSync(output, { recursive: true, force: true });
    for (const result of closed)
      if (result.status === "rejected") cleanupErrors.push(result.reason);
  }
  assert.deepEqual(cleanupErrors, []);
});

void test("a loopback native development server emits real SFC HMR and refuses non-native styles", async () => {
  const output = mkdtempSync(path.join(os.tmpdir(), "vize-native-development-test-"));
  const fixture = await createNativeRefreshFixture(
    output,
    process.env.VIZE_NATIVE_HOST_COMPILER_PATH,
  );
  try {
    const progress = () =>
      JSON.parse(readFileSync(path.join(output, "refresh-source.json"), "utf8")) as {
        readonly mode: string;
        readonly productionRuntime: boolean;
        readonly fixtureComplete: boolean;
        readonly markerObservedAt: number | null;
        readonly templateWrittenAt: number | null;
        readonly rerenderEmittedAt: number | null;
        readonly after: string | null;
        readonly expectedAfter: string;
      };
    assert.equal(progress().mode, "development");
    assert.equal(progress().productionRuntime, false);
    assert.equal(progress().markerObservedAt, null);
    assert.equal(progress().after, null);
    assert.throws(() => fixture.finish(), /did not exercise/);
    assert.equal(progress().fixtureComplete, false);
    const page = await fetch(fixture.origin);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /src="\/@vite\/client"/);
    assert.equal(page.headers.get("access-control-allow-origin"), null);
    assert.ok(
      page.headers
        .get("content-security-policy")
        ?.includes(`connect-src 'self' ${fixture.origin.replace("http:", "ws:").slice(0, -1)}`),
    );
    const entryResponse = await fetch(new URL("src/entry.ts", fixture.origin));
    assert.equal(entryResponse.status, 200);
    const entry = await entryResponse.text();
    const application = /import\s+App\s+from\s+["']([^"']+)["']/.exec(entry)?.[1];
    assert.ok(application);
    const readApplication = async (status = 200) => {
      const response = await fetch(new URL(application, fixture.origin));
      assert.equal(response.status, status);
      return response.text();
    };
    const initial = await readApplication();
    assert.match(initial, /__VUE_HMR_RUNTIME__/);
    assert.match(initial, /Count:/);
    assert.doesNotMatch(initial, /Refreshed count:/);
    fixture.observe("VIZE_NATIVE_TEMPLATE_");
    assert.equal(progress().markerObservedAt, null);
    fixture.observe("REFRESH_READY\n");
    assert.equal(typeof progress().markerObservedAt, "number");
    assert.equal(typeof progress().templateWrittenAt, "number");
    await fixture.waitForTemplateUpdate();
    assert.equal(typeof progress().rerenderEmittedAt, "number");
    const updated = await readApplication();
    assert.match(updated, /Refreshed count:/);
    assert.match(updated, /__hmrUpdateType\s*=\s*"template-only"/);
    fixture.finish();
    assert.equal(progress().fixtureComplete, true);
    assert.equal(progress().after, progress().expectedAfter);
    const style = /import\s+["']([^"']+\.__vize_style_[^"']+)["']/.exec(updated)?.[1];
    assert.ok(style);
    assert.equal((await fetch(new URL(style, fixture.origin))).status, 200);
    const source = path.join(output, "development-source/src/App.vue");
    writeFileSync(
      source,
      readFileSync(source, "utf8").replace(
        /<style[^>]*>[\s\S]*?<\/style>/,
        "<style>native-text { color: red }</style>",
      ),
    );
    await fixture.waitForSourceRefusal();
    const cached = await fetch(new URL(style, fixture.origin));
    assert.equal(cached.status, 200);
    assert.doesNotMatch(await cached.text(), /color:\s*red/);
    const uncachedStyle = new URL(style, fixture.origin);
    uncachedStyle.searchParams.set("native-admission-probe", "fresh");
    const response = await fetch(uncachedStyle);
    assert.equal(response.status, 500);
    const invalid = await response.text();
    assert.match(invalid, /canonical SFC sections and empty native styles/);
  } finally {
    await fixture.close();
  }
});
