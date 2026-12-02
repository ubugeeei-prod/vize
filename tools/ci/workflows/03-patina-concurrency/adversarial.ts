// The fourteen retained original mutation/failure cases, on the frozen normal image.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { assertPacket, call, record, type Packet } from "./validation.ts";
assert.equal(process.argv[2], "--adversarial");
const root = process.cwd();
const native = path.join(root, "npm/native");
const runtime = path.join(
  root,
  "node_modules/@typescript",
  `typescript-${process.platform}-${process.arch}`,
  "lib/tsc",
);
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
const fixture = process.argv[3]!;
const target = process.argv[4]!;
fs.rmSync(fixture, { recursive: true, force: true });
fs.mkdirSync(path.join(fixture, "src"), { recursive: true });
fs.writeFileSync(path.join(fixture, "package.json"), "{}");
const config = path.join(fixture, "tsconfig.json");
const validConfig = JSON.stringify({
  compilerOptions: { strict: true, target: "ES2022" },
  include: ["src"],
});
fs.writeFileSync(config, validConfig);
const binding = record(createRequire(import.meta.url)(path.join(native, "index.js")));
const policy = {
  preset: "opinionated",
  typeAware: true,
  includeFixes: true,
  corsaPath: runtime,
  enabledRules: ["type/no-floating-promises"],
};
const file = path.join(fixture, "src/Probe.vue");
const floating = '<script setup lang="ts">Promise.resolve(1);</script><template><div /></template>';
const imported =
  '<script setup lang="ts">import { task } from "./task"; task();</script><template><div /></template>';
const rows: { name: string; packet: Packet }[] = [];
function lint(name: string, source = floating, filename = file, options = policy) {
  const packet = call(binding, "lintPatinaSfc", [source, { ...options, filename }]);
  assertPacket(packet);
  rows.push({ name, packet });
  return packet;
}
assert.equal(lint("cold").diagnostics.length, 1);
assert.equal(lint("repeat").diagnostics.length, 1);
assert.equal(
  lint("source-edit", floating.replace("Promise.resolve", "void Promise.resolve")).diagnostics
    .length,
  0,
);
fs.writeFileSync(
  path.join(fixture, "src/task.ts"),
  "export function task(): Promise<void> { return Promise.resolve(); }",
);
assert.equal(lint("dependency-promise", imported).diagnostics.length, 1);
fs.writeFileSync(path.join(fixture, "src/task.ts"), "export function task(): void {}");
assert.equal(lint("dependency-edit-unchanged-source", imported).diagnostics.length, 0);
fs.writeFileSync(config, '{"extends":"./missing.json"}');
for (const [name, file] of [
  ["bad-config-A", "A.vue"],
  ["bad-config-B", "B.vue"],
  ["bad-config-A-repeat", "A.vue"],
]) {
  assert.equal(
    lint(name!, floating, path.join(fixture, `src/${file}`)).diagnostics[0]!.rule,
    "type/project-configuration",
  );
}
fs.writeFileSync(config, validConfig);
assert.equal(lint("repaired-config").diagnostics.length, 1);
const unavailable = { ...policy, corsaPath: path.join(fixture, "missing-runtime") };
for (const name of ["missing-runtime", "missing-runtime-repeat"])
  assert.equal(lint(name, floating, file, unavailable).diagnostics[0]!.rule, "type/corsa-runtime");
assert.equal(lint("runtime-recovered").diagnostics.length, 1);
const nested = path.join(fixture, "nested");
fs.mkdirSync(nested);
fs.writeFileSync(path.join(nested, "package.json"), "{}");
fs.writeFileSync(
  path.join(nested, "tsconfig.json"),
  '{"compilerOptions":{"strict":true,"target":"ES2022","noUncheckedIndexedAccess":true}}',
);
assert.equal(
  lint("separate-project", floating, path.join(nested, "Other.vue")).diagnostics.length,
  1,
);
assert.equal(lint("original-project-after-other").diagnostics.length, 1);
write(target, rows);
