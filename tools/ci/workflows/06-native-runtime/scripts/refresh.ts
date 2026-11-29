import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import type { startNativeDevelopment } from "../../../../../npm/native-runtime/src/development.ts";
import {
  runNativeRefreshInteractions,
  type NativeRefreshFixture,
} from "../../../../../npm/native-host-fixture/scripts/refresh-fixture.ts";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import { consumer, json, output, save, type Products } from "./common.ts";
import { observeDevelopmentNotifications } from "./development-observer.ts";

export { runNativeRefreshInteractions, type NativeRefreshFixture };

/** Uses the installed project's public development entry and changes only its owned source. */
export async function createNativeRefreshFixture(): Promise<NativeRefreshFixture> {
  const installed = (await import(pathToFileURL(path.join(consumer, "development.ts")).href)) as {
    startNativeDevelopment: typeof startNativeDevelopment;
  };
  const file = path.join(consumer, "src/App.vue");
  const original = readFileSync(file, "utf8");
  const replacement = original.replace("`Count: ${count}`", "`Refreshed count: ${count}`");
  assert.notEqual(original, replacement);
  const products = json<Products>(path.join(output, "products.json"));
  const development = await installed.startNativeDevelopment({ root: consumer });
  let observer: Awaited<ReturnType<typeof observeDevelopmentNotifications>> | undefined;
  try {
    assert.equal(development.application.compilerBuildToken, products.native.nativeBuildToken);
    assert.equal(development.productionRuntime, false);
    assert.equal(development.mode, "development");
    const before = fileImage(file).sha256;
    let changed = false;
    let rerender = false;
    let refused = false;
    let complete = false;
    const progress = () =>
      save(path.join(output, "refresh-source.json"), {
        format: "vize.native-runtime.installed-template-refresh",
        formatVersion: 1,
        source: products.source,
        compilerSha256: products.native.sha256,
        compilerBuildToken: development.application.compilerBuildToken,
        applicationSha256: development.application.sha256,
        origin: development.origin,
        mode: development.mode,
        productionRuntime: development.productionRuntime,
        nodeEnvironment: process.env.NODE_ENV ?? null,
        before,
        after: fileImage(file).sha256,
        templateWritten: changed,
        templateRerenderObserved: rerender,
        fixtureComplete: complete,
      });
    progress();
    observer = await observeDevelopmentNotifications(development.origin, (packet) => {
      assert(packet && typeof packet === "object");
      const payload = packet as { type?: unknown; event?: unknown; err?: { message?: unknown } };
      if (changed && payload.type === "custom" && payload.event === "vize:rerender") {
        rerender = true;
        progress();
      }
      if (
        payload.type === "error" &&
        typeof payload.err?.message === "string" &&
        payload.err.message.includes("canonical SFC sections and empty native styles")
      )
        refused = true;
    });
    const wait = async (observed: () => boolean) => {
      const deadline = Date.now() + 10_000;
      while (!observed()) {
        observer!.check();
        assert(Date.now() < deadline, "Installed development notification did not arrive.");
        await pause(20);
      }
      observer!.check();
    };
    let pending = "";
    return {
      origin: development.origin,
      async close() {
        observer?.close();
        await development.close();
      },
      observe(chunk) {
        pending = `${pending}${chunk}`.slice(-4096);
        if (!changed && pending.includes("VIZE_NATIVE_TEMPLATE_REFRESH_READY")) {
          writeFileSync(file, replacement);
          changed = true;
          progress();
        }
      },
      waitForTemplateUpdate: () => wait(() => rerender),
      waitForSourceRefusal: () => wait(() => refused),
      finish() {
        observer!.check();
        assert(changed && rerender);
        assert.equal(readFileSync(file, "utf8"), replacement);
        complete = true;
        progress();
      },
    };
  } catch (cause) {
    observer?.close();
    try {
      await development.close();
    } catch (cleanup) {
      throw new AggregateError([cause, cleanup], "Installed refresh setup and cleanup failed.", {
        cause,
      });
    }
    throw cause;
  }
}
