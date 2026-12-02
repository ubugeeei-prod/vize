/**
 * A path's identities are derived from `realpath` answers alone, so an epoch
 * keeps them exactly as long as the answers they came from: an edit of one
 * component derives its own file's identities again, and no dependency's.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";

import type { CompiledModule } from "../types.ts";
import { CompiledModuleCache } from "./compiled-module-cache.ts";
import { FilesystemEpoch } from "./filesystem-epoch.ts";
import { filesystemPathIdentities } from "./path-identity.ts";

function temporaryRoot(t: TestContext, name: string): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `vize-identities-${name}-`)));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function write(root: string, file: string, source = ""): string {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, source);
  return target;
}

function compiled(dependencies: string[]): CompiledModule {
  return { code: "export default {}", scopeId: "epoch", hasScoped: false, dependencies };
}

/** Identities `run` derived in `epoch`. */
function derived(epoch: FilesystemEpoch, run: () => unknown): number {
  const before = epoch.identitiesComputed;
  run();
  return epoch.identitiesComputed - before;
}

void test("an edit derives its own file's identities, whatever the barrel behind it", (t) => {
  for (const modules of [12, 120, 600]) {
    const root = temporaryRoot(t, `barrel-${modules}`);
    const models = Array.from({ length: modules }, (_, i) => write(root, `src/models/M${i}.ts`));
    const dependencies = [
      ...models,
      write(root, "src/models/index.ts"),
      write(root, "src/types.ts"),
    ];
    const components = Array.from({ length: 4 }, (_, i) => write(root, `src/Item${i}.vue`));
    const epoch = new FilesystemEpoch();
    const cache = new CompiledModuleCache(epoch);
    for (const component of components) cache.set(component, compiled(dependencies));

    const [edited] = components;
    for (let edit = 0; edit < 3; edit++) {
      epoch.advanceForFile(edited, "change");
      assert.equal(
        derived(epoch, () => cache.set(edited, compiled(dependencies))),
        1,
        `${modules} modules, edit ${edit}`,
      );
    }
    // Another component's owners are still found through the kept identities.
    assert.deepEqual(cache.ownersOf(models[0]), [...components.slice(1), edited]);
  }
});

void test("a content event drops the identities of every path it passes through or leads to", (t) => {
  const root = temporaryRoot(t, "link");
  const versions = ["v1", "v2"].map((version) => path.join(root, "store", version));
  for (const version of versions) write(version, "types.ts");
  const link = path.join(root, "node_modules", "shared");
  fs.mkdirSync(path.dirname(link), { recursive: true });
  try {
    fs.symlinkSync(versions[0], link, process.platform === "win32" ? "junction" : "dir");
  } catch {
    t.skip("directory symlinks are unavailable");
    return;
  }
  const dependency = path.join(link, "types.ts");
  const absent = path.join(link, "missing", "types.ts");
  const unrelated = write(root, "src/App.vue");
  const epoch = new FilesystemEpoch();
  const identities = () => [dependency, absent].map((file) => epoch.pathIdentities(file));
  const now = () => [dependency, absent].map((file) => filesystemPathIdentities(file));
  assert.deepEqual(identities(), now());

  // An edit elsewhere keeps both.
  epoch.advanceForFile(unrelated, "change");
  assert.equal(
    derived(epoch, () => identities()),
    0,
  );

  // The link is retargeted and reported as changed: both paths pass through it.
  fs.unlinkSync(link);
  fs.symlinkSync(versions[1], link, process.platform === "win32" ? "junction" : "dir");
  epoch.advanceForFile(link, "change");
  assert.equal(
    derived(epoch, () => assert.deepEqual(identities(), now())),
    2,
  );
  assert.ok(epoch.pathIdentities(dependency).includes(path.join(versions[1], "types.ts")));

  // An event reported from the target's side drops what led there.
  epoch.advanceForFile(versions[1], "change");
  assert.equal(
    derived(epoch, () => identities()),
    2,
  );

  // An entry added or removed anywhere drops every identity.
  epoch.advanceForFile(path.join(root, "src", "New.vue"), "structure");
  assert.equal(
    derived(epoch, () => identities()),
    2,
  );
  epoch.advance();
  assert.equal(
    derived(epoch, () => identities()),
    2,
  );
});

void test("an identity derived from an unanswerable path is derived again after any event", (t) => {
  const root = temporaryRoot(t, "loop");
  const loop = path.join(root, "loop");
  try {
    fs.symlinkSync(loop, loop);
  } catch {
    t.skip("symlinks are unavailable");
    return;
  }
  const file = path.join(loop, "types.ts");
  const kept = write(root, "kept.ts");
  const epoch = new FilesystemEpoch();
  assert.deepEqual(epoch.pathIdentities(file), filesystemPathIdentities(file));
  epoch.pathIdentities(kept);
  epoch.advanceForFile(write(root, "elsewhere.ts"), "change");
  assert.equal(
    derived(epoch, () => epoch.pathIdentities(file)),
    1,
  );
  assert.equal(
    derived(epoch, () => epoch.pathIdentities(kept)),
    0,
  );
});
