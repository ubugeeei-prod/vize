/** Compile the exact guide SFC with this checkout's source-built public Vize plugin. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { vize } from "@vizejs/vite-plugin";
import type { InlineConfig } from "vite";

import {
  compilerNativeIdentity,
  compilerSourceIdentity,
  fileIdentity,
  generatedNativeDiff,
  object,
  providerIdentity,
} from "./native-producer.ts";

const root = realpathSync(resolve(import.meta.dirname, "../../.."));
const [consumerArgument, evidenceArgument] = process.argv.slice(2);
assert.ok(consumerArgument && evidenceArgument);
const consumer = realpathSync(consumerArgument);
const evidence = realpathSync(evidenceArgument);
const receipt: Record<string, unknown> = { status: "started" };
try {
  const location = relative(root, consumer);
  assert.ok(isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`));
  const before = await compilerSourceIdentity(root);
  receipt.source = before;
  writeFileSync(join(evidence, "native-generated.patch"), generatedNativeDiff(root));
  const pluginEntry = realpathSync(fileURLToPath(import.meta.resolve("@vizejs/vite-plugin")));
  assert.equal(pluginEntry, join(root, "npm/builder/vite/dist/index.mjs"));
  receipt.plugin = providerIdentity(pluginEntry);
  receipt.native = compilerNativeIdentity(root, pluginEntry, before.source);
  writeFileSync(
    join(evidence, "native-build-token-receipt.json"),
    readFileSync(join(root, "npm/native/.artifacts/native/build-token-receipt.json")),
  );
  for (const filename of ["index.js", "index.d.ts"])
    writeFileSync(
      join(evidence, `native-${filename}`),
      readFileSync(join(root, "npm/native", filename)),
    );
  const requirePlugin = createRequire(pluginEntry);
  const viteEntry = realpathSync(requirePlugin.resolve("vite"));
  receipt.vite = providerIdentity(viteEntry);
  const vite: unknown = await import(pathToFileURL(viteEntry).href);
  assert.ok(object(vite) && typeof vite.build === "function");
  const outDir = join(consumer, "markdown-compiled");
  const options = { configMode: false, customRenderer: true, vapor: false, ssr: false } as const;
  const config = {
    configFile: false,
    root: consumer,
    mode: "production",
    plugins: vize(options),
    build: {
      ssr: false,
      outDir,
      emptyOutDir: true,
      sourcemap: true,
      minify: false,
      lib: {
        entry: join(consumer, "markdown-guide-entry.ts"),
        formats: ["es"],
        fileName: () => "markdown-guide.mjs",
      },
      rolldownOptions: { external: [/^vue(?:\/|$)/u, /^@vizejs\/fresco(?:\/|$)/u] },
    },
  } satisfies InlineConfig;
  receipt.options = { configFile: false, mode: config.mode, buildSsr: false, vize: options };
  await vite.build(config);
  const after = await compilerSourceIdentity(root);
  assert.deepEqual(after, before, "Source changed during the actual Vize build");
  assert.deepEqual(compilerNativeIdentity(root, pluginEntry, before.source), receipt.native);
  const artifact = join(outDir, "markdown-guide.mjs");
  const sourcemap = join(outDir, "markdown-guide.mjs.map");
  receipt.artifact = fileIdentity(artifact);
  receipt.sourcemap = fileIdentity(sourcemap);
  mkdirSync(join(evidence, "compiled"), { recursive: true });
  for (const filename of ["markdown-guide.mjs", "markdown-guide.mjs.map"])
    writeFileSync(join(evidence, "compiled", filename), readFileSync(join(outDir, filename)));
  receipt.generatedDiff = createHash("sha256").update(generatedNativeDiff(root)).digest("hex");
  assert.equal(receipt.generatedDiff, before.identity.workingDiff);
  receipt.status = "passed";
} catch (error: unknown) {
  receipt.status = "failed";
  receipt.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  throw error;
} finally {
  writeFileSync(join(evidence, "compiler-receipt.json"), `${JSON.stringify(receipt, null, 2)}\n`);
}
