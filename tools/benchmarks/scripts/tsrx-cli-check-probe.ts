/** Full native packet authority, separate from the original quiet timing recipe. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BenchmarkLane } from "./compare-pr-lanes.ts";
import { sha256, writeJson } from "./pr-performance-observation-evidence.ts";
import { packet } from "./tsrx-cli-packet.ts";
import { jsonHash, object, strings } from "./tsrx-cli-schema.ts";
import type { CliInvoke } from "./tsrx-cli-timing.ts";
const originalProvider =
  "/home/runner/_work/vize/vize/driver/node_modules/.pnpm/vue@3.6.0-beta.10_typescript@6.0.3/node_modules/vue";

export function fullCheckProbe(
  invoke: CliInvoke,
  side: string,
  task: BenchmarkLane & { cwd: string },
  id: string,
  out: string,
  vue: string,
) {
  const args = [...task.args.filter((arg) => arg !== "--quiet"), "--format", "json"];
  const run = invoke(side, args, task.cwd, task.threads ?? 1, id);
  assert.equal(run.receipt.status, 1, run.stderr);
  assert.equal(run.stderr, "");
  const actual = packet(run.stdout);
  writeJson(join(out, "raw", id, "complete-packet.json"), actual);
  assert.equal(actual.fileCount, 1001);
  assert.equal(actual.errorCount, 700);
  assert.equal(actual.warningCount, 0);
  const program = actual.programs[0]!;
  object(program.compilerOptions.paths);
  strings(program.compilerOptions.paths.vue, "authenticated Vue provider required");
  assert.deepEqual(program.compilerOptions.paths.vue, [vue]);
  // Only this source-pinned provider relocation is authorized. All other fields,
  // diagnostic duplicates, complete file coverage and program options stay in the hash.
  program.compilerOptions.paths.vue = [originalProvider];
  const digest = jsonHash(actual);
  writeJson(join(out, "raw", id, "packet-authority.json"), {
    sha256: digest,
    originalRun: 46910851267,
    originalStdoutSha256: "4374f6b91ea3030a1f89d655dbce2ace3fb2168d2964d997296cc3df69c5f807",
    normalizedField: "programs[0].compilerOptions.paths.vue[0]",
    currentProvider: vue,
    scope: "untimed JSON correctness control; quiet timings are a distinct recipe",
  });
  assert.equal(
    digest,
    "8d47ad622a47eeff768bba141d2492cf84d6d56ca6631ecd92492ad4dae9e029",
    "complete original native packet changed",
  );
  run.admit();
  return actual;
}

export function verifyRuntimeAuthority(
  root: string,
  backend: string,
  vue: string,
  cwd: string,
  corpus: {
    files: { path: string; bytes: number; sha256: string }[];
    links: { path: string; target: string }[];
  },
) {
  const configText = readFileSync(join(cwd, "tsconfig.json"), "utf8");
  const config: unknown = JSON.parse(configText);
  object(config);
  object(config.compilerOptions);
  object(config.compilerOptions.paths);
  assert.deepEqual(config.compilerOptions.paths.vue, [vue]);
  assert.equal(configText, JSON.stringify(config, null, 2) + "\n");
  config.compilerOptions.paths.vue = [originalProvider];
  const restoredConfig = Buffer.from(JSON.stringify(config, null, 2) + "\n");
  const restoredFiles = corpus.files.map((file) =>
    file.path === "tsconfig.json"
      ? {
          ...file,
          bytes: restoredConfig.length,
          sha256: createHash("sha256").update(restoredConfig).digest("hex"),
        }
      : file,
  );
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify({ files: restoredFiles, links: corpus.links }))
      .digest("hex"),
    "36ea34653dfe8c5d80ffb029b3b9d3af3a903d8c17eb30090676a2f31cad24cc",
    "complete original corpus changed beyond authenticated Vue relocation",
  );
  assert.equal(
    jsonHash(corpus.files.filter((file) => file.path.endsWith(".vue"))),
    "cab8a5930bc8e2fe036985bb7626636649f095681e6549496301119c4e1143f3",
  );
  assert.equal(sha256(backend), "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4");
  assert.equal(
    sha256(join(vue, "package.json")),
    "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9",
  );
  assert.equal(
    sha256(join(root, "tools/benchmarks/scripts/generate.mjs")),
    "05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8",
  );
  for (const [name, expected] of [
    [
      "pr-performance-invocation-cache.ts",
      "6b3e9fb300ca007ce2cfdea501882f067129f1e7c495db8e06fe4d3fe9a3a3c9",
    ],
    [
      "pr-performance-observation-evidence.ts",
      "6425b85ef4d79af2b30d6798ca74ff2aea7f5bf835924b95dd297e876833e0cb",
    ],
  ])
    assert.equal(sha256(join(root, "tools/benchmarks/scripts", name)), expected);
}
