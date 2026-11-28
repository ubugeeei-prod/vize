import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { CompiledModule } from "../types.ts";
import { makeState } from "../test/precompile-cache-project.ts";
import { toPluginVisibleVirtualId, toVirtualId } from "../virtual.ts";
import { FilesystemEpoch } from "./filesystem-epoch.ts";
import { resolveIdHook } from "./resolve.ts";

function project(t: TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-deleted-sfc-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "src/components/Item0.vue");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "<template />");
  return { root, components: [file] };
}

async function vueFileCalls(run: () => unknown) {
  const exists = new Map<string, number>();
  const original = fs.existsSync;
  fs.existsSync = (file) => {
    if (typeof file === "string" && file.endsWith(".vue"))
      exists.set(file, (exists.get(file) ?? 0) + 1);
    return original(file);
  };
  try {
    await run();
    return { exists };
  } finally {
    fs.existsSync = original;
  }
}

void test("a deleted cached SFC returns to the dev resolver before its watcher reports the deletion", async (t) => {
  const {
    root,
    components: [file],
  } = project(t);
  const compiled: CompiledModule = {
    code: "export default {}",
    scopeId: "deleted",
    hasScoped: false,
  };
  fs.unlinkSync(file);
  const upstream = Object.freeze({
    id: file,
    external: false,
    meta: { deletionProbe: true },
  });

  for (const kind of ["direct", "alias", "package"] as const) {
    const id =
      kind === "direct"
        ? "./components/Item0.vue"
        : kind === "alias"
          ? "@components/Item0.vue"
          : "#components/Item0.vue";
    const importer =
      kind === "package"
        ? toVirtualId(path.join(root, "src/Parent.vue"))
        : path.join(root, "src/main.ts");
    const context = { resolve: async () => (kind === "direct" ? null : upstream) };

    for (const cache of ["cache", "ssrCache"] as const) {
      for (const ssr of [false, true]) {
        for (const dev of [false, true]) {
          const state = makeState(root);
          state[cache].set(file, compiled);
          if (dev) state.server = {} as never;
          let resolved: unknown;
          const calls = await vueFileCalls(async () => {
            resolved = await resolveIdHook(context, state, id, importer, { ssr });
          });
          const label = `${kind}, ${cache}, ssr=${ssr}, dev=${dev}`;

          if (dev) {
            assert.equal(calls.exists.get(file), 1, label);
            // A package resolver's answer still belongs to the host, including
            // metadata the host needs; Vize must not replace it with an SFC id.
            assert.equal(resolved, kind === "package" ? upstream : null, label);
          } else if (kind === "direct" || cache === "cache") {
            // Direct paths accept either compiled environment. Host-resolved
            // paths keep the original client-cache check during a build.
            assert.equal(calls.exists.get(file) ?? 0, 0, label);
            assert.equal(resolved, toPluginVisibleVirtualId(file, ssr), label);
          } else {
            assert.equal(calls.exists.get(file), 1, label);
            assert.equal(resolved, kind === "package" ? upstream : null, label);
          }
        }
      }
    }
  }
});

void test("host-resolved SFCs require their own path when only a source snapshot is held", async (t) => {
  const {
    root,
    components: [file],
  } = project(t);
  const upstream = Object.freeze({ id: file, external: false, meta: { snapshotProbe: true } });

  for (const exists of [true, false]) {
    if (!exists) fs.unlinkSync(file);
    for (const kind of ["alias", "package"] as const) {
      const id = kind === "alias" ? "@components/Item0.vue" : "#components/Item0.vue";
      const importer =
        kind === "package"
          ? toVirtualId(path.join(root, "src/Parent.vue"))
          : path.join(root, "src/main.ts");
      for (const dev of [false, true]) {
        for (const ssr of [false, true]) {
          const state = makeState(root);
          state.filesystemEpoch = new FilesystemEpoch();
          fs.writeFileSync(file, "<template />");
          state.filesystemEpoch.readSource(file);
          if (!exists) fs.unlinkSync(file);
          if (dev) state.server = {} as never;
          assert.equal(state.cache.size, 0);
          assert.equal(state.ssrCache.size, 0);
          let resolved: unknown;
          const calls = await vueFileCalls(async () => {
            resolved = await resolveIdHook({ resolve: async () => upstream }, state, id, importer, {
              ssr,
            });
          });
          const label = `${kind}, exists=${exists}, dev=${dev}, ssr=${ssr}`;
          assert.equal(calls.exists.get(file), 1, label);
          assert.equal(
            resolved,
            exists ? toPluginVisibleVirtualId(file, ssr) : kind === "package" ? upstream : null,
            label,
          );
        }
      }
    }
  }
});

void test(
  "a POSIX source snapshot cannot validate a host answer with folded backslashes",
  { skip: process.platform === "win32" },
  async (t) => {
    const { root } = project(t);
    const literal = path.join(root, "src\\Item.vue");
    const missing = path.join(root, "src/Item.vue");
    fs.writeFileSync(literal, "<template />");
    assert.equal(fs.existsSync(missing), false);
    const upstream = Object.freeze({
      id: missing,
      external: false,
      meta: { reverseSpellingProbe: true },
    });
    for (const kind of ["alias", "package"] as const) {
      const id = kind === "alias" ? "@components/Item.vue" : "#components/Item.vue";
      const importer =
        kind === "package"
          ? toVirtualId(path.join(root, "src/Parent.vue"))
          : path.join(root, "src/main.ts");
      for (const dev of [false, true]) {
        for (const ssr of [false, true]) {
          const state = makeState(root);
          state.filesystemEpoch = new FilesystemEpoch();
          state.filesystemEpoch.readSource(literal);
          if (dev) state.server = {} as never;
          assert.equal(state.cache.size, 0);
          assert.equal(state.ssrCache.size, 0);
          // The epoch folds separators for its cache key; that does not prove
          // that the host's distinct POSIX filename exists.
          assert.equal(state.filesystemEpoch.knownSource(missing), "<template />");
          let resolved: unknown;
          const calls = await vueFileCalls(async () => {
            resolved = await resolveIdHook({ resolve: async () => upstream }, state, id, importer, {
              ssr,
            });
          });
          const label = `${kind}, dev=${dev}, ssr=${ssr}`;
          assert.equal(calls.exists.get(missing), 1, label);
          assert.equal(resolved, kind === "package" ? upstream : null, label);
        }
      }
    }
  },
);
