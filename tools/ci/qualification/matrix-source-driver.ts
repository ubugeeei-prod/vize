/** CI-only driver custody; the built image retains its true driver revision. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus } from "node:os";
import { dirname, join } from "node:path";

const workflow = ".github/workflows/real-project-matrix.yml";
const helper = "tools/ci/qualification/matrix-source-driver.ts";
const driverPaths = new Set([
  workflow,
  "tools/config/pkl/parts/real-project-matrix/plan-projects.pkl",
  "tools/config/pkl/parts/real-project-matrix/real-project-matrix.pkl",
  helper,
]);
const approved: Readonly<Record<string, string>> = {
  hoppscotch: "309e57c1008f75e2e4cf08863b721f6d58ac1e07",
  vuetify: "72f062b6314f9c6a27ccd94ee7e5c4ce3e93ee33",
};
const label = "blacksmith-16vcpu-ubuntu-2404";
const sha256 = (value: string | Buffer): string => createHash("sha256").update(value).digest("hex");
const git = (...args: string[]): string =>
  execFileSync("git", args, {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function defaults(project: string): Record<string, string> {
  return {
    project,
    core_tools_mode: "enforce",
    core_tools_timeout_ms: "2400000",
    typecheck_dependencies_mode: "enforce",
    lint_divergence_mode: "enforce",
    lint_baseline_reference_mode: "bounded",
    lsp_mode: "enforce",
    typecheck_divergence_mode: "enforce",
    davinci_dom_corpus_mode: "enforce",
  };
}
interface Binding {
  readonly project: string;
  readonly reference: string;
  readonly driver: string;
  readonly event: string;
  readonly workflow: string;
  readonly sourceProductHash: string;
  readonly driverProductHash: string;
  readonly changedPaths: readonly string[];
  readonly inputs: Readonly<Record<string, unknown>>;
}
function validateBinding(binding: Binding): void {
  ensure(approved[binding.project] === binding.reference, "Unapproved project/source tuple");
  ensure(/^[a-f0-9]{40}$/.test(binding.driver), "Invalid driver revision");
  ensure(binding.driver !== binding.reference, "Driver and reference identities must be distinct");
  ensure(binding.event === binding.driver, "Event/driver revision mismatch");
  ensure(binding.workflow === binding.driver, "Workflow/driver revision mismatch");
  ensure(
    binding.changedPaths.length > 0 && binding.changedPaths.every((path) => driverPaths.has(path)),
    "Non-driver source changed",
  );
  ensure(binding.sourceProductHash === binding.driverProductHash, "Product source tree mismatch");
  const expected = defaults(binding.project);
  ensure(
    Object.keys(binding.inputs).length === Object.keys(expected).length &&
      Object.entries(expected).every(([key, value]) => binding.inputs[key] === value),
    "Original dispatch inputs changed",
  );
}
const preflightStep = `      - name: Authenticate scoped matrix source and driver
        shell: bash
        run: node tools/ci/qualification/matrix-source-driver.ts preflight
`;
const finalizeStep = `      - name: Record scoped matrix source and driver outputs
        if: \u0024{{ always() }}
        run: node tools/ci/qualification/matrix-source-driver.ts finalize
`;
const uploadStep = `      - name: Upload scoped matrix source and driver receipt
        if: \u0024{{ always() }}
        uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a
        with:
          name: matrix16-plan-source-driver-\u0024{{ github.run_id }}-\u0024{{ github.run_attempt }}-\u0024{{ github.sha }}
          path: \u0024{{ env.VIZE_MATRIX_RECEIPT_PATH }}
          if-no-files-found: error
          retention-days: 30
`;
function envLines(project: string, reference: string, planner: boolean): string {
  return `      CARGO_BUILD_JOBS: "12"
      VIZE_MATRIX_REFERENCE_SOURCE: ${reference}
      VIZE_MATRIX_EXPECTED_PROJECT: ${project}
      VIZE_MATRIX_EVENT_SHA: \u0024{{ github.sha }}
      VIZE_MATRIX_WORKFLOW_SHA: \u0024{{ github.workflow_sha }}
      VIZE_MATRIX_INPUTS: \u0024{{ toJSON(inputs) }}
      VIZE_MATRIX_RUNNER_LABEL: ${label}
      VIZE_MATRIX_RECEIPT_PATH: ${planner ? "\u0024{{ runner.temp }}/matrix16-plan-source-driver.json" : "real-project-results/shard-\u0024{{ matrix.shard }}/qualification-source-driver.json"}
`;
}
function replaceExactly(text: string, before: string, after: string, count: number): string {
  ensure(text.split(before).length - 1 === count, "Driver workflow shape differs");
  return text.replaceAll(before, after);
}
/** Restore the complete original workflow, including every command and gate. */
function verifyWorkflow(
  original: string,
  driver: string,
  project: string,
  reference: string,
): string {
  let restored = replaceExactly(driver, preflightStep, "", 2);
  restored = replaceExactly(restored, finalizeStep, "", 1);
  restored = replaceExactly(restored, uploadStep, "", 1);
  restored = replaceExactly(restored, `    env:\n${envLines(project, reference, true)}`, "", 1);
  restored = replaceExactly(restored, envLines(project, reference, false), "", 1);
  restored = replaceExactly(
    restored,
    `    runs-on: ${label}\n`,
    "    runs-on: blacksmith-32vcpu-ubuntu-2404\n",
    2,
  );
  // Decode the flat folded scalars whose presentation the repository renderer rewraps.
  const content = (text: string) => {
    const lines = text.split("\n");
    const normalized: string[] = [];
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const folded = /^( *)(run-name|run): >-$/.exec(line);
      if (folded == null) {
        if (line.trim() !== "") normalized.push(line);
        continue;
      }
      const prefix = " ".repeat(folded[1].length + 2);
      const body: string[] = [];
      while (lines[index + 1]?.startsWith(prefix)) body.push(lines[++index].slice(prefix.length));
      ensure(
        body.length > 0 && body.every((part) => part !== "" && !part.startsWith(" ")),
        "Unsupported folded workflow scalar",
      );
      normalized.push(`${folded[1]}${folded[2]}: ${body.join(" ")}`);
    }
    return normalized.join("\n");
  };
  ensure(content(restored) === content(original), "Original workflow commands or gates changed");
  return sha256(content(restored));
}
function productHash(revision: string): string {
  const entries = git("ls-tree", "-rz", revision).split("\0").filter(Boolean);
  return sha256(
    entries.filter((entry) => !driverPaths.has(entry.slice(entry.indexOf("\t") + 1))).join("\0"),
  );
}
function capture(local: boolean): {
  binding: Binding;
  sourceWorkflow: string;
  driverWorkflow: string;
} {
  const driver = git("rev-parse", "HEAD").trim();
  const project = process.env.VIZE_MATRIX_EXPECTED_PROJECT ?? process.argv[3] ?? "";
  const reference = process.env.VIZE_MATRIX_REFERENCE_SOURCE ?? process.argv[4] ?? "";
  ensure(approved[project] === reference, "Unapproved project/source tuple");
  try {
    git("cat-file", "-e", `${reference}^{commit}`);
  } catch {
    git("fetch", "--no-tags", "--depth=1", "origin", reference);
  }
  const inputs: unknown = local
    ? defaults(project)
    : JSON.parse(process.env.VIZE_MATRIX_INPUTS ?? "null");
  ensure(
    inputs != null && typeof inputs === "object" && !Array.isArray(inputs),
    "Missing dispatch input tuple",
  );
  const binding: Binding = {
    project,
    reference,
    driver,
    event: local ? driver : (process.env.VIZE_MATRIX_EVENT_SHA ?? ""),
    workflow: local ? driver : (process.env.VIZE_MATRIX_WORKFLOW_SHA ?? ""),
    sourceProductHash: productHash(reference),
    driverProductHash: productHash(driver),
    changedPaths: git("diff", "--name-only", "-z", reference, driver).split("\0").filter(Boolean),
    inputs: inputs as Readonly<Record<string, unknown>>,
  };
  if (!local) {
    ensure(process.env.GITHUB_SHA === driver, "Built-in GITHUB_SHA differs from actual checkout");
    ensure(
      process.env.GITHUB_EVENT_NAME === "workflow_dispatch",
      "Qualification requires an explicit scoped dispatch",
    );
    ensure(
      process.env.VIZE_MATRIX_RUNNER_LABEL === label && process.env.CARGO_BUILD_JOBS === "12",
      "Runner/build capacity differs",
    );
  }
  ensure(
    git("diff", "--name-only", "--ignore-submodules=all", "HEAD").trim() === "" &&
      git("diff", "--cached", "--name-only").trim() === "",
    "Tracked runtime source changed",
  );
  validateBinding(binding);
  return {
    binding,
    sourceWorkflow: git("show", `${reference}:${workflow}`),
    driverWorkflow: git("show", `${driver}:${workflow}`),
  };
}
function controls(binding: Binding, sourceWorkflow: string, driverWorkflow: string) {
  const checks = [
    ["source mismatch", () => validateBinding({ ...binding, reference: "0".repeat(40) })],
    ["event mismatch", () => validateBinding({ ...binding, event: "f".repeat(40) })],
    ["workflow mismatch", () => validateBinding({ ...binding, workflow: "e".repeat(40) })],
    [
      "runtime source mismatch",
      () => validateBinding({ ...binding, driverProductHash: "0".repeat(64) }),
    ],
    [
      "foreign changed path",
      () => validateBinding({ ...binding, changedPaths: [...binding.changedPaths, "Cargo.lock"] }),
    ],
    [
      "disabled semantic gate",
      () =>
        validateBinding({
          ...binding,
          inputs: { ...binding.inputs, typecheck_divergence_mode: "skip" },
        }),
    ],
    [
      "changed build command",
      () =>
        verifyWorkflow(
          sourceWorkflow,
          driverWorkflow.replace(
            "cargo build --profile ci -p vize",
            "cargo build --profile release -p vize",
          ),
          binding.project,
          binding.reference,
        ),
    ],
  ] as const;
  return checks.map(([name, run]) => {
    let refusal = "";
    try {
      run();
    } catch (error) {
      refusal = error instanceof Error ? error.message : String(error);
    }
    ensure(refusal !== "", `Negative control did not refuse: ${name}`);
    return { name, refused: true, reason: refusal };
  });
}
function file(path: string) {
  if (!existsSync(path)) return null;
  const stat = statSync(path);
  ensure(stat.isFile(), `Expected regular evidence file: ${path}`);
  return { path, sizeBytes: stat.size, sha256: sha256(readFileSync(path)) };
}
function sourceInputs(project: string) {
  const registry = JSON.parse(
    readFileSync("tests/_fixtures/vue-ecosystem-fixtures.json", "utf8"),
  ) as {
    projects: {
      id: string;
      fixturePath: string;
      revision: string;
      tsconfig?: string;
      typecheckPerformance?: unknown;
    }[];
  };
  const row = registry.projects.find((row) => row.id === project);
  ensure(row != null, "Pinned project missing from source registry");
  const actualFixtureRevision = existsSync(join(row.fixturePath, ".git"))
    ? git("-C", row.fixturePath, "rev-parse", "HEAD").trim()
    : null;
  ensure(
    actualFixtureRevision == null || actualFixtureRevision === row.revision,
    "Pinned fixture revision differs",
  );
  return {
    registry: file("tests/_fixtures/vue-ecosystem-fixtures.json"),
    project: row,
    actualFixtureRevision,
    lockfiles: [
      "Cargo.lock",
      "pnpm-lock.yaml",
      "package.json",
      "tests/package.json",
      "rust-toolchain.toml",
    ].map(file),
    provider: file("tests/_fixtures/typecheck-providers/vue-language-tools-6371.json"),
  };
}
function outputs(project: string, driver: string) {
  const report = process.env.FIXTURE_REPORT_DIR;
  const paths =
    report == null
      ? []
      : [
          "summary.json",
          `${project}-typecheck-dependencies.json`,
          `${project}-typecheck-divergence.json`,
          ...(project === "vuetify" ? ["vuetify@docs-typecheck-divergence.json"] : []),
        ].map((name) => join(report, name));
  for (const path of paths.filter(existsSync)) {
    const payload = JSON.parse(readFileSync(path, "utf8")) as { evidence?: { commitSha?: string } };
    ensure(payload.evidence?.commitSha === driver, `Output source/driver mismatch: ${path}`);
  }
  const cli = file("target/ci/vize");
  return {
    driverCheckoutRevision: driver,
    imageClaim:
      cli == null
        ? null
        : "actual artifact from the original build command at the equivalent driver checkout",
    cli,
    lspBuildReceipt: file("target/ci/vize.differential-build.json"),
    corsa: file("node_modules/@typescript/typescript-linux-x64/lib/tsc"),
    typescriptPeer: file("tests/node_modules/typescript/package.json"),
    reports: paths.map(file),
  };
}
const phase = process.argv[2];
ensure(
  phase === "controls" || phase === "preflight" || phase === "finalize",
  "Expected controls, preflight or finalize",
);
const destination = process.env.VIZE_MATRIX_RECEIPT_PATH;
try {
  const { binding, sourceWorkflow, driverWorkflow } = capture(phase === "controls");
  const restoredWorkflowSha256 = verifyWorkflow(
    sourceWorkflow,
    driverWorkflow,
    binding.project,
    binding.reference,
  );
  const negativeControls = controls(binding, sourceWorkflow, driverWorkflow);
  const receipt = {
    schema: "vize.scopedMatrixSourceDriver",
    version: 1,
    phase,
    binding,
    productSourceEquivalent: true,
    originalWorkflowPreserved: true,
    sourceWorkflowSha256: sha256(sourceWorkflow),
    driverWorkflowSha256: sha256(driverWorkflow),
    restoredWorkflowSha256,
    negativeControls,
    inputs: sourceInputs(binding.project),
    run: {
      id: process.env.GITHUB_RUN_ID ?? null,
      attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
      runner: process.env.RUNNER_NAME ?? null,
      label: phase === "controls" ? null : process.env.VIZE_MATRIX_RUNNER_LABEL,
      logicalCpuCount: cpus().length,
      availableParallelism: availableParallelism(),
      cargoBuildJobs: process.env.CARGO_BUILD_JOBS ?? null,
    },
    ...(phase === "finalize" ? { outputs: outputs(binding.project, binding.driver) } : {}),
  };
  if (destination != null) {
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, `${JSON.stringify(receipt, null, 2)}\n`);
  }
  console.log(
    JSON.stringify({
      phase,
      source: binding.reference,
      driver: binding.driver,
      productSourceSha256: binding.sourceProductHash,
      originalWorkflowPreserved: true,
      negativeControls: negativeControls.length,
      receipt: destination ?? null,
    }),
  );
} catch (error) {
  if (destination != null) {
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(
      destination,
      `${JSON.stringify({ schema: "vize.scopedMatrixSourceDriverFailure", phase, error: error instanceof Error ? error.message : String(error) }, null, 2)}\n`,
    );
  }
  throw error;
}
