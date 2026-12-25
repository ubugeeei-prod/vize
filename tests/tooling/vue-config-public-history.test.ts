import { beforeRoleNames } from "../../.x/support/role-move-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, root), "utf8");
const hash = (source: string) => createHash("sha256").update(source).digest("hex");
const archive = "tests/_fixtures/differential/config/vue-namespace/source-custody/";

function replaceOnce(source: string, current: string, historical: string): string {
  assert.equal(source.split(current).length, 2);
  return source.replace(current, historical);
}

void test("the original archives remain pinned while active package cases follow the fluent API", () => {
  const config = read(archive + "original-vite-plus-config.test.ts.fixture");
  assert.equal(hash(config), "82570d354aa7cfb9300bca05be49e7bd451694beea019b635cac1ccb7c8056a4");
  const currentConfig = beforeRoleNames(read("builders/vite/src/vite-plus/config.test.ts"));
  for (const title of [
    "defineConfig composes async Vite+ and native config without mutating either input",
    "tool ownership and conflict defaults can be disabled independently",
    "defineConfig installs its compiler and preserves caller plugins",
    "generated tasks preserve existing scripts and tasks, and reject ambiguous renames",
    "config extends reports the drop-in migration instead of composing another config",
    "legacy vize config keys report an explicit Vue migration",
  ])
    assert.ok(currentConfig.includes(`test("${title}"`), title);
  const packed = read(archive + "original-vite-plus-fast-path.test.ts.fixture");
  assert.equal(hash(packed), "2e50572dce23541ce29d219e6a8eefe46c440d80acae92f0ab6c1f0664082b6b");
  const addedImport =
    'import { checkCanonicalVueConsumer } from "./support/vite-vue-packed-consumer.ts";\n';
  const addedCall =
    "    checkCanonicalVueConsumer(\n" +
    "      directory,\n" +
    '      path.join(path.dirname(require.resolve("typescript/package.json")), "bin/tsc"),\n' +
    '      path.dirname(require.resolve("vite/package.json")),\n' +
    "    );\n";
  const current = beforeRoleNames(read("tests/tooling/vite-plus-fast-path.test.ts"));
  const nativeSetup =
    '    fs.mkdirSync(path.join(directory, "node_modules/@typescript"), { recursive: true });\n' +
    "    const nativePackageName = `@typescript/typescript-${process.platform}-${process.arch}`;\n" +
    '    const nativePackage = path.join(root, "node_modules", nativePackageName);\n' +
    "    const nativeManifest = JSON.parse(\n" +
    '      fs.readFileSync(path.join(nativePackage, "package.json"), "utf8"),\n' +
    "    );\n";
  const nativeSymlink = "      [nativePackageName, nativePackage],\n";
  const nativeManifest =
    "    write(\n" +
    '      "package.json",\n' +
    "      JSON.stringify({\n" +
    '        name: "vize-consumer",\n' +
    '        type: "module",\n' +
    "        private: true,\n" +
    "        optionalDependencies: { [nativePackageName]: nativeManifest.version },\n" +
    "      }),\n" +
    "    );\n";
  const historicalManifest =
    '    write("package.json", JSON.stringify({ name: "vize-consumer", type: "module", private: true }));\n';
  const providerRunSignature =
    "function run(cwd: string, args: string[], expected = 0, environment: NodeJS.ProcessEnv = {}) {\n";
  const historicalRunSignature = "function run(cwd: string, args: string[], expected = 0) {\n";
  const providerRunEnvironment =
    '    env: { ...process.env, ...environment, NO_COLOR: "1", FORCE_COLOR: "0" },\n';
  const historicalRunEnvironment =
    '    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },\n';
  const providerSetup =
    "    const corsaPath = path.join(\n" +
    "      directory,\n" +
    '      "node_modules",\n' +
    "      nativePackageName,\n" +
    '      "lib",\n' +
    '      process.platform === "win32" ? "tsc.exe" : "tsc",\n' +
    "    );\n" +
    "    assert.ok(fs.statSync(corsaPath).isFile());\n" +
    "    const providerEnvironment = { CORSA_PATH: corsaPath };\n";
  const providerCheck = '    run(directory, ["run", "check"], 0, providerEnvironment);\n';
  const historicalCheck = '    run(directory, ["run", "check"]);\n';
  const providerPack = '    run(directory, ["run", "pack"], 0, providerEnvironment);\n';
  const historicalPack = '    run(directory, ["run", "pack"]);\n';
  const sharedLintIgnorePatterns =
    '  lint: { ignorePatterns: ["dist/**", "generated/**", "library/**"], vue: { preset: "essential", reportUnusedDisableDirectives: true, rules: { "vue/no-v-html": "error" } }, rules: { "no-debugger": "error" } },\n';
  const historicalLintIgnorePatterns =
    '  lint: { ignorePatterns: ["dist/**", "library/**"], vue: { preset: "essential", rules: { "vue/no-v-html": "error" } }, rules: { "no-debugger": "error" } },\n';
  const ignoredGeneratedFixture =
    '    fs.mkdirSync(path.join(directory, "generated"));\n' +
    '    write("generated/client.ts", "/* eslint-disable */\\nexport const generated=1;\\n");\n';
  const migratedPacked = packed.replaceAll("vize: {", "vue: {");
  const historical = [
    [addedImport, ""],
    [addedCall, ""],
    [nativeSetup, ""],
    [nativeSymlink, ""],
    [nativeManifest, historicalManifest],
    [providerRunSignature, historicalRunSignature],
    [providerRunEnvironment, historicalRunEnvironment],
    [providerSetup, ""],
    [providerCheck, historicalCheck],
    [providerPack, historicalPack],
    [sharedLintIgnorePatterns, historicalLintIgnorePatterns],
    [ignoredGeneratedFixture, ""],
  ].reduce((source, [successor, original]) => replaceOnce(source, successor, original), current);
  assert.equal(historical, migratedPacked);

  const dialect = read(archive + "original-vue-version-index.test.ts.fixture");
  assert.equal(hash(dialect), "6e97eb6a6af314856b7cd16395544c34a839eb7eac9bd651d110fafe5580aeaf");
  const addedDialect =
    "  assert.equal(\n" +
    "    isLegacyVueCompatibilityMode({ vueVersion: 0.1 }),\n" +
    "    true,\n" +
    '    "vueVersion: 0.10 should enable legacy Vue compatibility mode",\n' +
    "  );\n\n";
  // #9730 added the host plugin-vue removal case.
  const addedHostImport = "  removeHostVueSfcCompilers,\n";
  const addedHostCase =
    "{\n" +
    "  // `@void/vue`'s `voidVue()` bundles @vitejs/plugin-vue. Both compiling the\n" +
    "  // same SFC made plugin-vue read Vize's style virtual IDs from disk (ENOENT).\n" +
    '  const hostVue = { name: "vite:vue", transform() {} };\n' +
    '  const vizeShim = { name: "vite:vue" };\n' +
    '  const pages = { name: "void-vue:pages", transform() {} };\n' +
    "  const plugins = [hostVue, vizeShim, pages];\n\n" +
    "  assert.equal(removeHostVueSfcCompilers([...plugins], { exclude: /legacy/ }), 0);\n" +
    "  assert.equal(removeHostVueSfcCompilers(plugins, {}), 1);\n" +
    '  assert.deepEqual(plugins, [vizeShim, pages], "only the compiling plugin-vue is removed");\n' +
    "}\n\n";
  const liveDialect = beforeRoleNames(read("builders/vite/src/plugin/index.test.ts"));
  for (const added of [addedDialect, addedHostImport, addedHostCase])
    assert.equal(liveDialect.split(added).length, 2);
  assert.equal(
    liveDialect.replace(addedDialect, "").replace(addedHostImport, "").replace(addedHostCase, ""),
    dialect,
  );
});

void test("the shared Vue configuration guide documents the canonical entry points", () => {
  for (const source of [
    read("docs/content/guide/vue-configuration.md"),
    read("docs/content/ja/guide/vue-configuration.md"),
  ]) {
    assert.match(source, /`basePath`.*`files`.*`ignores`.*`linter`/s);
    assert.match(source, /export default defineConfig\([\s\S]*?\)\.withVue\(\{/);
    assert.doesNotMatch(source, /\b(?:const|let|var)\s+\w+\s*=\s*defineConfig\(/);
  }
});
