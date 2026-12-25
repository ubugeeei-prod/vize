import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);

/** Displayed modules run unchanged, so their imports resolve through a package tree. */
function consumerDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-plugin-docs-"));
  const modules = path.join(directory, "node_modules");
  mkdirSync(path.join(modules, "@vizejs/devtools"), { recursive: true });
  mkdirSync(path.join(modules, "@types"));
  const link = (target: string, name: string) =>
    symlinkSync(target, path.join(modules, name), "junction");
  link(path.join(root, "linter/plugin-sdk"), "@vizejs/plugin-sdk");
  // Naming the entry makes the planner build the addon in this test's shard.
  link(path.dirname(path.join(root, "ffi/node/index.js")), "@vizejs/native");
  link(path.dirname(require.resolve("@types/node/package.json")), "@types/node");
  // The workspace-only devtools package runs from source instead of its unbuilt output.
  link(path.join(root, "inspector/devtools/src"), "@vizejs/devtools/src");
  writeFileSync(
    path.join(modules, "@vizejs/devtools/package.json"),
    JSON.stringify({ name: "@vizejs/devtools", type: "module", exports: "./src/index.ts" }),
  );
  return directory;
}

const consumer = consumerDirectory();
after(() => rmSync(consumer, { recursive: true, force: true }));

const documents = [
  "linter/plugin-sdk/README.md",
  "linter/plugin-sdk/docs/v2.md",
  "inspector/devtools/README.md",
];
const examples = documents.flatMap((document, documentIndex) => {
  const markdown = readFileSync(path.join(root, document), "utf8");
  return [...markdown.matchAll(/^```(?:ts|js)\n([\s\S]*?)^```$/gmu)].map((match, index) => {
    const line = markdown.slice(0, match.index).split("\n").length + 1;
    const filename = `example-${documentIndex + 1}-${index + 1}.mts`;
    writeFileSync(path.join(consumer, filename), match[1]!);
    return { filename, name: `${document}:${line}` };
  });
});

function node(args: readonly string[]): void {
  const result = spawnSync(process.execPath, args, {
    cwd: consumer,
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
}

void test("displayed SDK and devtools modules typecheck against the public declarations", () => {
  assert.ok(examples.length > 0);
  node([
    require.resolve("typescript/lib/tsc.js"),
    "--ignoreConfig",
    "--noEmit",
    "--strict",
    "--skipLibCheck",
    "--allowImportingTsExtensions",
    "--target",
    "ESNext",
    "--module",
    "NodeNext",
    "--types",
    "node",
    ...examples.map(({ filename }) => filename),
  ]);
});

for (const { filename, name } of examples) {
  void test(`the displayed module at ${name} runs on the real host`, () => node([filename]));
}
