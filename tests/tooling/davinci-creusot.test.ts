import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

// docs/davinci/decisions/2026-11-17-creusot.md: the Creusot proof crate
// includes shipped kernels by path, CI replays every committed certificate,
// the product build never sees Creusot, and every trusted item is listed.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const crateDir = path.join(repoRoot, "tests", "formal", "creusot");
const workflowFile = path.join(repoRoot, ".github", "workflows", "07-proofs-creusot.yml");
const inventoryFile = path.join(
  repoRoot,
  "docs",
  "davinci",
  "decisions",
  "2026-11-17-creusot-inventory.md",
);

type Step = {
  name?: string;
  env?: Record<string, unknown>;
  run?: string;
  uses?: string;
  with?: Record<string, unknown>;
  if?: unknown;
  "continue-on-error"?: unknown;
  "working-directory"?: string;
};
type Workflow = {
  on: {
    pull_request: { paths: string[] };
    push: { branches: string[]; paths: string[] };
    workflow_dispatch: unknown;
  };
  jobs: Record<
    string,
    {
      name?: string;
      steps: Step[];
      if?: unknown;
      needs?: unknown;
      "timeout-minutes"?: unknown;
      "runs-on"?: unknown;
      "continue-on-error"?: unknown;
    }
  >;
};

/** Discovery inputs cannot suppress replay or turn a failed prerequisite into a skip. */
function assertFullReplay(workflow: Workflow): void {
  const job = workflow.jobs.prove!;
  assert.equal(job.if, "${{ !cancelled() }}");
  assert.deepEqual(job.needs, ["prepare-toolchain"]);
  assert.equal(job["timeout-minutes"], 30);
  assert.equal(job["runs-on"], "blacksmith-32vcpu-ubuntu-2404");
  const prepare = workflow.jobs["prepare-toolchain"]!;
  assert.equal(prepare.if, undefined);
  assert.equal(prepare["timeout-minutes"], 120);
  assert.equal(prepare["runs-on"], job["runs-on"]);
  assert(!prepare.steps.some((step) => step.run?.includes("cargo creusot")));
  const required = job.steps.filter(
    (step) => step.name === "Require the actual successful toolchain prerequisite",
  );
  assert.equal(required.length, 1);
  assert.deepEqual(required[0]!.env, {
    TOOLCHAIN_OPERATION: "require",
    TOOLCHAIN_RESULT: "${{ needs.prepare-toolchain.result }}",
    EXPECTED_TOOLCHAIN_MANIFEST_SHA256: "${{ needs.prepare-toolchain.outputs.sha256 }}",
  });
  assert.equal(required[0]!.run, "node tools/ci/commands/creusot-toolchain-custody.ts");
  for (const step of job.steps) {
    if (step.name === "Retain proof-shell custody diagnostics") {
      assert.equal(step.if, "${{ always() }}");
      assert.equal(step.uses, "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a");
    } else assert.equal(step.if, undefined);
    if (step.name === "Cache the Creusot toolchain") {
      assert.equal(
        step.uses,
        "nix-community/cache-nix-action@7df957e333c1e5da7721f60227dbba6d06080569",
      );
      assert.equal(step["continue-on-error"], true);
    } else
      assert.ok(step["continue-on-error"] === undefined || step["continue-on-error"] === false);
  }
}

/** Each proof package's library root, which sits next to its kernel. */
function proofRoots(): string[] {
  const workspace = fs.readFileSync(path.join(crateDir, "Cargo.toml"), "utf8");
  const members = [
    ...(workspace.match(/^members = \[([^\]]*)\]$/mu)?.[1] ?? "").matchAll(/"([^"]+)"/gu),
  ];
  assert.ok(members.length > 0, "proof workspace members");
  return members.map((member) => {
    const manifest = fs.readFileSync(path.join(crateDir, member[1]!, "Cargo.toml"), "utf8");
    const lib = manifest.match(/^\[lib\]\npath = "([^"]+)"$/mu)?.[1];
    assert.ok(lib, `${member[1]} names its library root`);
    return path.resolve(crateDir, member[1]!, lib);
  });
}

/** The repository-relative roots and the kernel modules they declare. */
function includedKernels(): string[] {
  const kernels = new Set<string>();
  for (const root of proofRoots()) {
    kernels.add(path.relative(repoRoot, root).split(path.sep).join("/"));
    for (const match of fs.readFileSync(root, "utf8").matchAll(/^\s*(?:pub\s+)?mod (\w+);$/gmu)) {
      const target = path.join(path.dirname(root), `${match[1]!}.rs`);
      assert.ok(fs.existsSync(target), `${root} declares missing ${match[1]}`);
      kernels.add(path.relative(repoRoot, target).split(path.sep).join("/"));
    }
    // A kernel the product itself `include!`s is included verbatim the same way.
    for (const match of fs.readFileSync(root, "utf8").matchAll(/^include!\("(\w+\.rs)"\);$/gmu)) {
      const target = path.join(path.dirname(root), match[1]!);
      assert.ok(fs.existsSync(target), `${root} includes missing ${match[1]}`);
      kernels.add(path.relative(repoRoot, target).split(path.sep).join("/"));
    }
  }
  return [...kernels].sort();
}

void test("the Creusot workflow replays every proof whenever a proved kernel changes", () => {
  const workflow = parseYaml(fs.readFileSync(workflowFile, "utf8")) as Workflow;
  const kernels = includedKernels();
  assert.ok(kernels.length > 0);
  const own = [
    ".github/workflows/07-proofs-creusot.yml",
    "tools/nix/creusot/**",
    "tools/ci/commands/editor-projection-mutants.ts",
    "tools/ci/commands/creusot-toolchain-custody.ts",
    "tools/ci/commands/creusot-metadata-capture.ts",
    "tools/ci/commands/creusot-toolchain-transport.ts",
    "tools/ci/workflows/07-proofs-creusot/workflow.pkl",
    "tests/tooling/creusot-toolchain-custody.test.ts",
    "tests/tooling/creusot-toolchain-transport.test.ts",
    "tests/tooling/creusot-metadata-capture.test.ts",
    "tests/tooling/creusot-toolchain-workflow.test.ts",
    "tests/_fixtures/tooling/creusot/workflow-before-toolchain.json",
    "tests/formal/creusot/**",
  ];
  const expected = [...own, ...kernels];
  assert.deepEqual([...workflow.on.pull_request.paths].sort(), [...expected].sort());
  assert.deepEqual([...workflow.on.push.paths].sort(), [...expected].sort());
  assert.deepEqual(workflow.on.push.branches, ["main"]);
  assert.ok(Object.hasOwn(workflow.on, "workflow_dispatch"));

  assert.deepEqual(Object.keys(workflow.jobs).sort(), [
    "editor-projection-discovery",
    "editor-projection-mutants",
    "prepare-toolchain",
    "prove",
  ]);
  const job = workflow.jobs.prove!;
  assert.equal(job.name, "Creusot proofs");
  assertFullReplay(workflow);
  assert.ok(job["continue-on-error"] === undefined || job["continue-on-error"] === false);
  const runs = job.steps.flatMap((step) => {
    if (step.name !== "Cache the Creusot toolchain")
      assert.ok(step["continue-on-error"] === undefined || step["continue-on-error"] === false);
    return step.run ? [[step["working-directory"] ?? ".", step.run.trim()]] : [];
  });
  assert.deepEqual(runs.at(-1), [
    "tests/formal/creusot",
    "nix develop 'path:../../../tools/nix/creusot' --command cargo creusot --replay -- --locked",
  ]);
});

void test("certificate discovery has a separate manual check and never substitutes for replay", () => {
  const workflow = parseYaml(fs.readFileSync(workflowFile, "utf8")) as Workflow;
  const job = workflow.jobs["editor-projection-discovery"]!;
  assert.equal(job.name, "Discover editor projection certificates");
  assert.equal(
    job.if,
    "${{ github.event_name == 'workflow_dispatch' && inputs.discover_editor_projection }}",
  );
  assert.ok(job["continue-on-error"] === undefined || job["continue-on-error"] === false);
  for (const step of job.steps) {
    assert.ok(step["continue-on-error"] === undefined || step["continue-on-error"] === false);
    if (step.uses?.startsWith("actions/upload-artifact@")) {
      assert.equal(step.if, "always()");
      assert.equal(
        step.with?.path,
        "tests/formal/creusot/verif/vize_incremental_editor_projection_proofs_rlib/\ntests/formal/creusot/verif/**/proof.json",
      );
      assert.equal(step.with?.["if-no-files-found"], "error");
    } else if (step.run?.includes("cargo creusot -p")) {
      assert.equal(step.if, "${{ !inputs.repair_replay_journals }}");
    } else if (step.run?.endsWith("cargo creusot -- --locked")) {
      assert.equal(step.if, "${{ inputs.repair_replay_journals }}");
    } else {
      assert.equal(step.if, undefined);
    }
  }
  const search = job.steps.filter((step) => step.run?.includes("cargo creusot"));
  assert.deepEqual(
    search.map((step) => [step["working-directory"], step.run]),
    [
      [
        "tests/formal/creusot",
        "nix develop 'path:../../../tools/nix/creusot' --command cargo creusot -p vize_incremental_editor_projection_proofs -- --locked",
      ],
      [
        "tests/formal/creusot",
        "nix develop 'path:../../../tools/nix/creusot' --command cargo creusot -- --locked",
      ],
    ],
  );
  assertFullReplay(workflow);
});

void test("mutants use a separate manual check and cannot suppress complete replay", () => {
  const workflow = parseYaml(fs.readFileSync(workflowFile, "utf8")) as Workflow;
  const job = workflow.jobs["editor-projection-mutants"]!;
  assert.equal(
    job.if,
    "${{ github.event_name == 'workflow_dispatch' && inputs.check_editor_projection_mutants }}",
  );
  assert.ok(job["continue-on-error"] === undefined || job["continue-on-error"] === false);
  for (const step of job.steps) {
    assert.ok(step["continue-on-error"] === undefined || step["continue-on-error"] === false);
    if (step.uses?.startsWith("actions/upload-artifact@")) {
      assert.equal(step.if, "always()");
      assert.equal(step.with?.name, "editor-projection-mutant-evidence-${{ github.sha }}");
      assert.equal(step.with?.["if-no-files-found"], "error");
    } else if (step.run?.endsWith("editor-projection-mutants.ts --restore")) {
      assert.equal(step.if, "always()");
    } else assert.equal(step.if, undefined);
  }
  assert.ok(
    job.steps.some(
      (step) =>
        step.run ===
        "nix develop 'path:./tools/nix/creusot' --command node tools/ci/commands/editor-projection-mutants.ts",
    ),
  );
  assertFullReplay(workflow);
});

void test("the product workspace never depends on Creusot", () => {
  const lock = fs.readFileSync(path.join(repoRoot, "Cargo.lock"), "utf8");
  assert.doesNotMatch(lock, /name = "creusot-std/u);
  const manifest = fs.readFileSync(path.join(repoRoot, "Cargo.toml"), "utf8");
  assert.match(manifest, /^exclude = \[[^\]]*"tests\/formal\/creusot"[^\]]*\]$/mu);
  assert.match(manifest, /check-cfg = \[[^\]]*'cfg\(creusot\)'[^\]]*\]/u);
  // Proof roots are never part of a product module tree; shipped kernels are.
  const roots = new Set(
    proofRoots().map((root) => path.relative(repoRoot, root).split(path.sep).join("/")),
  );
  for (const kernel of includedKernels().filter((kernel) => !roots.has(kernel))) {
    const source = fs.readFileSync(path.join(repoRoot, kernel), "utf8");
    // Creusot items reach a kernel only behind `cfg(creusot)`.
    for (const line of source.split("\n")) {
      if (/\bcreusot_std\b/u.test(line)) {
        assert.match(line, /^\s*(use creusot_std::|\/\/)/u, `${kernel}: ${line.trim()}`);
      }
    }
    const uses = [...source.matchAll(/^(.*)\n\s*use creusot_std::/gmu)];
    for (const use of uses) assert.equal(use[1]!.trim(), "#[cfg(creusot)]", kernel);
  }
});

void test("every trusted item in the proofs is listed in the inventory", () => {
  const sources = [
    ...proofRoots(),
    ...includedKernels().map((kernel) => path.join(repoRoot, kernel)),
  ];
  // A trusted attribute, bare or under `cfg_attr(creusot, ...)`, and the item
  // it marks: the first following line that is not an attribute.
  const trusted = sources.flatMap((file) => {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const relative = path.relative(repoRoot, file).split(path.sep).join("/");
    return lines.flatMap((line, index) => {
      if (!/^\s*#\[(?:cfg_attr\(creusot,\s*)?trusted\b/u.test(line)) return [];
      const item = lines.slice(index + 1).find((next) => !/^\s*#\[/u.test(next));
      return [`${relative}: ${item?.trim() ?? ""}`];
    });
  });
  const inventory = fs.readFileSync(inventoryFile, "utf8");
  const section = inventory.slice(inventory.indexOf("## Trusted items"));
  const listed = [...section.matchAll(/^- `([^`]+)`/gmu)].map((match) => match[1]!);
  assert.deepEqual(trusted.sort(), listed.sort());
});
