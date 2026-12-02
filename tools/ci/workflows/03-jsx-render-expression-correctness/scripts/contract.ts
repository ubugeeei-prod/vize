import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const sourceRef = "d8440544139f004a86b546d6c86c96e1b2a6e188";
export const sourceTree = "7bd030b5712162655166485dcbb89e22a286d0a3";
export const locks = {
  "Cargo.lock": "9267ca6e86f728b225846ed624fedc00bbf7c212dbd1854431448c9cd4847a05",
  "crates/vize_incremental/providers/graph/Cargo.lock":
    "359e2a9367113b47858e4ca6d88e3e776a6979e75e3fda7bb117bff535610df6",
  "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
  "tests/formal/creusot/Cargo.lock":
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
};
export const sourceControls = [
  "jsx-render-expression-evidence",
  "render-expression-consumer-custody",
  "jsx-child-golden-custody",
  "jsx-else-if-golden-custody",
  "davinci-level-input-placement",
  "davinci-storage-policy",
  "davinci-impeto-ops-doc",
  "jsx-compiler-corpus-successors",
  "jsx-original-admission-baseline",
].map((name) => `tests/tooling/${name}.test.ts`);
export const sourceTypeFiles = [
  "tests/tooling/jsx-vapor-oracle/render-expressions.ts",
  "tests/tooling/support/jsx-render-expression-vnode-metadata.ts",
  "tests/tooling/support/jsx-render-expression-raw-slots.ts",
  "tests/tooling/jsx-compiler-corpus-successors.test.ts",
  "tests/tooling/support/jsx-compiler-corpus-successors.ts",
  "tests/tooling/jsx-original-admission-baseline.test.ts",
  "tests/tooling/support/jsx-original-admission-baseline.ts",
];
export const sourceTestCount = 38;
export interface RustCase {
  id: string;
  package: string;
  selector: string[];
  features?: string;
  exact?: number;
  required?: string[];
}
export const rustCases: RustCase[] = [
  { id: "l1-lib", package: "vize_l1", selector: ["--lib"] },
  { id: "l1-to-l2-lib", package: "vize_l1_to_l2", selector: ["--lib"] },
  { id: "l2-lib", package: "vize_l2", selector: ["--lib"], features: "composed-template-analysis" },
  { id: "l2-to-l3-lib", package: "vize_l2_to_l3", selector: ["--lib"] },
  { id: "l3-lib", package: "vize_l3", selector: ["--lib"] },
  { id: "l4-lib", package: "vize_l4", selector: ["--lib"], features: "typescript" },
  {
    id: "l2-render",
    package: "vize_l2",
    selector: ["--test", "render_expr"],
    features: "composed-template-analysis",
    exact: 10,
  },
  { id: "l2-op-family", package: "vize_l2", selector: ["--test", "op_family"], exact: 3 },
  { id: "cfg-oracle", package: "vize_l1_to_l2", selector: ["--test", "cfg_complexity_oracle"] },
  { id: "metamorphic", package: "vize_l1_to_l2", selector: ["--test", "metamorphic"] },
  {
    id: "l4-render",
    package: "vize_l4",
    selector: ["--test", "render_expressions"],
    features: "typescript",
  },
  {
    id: "frontend-render",
    package: "vize_atelier_jsx",
    selector: ["--test", "render_expressions"],
    exact: 2,
    required: [
      "host_render_expressions_preserve_callbacks_and_complete_mounted_traces",
      "unrepresented_render_expression_options_and_scopes_refuse_explicitly",
    ],
  },
  {
    id: "historical-oracle",
    package: "vize_atelier_jsx",
    selector: ["--test", "vue_jsx_vapor_compat_oracle"],
    exact: 1,
    required: ["real_vue_jsx_vapor_mount_and_updates_match_inventory"],
  },
  {
    id: "compiler-corpus",
    package: "vize_atelier_jsx",
    selector: ["--test", "compiler_corpus"],
    exact: 1,
    required: ["jsx_entry_cases_match_their_pinned_modules"],
  },
];
export const existingIgnores = {
  "css::lang::observation::tests::corpus::external_style_corpus": {
    package: "vize_l1",
    file: "davinci/vize_l1/src/css/lang/observation/tests/corpus.rs",
    reason: "NUL-delimited repository or pinned Vue and standalone style paths",
  },
  "query::vue::tests::corpus::external_vue_corpus": {
    package: "vize_l2",
    file: "davinci/vize_l2/src/query/vue/tests/corpus.rs",
    reason: "accepts a NUL-delimited manifest of pinned real project Vue files",
  },
  "query::vue::tests::profile::paired_ordinary_passes": {
    package: "vize_l2",
    file: "davinci/vize_l2/src/query/vue/tests/profile.rs",
    reason: "paired opt-in observations, run in the optimized ci-opt profile",
  },
};
/** These unchanged source cases remain UNEXECUTED, never positive coverage. */
export const historicalCfgUnexecuted = {
  "composed::original_templates": {
    file: "davinci/vize_l1_to_l2/tests/cfg_complexity_oracle/composed.rs",
    sourceSha256: "e7b660d021441f811f5f57305f8ed2285fec7deeadae1a4f039789e223cd9619",
    reason: "NUL-delimited list of original Vue files",
  },
  "composed::profile::paired_owner_queries": {
    file: "davinci/vize_l1_to_l2/tests/cfg_complexity_oracle/composed/profile.rs",
    sourceSha256: "d5041f3c2095c92400956287ffe8118b2b02ebfed5f383ba0c56e37344df5a5b",
    reason: "paired lookup of published owner facts, ci-opt",
  },
  "composed::profile::paired_template_observations": {
    file: "davinci/vize_l1_to_l2/tests/cfg_complexity_oracle/composed/profile.rs",
    sourceSha256: "d5041f3c2095c92400956287ffe8118b2b02ebfed5f383ba0c56e37344df5a5b",
    reason: "paired time over an already lowered original artifact, ci-opt",
  },
};
export const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const rustInventorySha256 =
  "2ca6805f3683b3e544cc32e3e4879d55c7ad3b8bbc79be6c663119acf49b6349";
interface RustInventoryGroup {
  package: string;
  selector: string[];
  listedCount: number;
  listedSha256: string;
  positiveCount: number;
  positiveSha256: string;
  unexecuted: { name: string; reason: string; classification: "UNEXECUTED" }[];
}
interface RustInventory {
  sourceRef: string;
  sourceTree: string;
  total: { positive: number; unexecuted: number };
  groups: Record<string, RustInventoryGroup>;
}
export function loadRustInventory(): RustInventory {
  const bytes = fs.readFileSync(new URL("../rust-inventory.json", import.meta.url));
  assert.equal(hash(bytes), rustInventorySha256, "authenticated complete Rust inventory");
  const value = JSON.parse(bytes.toString("utf8")) as RustInventory;
  assert.equal(value.sourceRef, sourceRef);
  assert.equal(value.sourceTree, sourceTree);
  assert.deepEqual(value.total, { positive: 1560, unexecuted: 6 });
  assert.deepEqual(Object.keys(value.groups).sort(), rustCases.map((row) => row.id).sort());
  return value;
}
export const namesHash = (names: readonly string[]) =>
  hash(Buffer.from(JSON.stringify([...names].sort()) + "\n"));
export function read(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
export function record(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
}
export function array(value: unknown): asserts value is unknown[] {
  assert.ok(Array.isArray(value));
}
export function workDeadline(value: unknown, observer: string): bigint {
  record(value);
  assert.equal(value.schema, "vize.jsx-correctness.budget/v1");
  assert.equal(value.observer, observer);
  for (const key of ["startedNs", "workDeadlineNs", "archiveDeadlineNs"])
    assert.ok(typeof value[key] === "string" && /^[0-9]+$/u.test(value[key]));
  const started = BigInt(value.startedNs as string);
  const deadline = BigInt(value.workDeadlineNs as string);
  const archive = BigInt(value.archiveDeadlineNs as string);
  assert.equal(deadline - started, 80n * 60n * 1_000_000_000n);
  assert.equal(archive - deadline, 10n * 60n * 1_000_000_000n);
  assert.ok(
    process.hrtime.bigint() >= started,
    "first-step monotonic origin cannot be in the future",
  );
  return deadline;
}
export function rawUtf8(file: string): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
}
/** Keep every per-route assertion cause when a comparison aggregates failures. */
export function errorDetails(error: unknown): Record<string, unknown> {
  return {
    message: String(error),
    ...(error instanceof Error
      ? {
          name: error.name,
          stack: error.stack,
          ...(error.cause === undefined ? {} : { cause: errorDetails(error.cause) }),
        }
      : {}),
    ...(error instanceof AggregateError ? { errors: error.errors.map(errorDetails) } : {}),
  };
}

/** Canonical bytes are independent of repository config and object population. */
export const repairDiffArgs = [
  "-c",
  "diff.suppressBlankEmpty=false",
  "-c",
  "core.quotePath=true",
  "diff",
  "--binary",
  "--full-index",
  "--diff-algorithm=myers",
  "--no-renames",
  "--src-prefix=a/",
  "--dst-prefix=b/",
  "--no-textconv",
  "--no-ext-diff",
  "--no-color",
  "--no-indent-heuristic",
  "--unified=3",
  "--inter-hunk-context=0",
  "--no-relative",
] as const;

/** Authenticate each causal change in both directions using isolated indexes. */
export function verifyRepairStep(value: unknown, source: string) {
  record(value);
  for (const key of ["baselineRef", "baselineTree", "candidateRef", "candidateTree"])
    assert.ok(typeof value[key] === "string" && /^[0-9a-f]{40}$/u.test(value[key]));
  assert.ok(typeof value.scope === "string" && value.scope.length > 0);
  array(value.changedPaths);
  assert.ok(value.changedPaths.length > 0);
  for (const file of value.changedPaths) assert.ok(typeof file === "string");
  const baseline = value.baselineRef;
  const candidate = value.candidateRef;
  assert.ok(typeof baseline === "string" && typeof candidate === "string");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: source, maxBuffer: 128 * 1024 * 1024 });
  assert.equal(git("rev-parse", `${candidate}^`).toString().trim(), baseline);
  assert.equal(git("rev-parse", `${baseline}^{tree}`).toString().trim(), value.baselineTree);
  assert.equal(git("rev-parse", `${candidate}^{tree}`).toString().trim(), value.candidateTree);
  assert.deepEqual(
    git("diff", "--no-renames", "--name-only", baseline, candidate).toString().trim().split("\n"),
    value.changedPaths,
  );
  assert.deepEqual(value.patchArgs, repairDiffArgs);
  const forward = git(...repairDiffArgs, baseline, candidate, "--");
  const inverse = git(...repairDiffArgs, candidate, baseline, "--");
  assert.equal(hash(forward), value.forwardPatchSha256);
  assert.equal(hash(inverse), value.inversePatchSha256);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-repair-inverse-"));
  let appliedInverseTree: string;
  let appliedForwardTree: string;
  try {
    const environment = { ...process.env, GIT_INDEX_FILE: path.join(temporary, "index") };
    const isolatedGit = (...args: string[]) =>
      execFileSync("git", args, { cwd: source, env: environment });
    isolatedGit("read-tree", candidate);
    execFileSync("git", ["apply", "--cached", "--reverse"], {
      cwd: source,
      env: environment,
      input: forward,
    });
    appliedInverseTree = isolatedGit("write-tree").toString().trim();
    assert.equal(appliedInverseTree, value.baselineTree);
    isolatedGit("read-tree", baseline);
    execFileSync("git", ["apply", "--cached"], {
      cwd: source,
      env: environment,
      input: forward,
    });
    appliedForwardTree = isolatedGit("write-tree").toString().trim();
    assert.equal(appliedForwardTree, value.candidateTree);
    isolatedGit("read-tree", candidate);
    execFileSync("git", ["apply", "--cached"], {
      cwd: source,
      env: environment,
      input: inverse,
    });
    assert.equal(isolatedGit("write-tree").toString().trim(), value.baselineTree);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
  return {
    ...value,
    appliedInverseTree,
    appliedForwardTree,
    runtimeInverseChecked: true,
    sourceUnchanged: true,
  };
}
/** Preserve the failed source and authenticate every explicitly reviewed successor. */
export function verifySourceRepair(value: unknown, source: string) {
  record(value);
  assert.equal(value.baselineRef, "859ae6b26c9360bedec2b066deb568df8c391863");
  assert.equal(value.baselineTree, "9076b0dab43ddc132d3290bc8b4b68b769294b22");
  assert.equal(value.candidateRef, sourceRef);
  assert.equal(value.candidateTree, sourceTree);
  array(value.steps);
  assert.ok(value.steps.length > 0);
  let previousRef = value.baselineRef,
    previousTree = value.baselineTree;
  const receipts = [];
  for (const step of value.steps) {
    record(step);
    assert.equal(step.baselineRef, previousRef);
    assert.equal(step.baselineTree, previousTree);
    receipts.push(verifyRepairStep(step, source));
    assert.ok(typeof step.candidateRef === "string" && typeof step.candidateTree === "string");
    for (const [file, expected] of Object.entries(locks))
      assert.equal(
        hash(execFileSync("git", ["show", `${step.candidateRef}:${file}`], { cwd: source })),
        expected,
      );
    previousRef = step.candidateRef;
    previousTree = step.candidateTree;
  }
  assert.equal(previousRef, sourceRef);
  assert.equal(previousTree, sourceTree);
  return { ...value, receipts, runtimeInverseChecked: true, sourceUnchanged: true };
}
export function write(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}
export function listedTests(text: string): string[] {
  const names = [...text.matchAll(/^(.+): test$/gm)].map((m) => m[1]!);
  assert.ok(names.length > 0, "no selected Rust test names");
  assert.equal(new Set(names).size, names.length, "duplicate listed test");
  return names.sort();
}
export function rustResults(text: string, listed: string[], spec: RustCase, root: string) {
  const inventory = rustCases.some((row) => row.id === spec.id)
    ? loadRustInventory().groups[spec.id]!
    : undefined;
  if (inventory) {
    assert.equal(inventory.package, spec.package);
    assert.deepEqual(inventory.selector, spec.selector);
    assert.equal(listed.length, inventory.listedCount);
    assert.equal(namesHash(listed), inventory.listedSha256, "every selected name stays exact");
  }
  const rows = [...text.matchAll(/^test (.+?) \.\.\. (ok|FAILED|ignored)(?:, (.*))?$/gm)].map(
    (m) => ({ name: m[1]!, outcome: m[2]!, reason: m[3] ?? null }),
  );
  const summary = [
    ...text.matchAll(
      /test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out/g,
    ),
  ];
  assert.equal(summary.length, 1, "one complete libtest summary is required");
  assert.equal(Number(summary[0]![5]), 0, "silently filtered tests");
  assert.equal(Number(summary[0]![4]), 0, "correctness run cannot measure tests");
  assert.deepEqual(
    rows.map((row) => row.name).sort(),
    listed,
    "every selected test must have a result",
  );
  if (spec.exact !== undefined) assert.equal(rows.length, spec.exact);
  for (const name of spec.required ?? [])
    assert.ok(
      rows.some((row) => row.name === name),
      name,
    );
  for (const row of rows.filter((row) => row.outcome === "ignored")) {
    if (spec.id === "cfg-oracle") {
      assert.equal(spec.package, "vize_l1_to_l2");
      assert.deepEqual(spec.selector, ["--test", "cfg_complexity_oracle"]);
      assert.ok(
        Object.hasOwn(historicalCfgUnexecuted, row.name),
        `new ignored CFG test: ${row.name}`,
      );
      const original = historicalCfgUnexecuted[row.name as keyof typeof historicalCfgUnexecuted];
      assert.equal(row.reason, original.reason);
      const source = fs.readFileSync(path.join(root, original.file));
      assert.equal(hash(source), original.sourceSha256, "unchanged 609/859 source ownership");
      const leaf = row.name.split("::").at(-1)!;
      assert.ok(source.toString("utf8").includes(`#[ignore = "${original.reason}"]\nfn ${leaf}(`));
      continue;
    }
    assert.deepEqual(spec.selector, ["--lib"], "focused bins cannot ignore tests");
    assert.ok(Object.hasOwn(existingIgnores, row.name), `new ignored test: ${row.name}`);
    const declared = existingIgnores[row.name as keyof typeof existingIgnores];
    assert.equal(declared.package, spec.package);
    assert.equal(row.reason, declared.reason);
    const leaf = row.name.split("::").at(-1)!;
    const source = fs.readFileSync(path.join(root, declared.file), "utf8");
    assert.ok(source.includes(`#[ignore = "${declared.reason}"]\nfn ${leaf}(`));
  }
  assert.equal(rows.filter((row) => row.outcome === "ok").length, Number(summary[0]![1]));
  assert.equal(rows.filter((row) => row.outcome === "FAILED").length, Number(summary[0]![2]));
  assert.equal(rows.filter((row) => row.outcome === "ignored").length, Number(summary[0]![3]));
  assert.ok(
    rows.some((row) => row.outcome !== "ignored"),
    "zero executed tests",
  );
  if (inventory) {
    const positives = rows.filter((row) => row.outcome === "ok").map((row) => row.name);
    assert.equal(positives.length, inventory.positiveCount, "no positive test may disappear");
    assert.equal(
      namesHash(positives),
      inventory.positiveSha256,
      "every positive outcome stays exact",
    );
    for (const row of inventory.unexecuted) assert.equal(row.classification, "UNEXECUTED");
    assert.deepEqual(
      rows
        .filter((row) => row.outcome === "ignored")
        .map(({ name, reason }) => ({ name, reason }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      inventory.unexecuted
        .map(({ name, reason }) => ({ name, reason }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      "only the authenticated historical UNEXECUTED cases are permitted",
    );
  }
  return rows;
}
