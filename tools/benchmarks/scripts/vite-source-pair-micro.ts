import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  callable,
  native as checkedNative,
  object,
  prepared as checkedPrepared,
  read,
} from "./vite-source-pair-data.ts";

const [preparedPath, label] = process.argv.slice(2);
assert.ok(["base", "base-control", "head", "head-control"].includes(label));
const prepared = checkedPrepared(read(preparedPath));
const role = label.split("-")[0],
  repo = prepared.source.head.root,
  ref = prepared.source[role].ref;
const nativeEntry = createRequire(path.join(prepared.consumer, "package.json")).resolve(
  "@vizejs/native",
);
const consumerRequire = createRequire(path.join(prepared.consumer, "package.json"));
const nativeValue: unknown = consumerRequire("@vizejs/native");
const native = checkedNative(nativeValue);
assert.equal(native.getNativeBuildToken(), prepared.native.token);
const files = [
  "plugin/resolve.ts",
  "plugin/importer.ts",
  "plugin/importer-request.ts",
  "virtual.ts",
];
const sources = new Map<string, string>();
for (const file of files) {
  const sourcePath = "npm/builder/vite/src/" + file;
  const exists = spawnSync("git", ["cat-file", "-e", `${ref}:${sourcePath}`], { cwd: repo });
  if (exists.status === 0)
    sources.set(
      sourcePath,
      execFileSync("git", ["show", `${ref}:${sourcePath}`], { cwd: repo, encoding: "utf8" }),
    );
}
for (const file of ["plugin/resolve.ts", "plugin/importer.ts", "virtual.ts"])
  assert.ok(sources.has("npm/builder/vite/src/" + file), "required source override: " + file);
assert.equal(sources.has("npm/builder/vite/src/plugin/importer-request.ts"), role === "head");
registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier === "@vizejs/native"
        ? pathToFileURL(nativeEntry).href
        : specifier.startsWith("vize/") &&
            !context.parentURL?.startsWith(pathToFileURL(prepared.consumer + path.sep).href)
          ? pathToFileURL(consumerRequire.resolve(specifier)).href
          : specifier,
      context,
    );
  },
  load(url, context, next) {
    const loaded = next(url, context);
    for (const [file, source] of sources)
      if (url.endsWith("/" + file)) return { ...loaded, source };
    return loaded;
  },
});
const resolveModule: unknown = await import(
  pathToFileURL(path.join(repo, "npm/builder/vite/src/plugin/resolve.ts")).href
);
const stateModule: unknown = await import(
  pathToFileURL(path.join(repo, "npm/builder/vite/src/test/precompile-cache-project.ts")).href
);
const virtualModule: unknown = await import(
  pathToFileURL(path.join(repo, "npm/builder/vite/src/virtual.ts")).href
);
const resolveIdHook = callable(object(resolveModule).resolveIdHook);
const makeState = callable(object(stateModule).makeState);
const toVirtualId = callable(object(virtualModule).toVirtualId);
const toPluginVisibleVirtualId = callable(object(virtualModule).toPluginVisibleVirtualId);
const root = path.join(path.dirname(preparedPath), "micro-files");
fs.mkdirSync(path.join(root, "src/components"), { recursive: true });
const paths = Array.from({ length: 1000 }, (_, i) =>
  path.join(root, `src/components/Item${i}.vue`),
);
for (const file of paths) if (!fs.existsSync(file)) fs.writeFileSync(file, "<template />");
const results = [];
for (const kind of ["direct", "absolute", "alias", "package"])
  for (const ssr of [false, true]) {
    const state = object(makeState(root));
    state.server = {};
    const cache = state.cache;
    assert.ok(cache instanceof Map);
    for (const file of paths)
      cache.set(file, { code: "export default {}", scopeId: "existing", hasScoped: false });
    const importer =
      kind === "package"
        ? toVirtualId(path.join(root, "src/Parent.vue"))
        : path.join(root, "src/main.ts");
    const ids = paths.map((file, i) =>
      kind === "direct"
        ? `./components/Item${i}.vue`
        : kind === "absolute"
          ? file
          : kind === "alias"
            ? `@components/Item${i}.vue`
            : `#components/Item${i}.vue`,
    );
    const context = {
      resolve: async (id: string) => ({
        id: paths[Number(/Item(\d+)\.vue/.exec(id)![1])],
        external: false,
        meta: { existing: true },
      }),
    };
    const waves = [];
    for (let wave = 0; wave < 6; wave++) {
      const start = performance.now();
      const answers = await Promise.all(
        ids.map((id) => resolveIdHook(context, state, id, importer, { ssr })),
      );
      const ms = performance.now() - start;
      for (let i = 0; i < answers.length; i++)
        assert.equal(answers[i], toPluginVisibleVirtualId(paths[i], ssr));
      waves.push({ wave, warmup: wave < 2, ms, answers: answers.length });
    }
    results.push({ kind, ssr, waves });
  }
console.log(
  JSON.stringify({
    label,
    source: ref,
    nativeToken: native.getNativeBuildToken(),
    sources: Object.fromEntries(
      [...sources].map(([file, body]) => [file, createHash("sha256").update(body).digest("hex")]),
    ),
    results,
  }),
);
