import assert from "node:assert/strict";
import { test } from "node:test";
import { vize as vitePlusPlugin, vitePlusConfig } from "../vite-plus.ts";
import { resolveConfigExport } from "../config.ts";
import { taskMetadata } from "./runner.ts";
import type { VitePlusPluginOptions } from "./plugin.ts";

type HookPlugin = { name: string; config(config: Record<string, unknown>): Promise<void> };

async function resolvingMetadata<T>(run: () => Promise<T> | T): Promise<T> {
  const previous = process.env["VP_RESOLVING_CONFIG_METADATA"];
  process.env["VP_RESOLVING_CONFIG_METADATA"] = "1";
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env["VP_RESOLVING_CONFIG_METADATA"];
    else process.env["VP_RESOLVING_CONFIG_METADATA"] = previous;
  }
}

async function plugins(options: VitePlusPluginOptions) {
  return (
    (await Promise.all(vitePlusPlugin(options).map(async (plugin) => plugin))) as unknown[]
  ).flat(Infinity) as HookPlugin[];
}

void test("the vize() plugin composes root lint and fmt while Vite+ resolves the config", async () => {
  const root: Record<string, unknown> = {
    lint: { rules: { "no-debugger": "error" }, ignorePatterns: ["dist/**"] },
    fmt: { ignorePatterns: ["generated/**"] },
  };
  await resolvingMetadata(async () => {
    const [plugin, ...rest] = await plugins({ vue: { compiler: { sourceMap: true } } });
    assert.equal(plugin?.name, "vite-plugin-vize:vite-plus");
    assert.deepEqual(rest, [], "config resolution never loads the compiler");
    await plugin!.config(root);
  });
  const lint = root["lint"] as { rules: object; ignorePatterns: string[]; plugins: string[] };
  assert.deepEqual(lint.rules, { "no-debugger": "error" });
  assert.deepEqual(lint.ignorePatterns, ["dist/**", "**/node_modules/**", "**/.vize/**"]);
  assert.ok(lint.plugins.includes("vue"));
  assert.deepEqual((root["fmt"] as { ignorePatterns: string[] }).ignorePatterns, [
    "generated/**",
    "**/node_modules/**",
    "**/.vize/**",
    "**/*.vue",
  ]);
});

void test("vize-vp-task reads the plugin's options with the root ignore patterns", async () => {
  const config = await resolvingMetadata(() => ({
    lint: { ignorePatterns: ["dist/**"] },
    fmt: { ignorePatterns: ["generated/**"] },
    plugins: [
      { name: "consumer" },
      Promise.resolve([
        vitePlusPlugin({
          vue: { linter: { preset: "essential" }, ignores: ["legacy/**"] },
          lint: { typecheck: true, locale: "ja" },
          typecheck: false,
        }),
      ]),
    ],
  }));
  const metadata = await taskMetadata(config as never);
  assert.equal(metadata.options.check, false);
  assert.equal(metadata.lintTypecheck, true);
  assert.equal(metadata.lintLocale, "ja");
  assert.deepEqual(metadata.lintIgnorePatterns, ["dist/**"]);
  assert.deepEqual(metadata.fmtIgnorePatterns, ["generated/**"]);
  assert.deepEqual(metadata.vueFmtIgnorePatterns, ["legacy/**"]);
  assert.equal((await resolveConfigExport(metadata.config!)).linter?.preset, "essential");
});

void test("the plugin path rejects a second integration and root vue settings", async () => {
  const wrapped = await resolvingMetadata(() => vitePlusConfig({}));
  const [plugin] = await resolvingMetadata(() => plugins({}));
  await assert.rejects(plugin!.config({ ...wrapped }), /Configure Vize once/);
  await assert.rejects(plugin!.config({ vue: {} }), /vize\(\{ vue/);
  await assert.rejects(
    taskMetadata({ ...wrapped, plugins: [plugin] } as never),
    /Configure Vize once/,
  );
  await assert.rejects(taskMetadata({ plugins: [plugin, plugin] } as never), /only once/);
  await assert.rejects(taskMetadata({ plugins: [] } as never), /add vize\(\)/);
});

void test("outside config resolution the plugin installs the compiler once", async () => {
  const resolved = await plugins({ conflicts: false });
  const names = resolved.map((plugin) => plugin.name);
  assert.equal(names[0], "vite-plugin-vize:vite-plus");
  assert.equal(names.filter((name) => name === "vite-plugin-vize").length, 1);
  assert.deepEqual(
    (await plugins({ compiler: false })).map((plugin) => plugin.name),
    ["vite-plugin-vize:vite-plus"],
  );
});

void test("native lint, fmt and conflict opt-outs keep the root blocks unchanged", async () => {
  const root: Record<string, unknown> = {
    lint: { plugins: ["eslint"] },
    fmt: { printWidth: 90 },
  };
  const [plugin] = await resolvingMetadata(() => plugins({ conflicts: false }));
  await plugin!.config(root);
  assert.deepEqual(root, { lint: { plugins: ["eslint"] }, fmt: { printWidth: 90 } });
});

void test("pack.vue options reach every root pack entry", async () => {
  const root: Record<string, unknown> = { pack: [{ entry: "a.ts" }, { entry: "b.ts" }] };
  const [plugin] = await resolvingMetadata(() =>
    plugins({ compiler: false, pack: { dts: false }, conflicts: false }),
  );
  await plugin!.config(root);
  const pack = root["pack"] as { entry: string; plugins: unknown[] }[];
  assert.deepEqual(
    pack.map((entry) => entry.entry),
    ["a.ts", "b.ts"],
  );
  assert.ok(pack.every((entry) => Array.isArray(entry.plugins) && !("vue" in entry)));
});
