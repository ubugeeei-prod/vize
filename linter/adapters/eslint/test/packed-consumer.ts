import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import plugin from "eslint-plugin-vize";
import bridge from "oxlint-plugin-vize/eslint";
import type { Linter } from "eslint";
import { qualifyRealProjects } from "./real-projects.ts";

const require = createRequire(import.meta.url);
const pluginEntry = import.meta.resolve("eslint-plugin-vize");
const pluginRequire = createRequire(fileURLToPath(pluginEntry));
const parserEntry = pluginRequire.resolve("@typescript-eslint/parser");
const parserRequire = createRequire(parserEntry);
const typescriptEntry = parserRequire.resolve("typescript");
const typescript = parserRequire("typescript");
assert.equal(typescriptEntry, require.resolve("typescript"));
assert.equal(typescript, require("typescript"));
if (process.env.VIZE_ESLINT_EXPECTED_NODE) {
  assert.equal(process.versions.node, process.env.VIZE_ESLINT_EXPECTED_NODE);
}
if (process.env.VIZE_ESLINT_EXPECTED_TYPESCRIPT) {
  assert.equal(typescript.version, process.env.VIZE_ESLINT_EXPECTED_TYPESCRIPT);
}

function bridgeProvider(url: string) {
  const entry = fs.realpathSync(fileURLToPath(url));
  let directory = path.dirname(entry);
  while (true) {
    const packagePath = path.join(directory, "package.json");
    if (fs.existsSync(packagePath)) {
      const packageBytes = fs.readFileSync(packagePath, "utf8");
      const metadata = JSON.parse(packageBytes) as { name: string; version: string };
      if (metadata.name === "oxlint-plugin-vize") {
        const entryBytes = fs.readFileSync(entry);
        return {
          entry,
          entryBytes: entryBytes.toString("utf8"),
          entrySha256: createHash("sha256").update(entryBytes).digest("hex"),
          packagePath,
          packageBytes,
          packageSha256: createHash("sha256").update(packageBytes).digest("hex"),
          version: metadata.version,
        };
      }
    }
    const parent = path.dirname(directory);
    assert.notEqual(parent, directory, "the resolved bridge must have its actual manifest");
    directory = parent;
  }
}

const resolverSource = "linter/adapters/eslint/test/resolve-bridge-provider.ts";
const resolverProgram = fileURLToPath(new URL("./resolve-bridge-provider.ts", import.meta.url));
const authority = {
  resolver: {
    anchor: pluginEntry,
    node: process.versions.node,
    program: {
      path: resolverProgram,
      source: resolverSource,
      sha256: null as string | null,
      expectedSha256: null as string | null,
      bytes: null as number | null,
      sourceBase64: null as string | null,
    },
    status: null as number | null,
    stdout: null as string | null,
    stderr: null as string | null,
    error: undefined as string | undefined,
  },
  adapter: null as ReturnType<typeof bridgeProvider> | null,
  direct: null as ReturnType<typeof bridgeProvider> | null,
  expectedSourceEntrySha256: null as string | null,
  error: null as unknown,
};
const authorityEvidence = process.env.VIZE_ESLINT_PROVIDER_EVIDENCE;
assert.ok(authorityEvidence, "the actual installed provider graph must be retained");
try {
  const sourceAuthority = process.env.VIZE_ESLINT_SOURCE_AUTHORITY;
  assert.ok(sourceAuthority, "the built source bridge must own its installed entry");
  const source = JSON.parse(fs.readFileSync(sourceAuthority, "utf8"));
  assert.equal(source.sha, process.env.SOURCE_SHA);
  const programBytes = fs.readFileSync(resolverProgram);
  authority.resolver.program.sha256 = createHash("sha256").update(programBytes).digest("hex");
  authority.resolver.program.expectedSha256 = source.inputs[resolverSource].sha256;
  authority.resolver.program.bytes = programBytes.length;
  authority.resolver.program.sourceBase64 = programBytes.toString("base64");
  assert.equal(
    authority.resolver.program.sha256,
    authority.resolver.program.expectedSha256,
    "the resolver program must match the captured source",
  );
  assert.equal(programBytes.length, source.inputs[resolverSource].bytes);
  // Node's explicit parent URL retains the installed adapter's actual ESM
  // resolver, including pnpm's physical graph, without loading an addon.
  const lookup = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--experimental-import-meta-resolve",
      resolverProgram,
      pluginEntry,
    ],
    { cwd: path.dirname(fileURLToPath(pluginEntry)), encoding: "utf8", timeout: 20_000 },
  );
  Object.assign(authority.resolver, {
    status: lookup.status,
    stdout: lookup.stdout,
    stderr: lookup.stderr,
    error: lookup.error?.message,
  });
  assert.ifError(lookup.error);
  assert.equal(lookup.status, 0, lookup.stderr);
  authority.adapter = bridgeProvider(lookup.stdout.trim());
  authority.direct = bridgeProvider(import.meta.resolve("oxlint-plugin-vize/eslint"));
  const expected: string = source.inputs["linter/adapters/oxlint/dist/eslint.mjs"].sha256;
  authority.expectedSourceEntrySha256 = expected;
  assert.equal(
    authority.adapter.entry,
    authority.direct.entry,
    "one actual shared bridge provider",
  );
  assert.equal(authority.adapter.entrySha256, expected, "adapter uses the built source bridge");
  assert.equal(authority.direct.entrySha256, expected, "reference uses the built source bridge");
  assert.equal(authority.adapter.packageBytes, authority.direct.packageBytes);
} catch (error) {
  authority.error = { name: (error as Error).name, message: (error as Error).message };
  throw error;
} finally {
  fs.writeFileSync(authorityEvidence, JSON.stringify(authority, null, 2) + "\n");
}
const native = require("@vizejs/native");
const nativeImages = Object.values(require.cache)
  .filter((entry): entry is NodeJS.Module =>
    Boolean(entry?.filename.endsWith(".node") && entry.exports === native),
  )
  .map((entry) => ({
    path: fs.realpathSync(entry.filename),
    sha256: createHash("sha256").update(fs.readFileSync(entry.filename)).digest("hex"),
  }));
assert.equal(nativeImages.length, 1);
assert.ok(plugin.meta);
assert.equal(plugin.meta.name, "eslint-plugin-vize");
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    {
      ...plugin.configs.recommended,
      settings: { vize: { helpLevel: "none", locale: "en", preset: "incremental" } },
      rules: { "vize/a11y/alt-text": "error", "vize/vue/no-multi-spaces": "error" },
    },
  ],
  fix: true,
});
const scripts = {
  scriptless: "",
  javascript: "<script setup>const n = 1;</script>\r\n",
  typescript: '<script setup lang="ts">const n: number = 1;</script>\r\n',
  tsx: '<script setup lang="tsx">const node = <span />;</script>\r\n',
  mixed:
    '<script>export default {};</script>\r\n<script setup lang="ts">const n: number = 1;</script>\r\n',
};
const packets = [];
function normalized(results: ESLint.LintResult[]): unknown {
  return (JSON.parse(JSON.stringify(results)) as ESLint.LintResult[]).map((result) => ({
    ...result,
    filePath: path.basename(result.filePath),
  }));
}
function expectedResult(filePath: string, messages: Linter.LintMessage[], output?: string) {
  return {
    filePath,
    messages,
    suppressedMessages: [],
    errorCount: messages.length,
    fatalErrorCount: 0,
    warningCount: 0,
    fixableErrorCount: 0,
    fixableWarningCount: 0,
    ...(output === undefined ? {} : { output }),
    usedDeprecatedRules: [],
  };
}
for (const [kind, script] of Object.entries(scripts)) {
  const filePath = `${kind}.vue`;
  const source = `<template>😀<img src="logo"><div  id="x"></div></template>\r\n${script}`;
  const output = source.replace("div  id", "div id");
  const result = await eslint.lintText(source, { filePath });
  assert.deepEqual(normalized(result), [
    expectedResult(
      filePath,
      [
        {
          ruleId: "vize/a11y/alt-text",
          severity: 2,
          message: "<img> elements must have an alt attribute",
          line: 1,
          column: 13,
          endLine: 1,
          endColumn: 29,
        },
      ],
      output,
    ),
  ]);
  const cleanSource = output.replace('<img src="logo">', '<img src="logo" alt="Logo">');
  const clean = await eslint.lintText(cleanSource, { filePath });
  assert.deepEqual(normalized(clean), [expectedResult(filePath, [])]);
  packets.push({ kind, source, result, cleanSource, clean });
}
const providers = Object.fromEntries(
  ["eslint", "vue-eslint-parser", "@typescript-eslint/parser", "typescript"].map((name) => {
    const providerRequire = name === "eslint" || name === "typescript" ? require : pluginRequire;
    const entry = name === "typescript" ? typescriptEntry : providerRequire.resolve(name);
    const packagePath = providerRequire.resolve(`${name}/package.json`);
    return [
      name,
      {
        entry: fs.realpathSync(entry),
        entrySha256: createHash("sha256").update(fs.readFileSync(entry)).digest("hex"),
        packagePath: fs.realpathSync(packagePath),
        packageSha256: createHash("sha256").update(fs.readFileSync(packagePath)).digest("hex"),
        version: providerRequire(`${name}/package.json`).version,
      },
    ];
  }),
);
const projectRoot = process.env.VIZE_ESLINT_PROJECT_ROOT;
assert.ok(projectRoot, "application qualification requires the actual source checkout");
const realProjects = await qualifyRealProjects({ ESLint, plugin, bridge, native, projectRoot });
console.log(
  JSON.stringify({
    plugin: plugin.meta,
    nodeVersion: process.versions.node,
    eslintVersion: ESLint.version,
    typescriptVersion: typescript.version,
    providers,
    nativeBuildToken: native.getNativeBuildToken(),
    nativeImages,
    pluginEntry,
    packets,
    realProjects,
  }),
);
