/** CI-only driver custody; the built image retains its true driver revision. */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, cpus, homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

const workflow = ".github/workflows/real-project-matrix.yml";
const helper = "tools/ci/qualification/matrix-source-driver.ts";
const driverPaths = new Set([
  workflow,
  "tools/config/pkl/parts/real-project-matrix/plan-projects.pkl",
  "tools/config/pkl/parts/real-project-matrix/real-project-matrix.pkl",
  helper,
]);
const approved: Readonly<Record<string, string>> = {
  hoppscotch: "32c4c0abd94820ec4b8c644b7fb55d06cb9008e4",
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
const jsonResolutionStep = `      - name: Capture authored JSON resolution without changing project inputs
        if: \u0024{{ !cancelled() }}
        run: node tools/ci/qualification/matrix-source-driver.ts json-resolution
`;
const aliasTestsStep = `      - name: Check authored control alias precedence and fallbacks
        run: node tools/ci/qualification/matrix-source-driver.ts alias-tests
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
      VIZE_MATRIX_RECEIPT_PATH: ${planner ? "qualification-results/matrix16-plan-source-driver.json" : "real-project-results/shard-\u0024{{ matrix.shard }}/qualification-source-driver.json"}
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
  restored = replaceExactly(restored, jsonResolutionStep, "", 1);
  restored = replaceExactly(restored, aliasTestsStep, "", 1);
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
    authoredJsonResolution:
      report == null ? null : file(join(report, "authored-json-resolution/receipt.json")),
    aliasControls: report == null ? null : file(join(report, "authored-control-alias-tests.json")),
  };
}
function checkControlAliases(binding: Binding): void {
  ensure(binding.project === "hoppscotch", "Alias controls require the pinned Hoppscotch tuple");
  const report = process.env.FIXTURE_REPORT_DIR;
  ensure(report != null, "Alias control report directory is missing");
  mkdirSync(report, { recursive: true });
  const cases = [
    {
      name: "control-alias",
      filter: "batch::virtual_project::tsconfig_gen::control_alias::tests",
      passed: 8,
    },
    {
      name: "nested-helper",
      filter:
        "batch::virtual_project::tsconfig_gen::remap::tests::nested_config_rebasing_keeps_helper_aliases_private_and_authored_aliases_first",
      passed: 1,
    },
  ];
  const observations: unknown[] = [];
  for (const control of cases) {
    const args = [
      "test",
      "--locked",
      "--profile",
      "ci",
      "-p",
      "vize_canon",
      "--lib",
      control.filter,
      "--",
      "--nocapture",
      "--test-threads=1",
    ];
    const result = spawnSync("cargo", args, {
      cwd: process.cwd(),
      env: process.env,
      encoding: "utf8",
      timeout: 900_000,
      maxBuffer: 256 * 1024 * 1024,
    });
    writeFileSync(join(report, `authored-${control.name}-tests.stdout.log`), result.stdout ?? "");
    writeFileSync(join(report, `authored-${control.name}-tests.stderr.log`), result.stderr ?? "");
    observations.push({
      name: control.name,
      command: ["cargo", ...args],
      cwd: process.cwd(),
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      stdoutSha256: sha256(result.stdout ?? ""),
      stderrSha256: sha256(result.stderr ?? ""),
    });
    writeFileSync(
      join(report, "authored-control-alias-tests.json"),
      `${JSON.stringify(
        {
          schema: "vize.authoredControlAliasTests",
          binding,
          observations,
        },
        null,
        2,
      )}\n`,
    );
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    ensure(
      result.error == null && result.signal == null && result.status === 0,
      "Native alias controls failed",
    );
    ensure(
      (result.stdout ?? "").includes(`${control.passed} passed; 0 failed`),
      "Native alias control inventory changed or did not execute",
    );
  }
}
/** Read existing Canon artifacts; never redirect, rebuild or rewrite the checked program. */
function captureJsonResolution(binding: Binding): void {
  ensure(binding.project === "hoppscotch", "JSON trace is scoped to the pinned Hoppscotch input");
  const report = process.env.FIXTURE_REPORT_DIR;
  ensure(report != null, "JSON trace report directory is missing");
  const destination = join(report, "authored-json-resolution");
  mkdirSync(destination, { recursive: true });
  const fixture = resolve("tests/_fixtures/_git/hoppscotch");
  const authoredFooter = join(fixture, "packages/hoppscotch-common/src/components/app/Footer.vue");
  const authoredManifest = join(fixture, "packages/hoppscotch-common/package.json");
  ensure(
    existsSync(authoredFooter) && existsSync(authoredManifest),
    "Authored JSON controls missing",
  );
  const snapshot = (path: string, name: string) => {
    const bytes = readFileSync(path);
    const copy = join(destination, name);
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, bytes);
    return {
      path,
      physicalPath: realpathSync(path),
      sizeBytes: bytes.length,
      sha256: sha256(bytes),
      copy,
    };
  };
  const authored = {
    footer: snapshot(authoredFooter, "authored/Footer.vue"),
    manifest: snapshot(authoredManifest, "authored/package.json"),
    tsconfig: snapshot(
      join(fixture, "packages/hoppscotch-common/tsconfig.json"),
      "authored/tsconfig.json",
    ),
    importLines: readFileSync(authoredFooter, "utf8")
      .split(/\r?\n/)
      .filter((line) => line.includes("package.json")),
  };
  // This is the Linux dirs::cache_dir route used by the unchanged CLI. An explicit
  // existing cache override is observed, never introduced by this diagnostic.
  const configured = process.env.VIZE_CANON_CACHE_ROOT;
  const cache =
    configured != null && configured !== ""
      ? resolve(configured)
      : join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "vize");
  ensure(isAbsolute(cache) && existsSync(cache), "Unchanged CLI cache was not found");
  const footers: string[] = [];
  let visited = 0;
  function walk(directory: string, depth: number): void {
    ensure(depth <= 20, "JSON trace cache traversal exceeded its depth bound");
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      ensure(++visited <= 250_000, "JSON trace cache traversal exceeded its entry bound");
      const path = join(directory, entry.name);
      // Installed package links are source authority, not owned cache directories.
      if (entry.isDirectory() && entry.name !== "node_modules") walk(path, depth + 1);
      if (entry.isFile() && entry.name === "Footer.vue.ts") footers.push(path);
    }
  }
  walk(cache, 0);
  ensure(
    footers.length > 0 && footers.length <= 8,
    "Expected a bounded set of actual Footer mirrors",
  );
  const native = resolve("node_modules/@typescript/typescript-linux-x64/lib/tsc");
  const nativeIdentity = file(native);
  ensure(nativeIdentity != null, "Pinned native checker is missing");
  const captures = footers.sort().map((footer, index) => {
    const prefix = `mirror-${index}`;
    let root = dirname(footer);
    // The materialized project has an owner-keyed root immediately under projects.
    while (basename(dirname(root)) !== "projects" && root !== dirname(root)) root = dirname(root);
    ensure(basename(dirname(root)) === "projects", "Footer is outside a minted Canon namespace");
    // The generated config stays beside the mirrored governing source config,
    // which can be below an expanded workspace's namespace root.
    let configDirectory = dirname(footer);
    while (!existsSync(join(configDirectory, "tsconfig.json")) && configDirectory !== root) {
      configDirectory = dirname(configDirectory);
    }
    const config = join(configDirectory, "tsconfig.json");
    ensure(existsSync(config), "Footer mirror has no generated project configuration");
    const beforeConfig = snapshot(config, `${prefix}/tsconfig.json`);
    const beforeFooter = snapshot(footer, `${prefix}/Footer.vue.ts`);
    const generatedImports = readFileSync(footer, "utf8")
      .split(/\r?\n/)
      .filter((line) => line.includes("package.json"));
    const optionsConfig = join(configDirectory, "tsconfig.options.json");
    const generatedOptions = existsSync(optionsConfig)
      ? snapshot(optionsConfig, `${prefix}/tsconfig.options.json`)
      : null;
    const rootManifest = join(root, "package.json");
    const manifest = existsSync(rootManifest)
      ? snapshot(rootManifest, `${prefix}/root-package.json`)
      : null;
    const args = [
      "--project",
      config,
      "--traceResolution",
      "--listFilesOnly",
      "--noEmit",
      "--pretty",
      "false",
    ];
    const trace = spawnSync(native, args, {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 180_000,
      maxBuffer: 256 * 1024 * 1024,
    });
    const stdout = trace.stdout ?? "";
    const stderr = trace.stderr ?? "";
    writeFileSync(join(destination, `${prefix}/resolution.stdout.log`), stdout);
    writeFileSync(join(destination, `${prefix}/resolution.stderr.log`), stderr);
    ensure(
      trace.error == null && trace.signal == null,
      `Native JSON trace did not complete: ${String(trace.error)}`,
    );
    ensure(Number.isInteger(trace.status), "Native JSON trace has no actual exit status");
    const blocks = stdout
      .split(/(?========= Resolving module )/)
      .filter(
        (block) => block.split(/\r?\n/, 1)[0].includes(footer) && block.includes("package.json"),
      );
    const paths = [
      ...new Set(
        blocks.flatMap((block) =>
          [...block.matchAll(/was successfully resolved to '([^']+)'/g)]
            .map((match) => match[1])
            .filter((path) => path.endsWith(".json")),
        ),
      ),
    ];
    ensure(
      blocks.length > 0 && paths.length > 0,
      "Native trace did not identify Footer JSON resolution",
    );
    const resolved = paths.map((path, resolvedIndex) =>
      snapshot(path, `${prefix}/resolved-${resolvedIndex}.json`),
    );
    // Tracing must leave the already checked generated program byte-identical.
    ensure(
      sha256(readFileSync(config)) === beforeConfig.sha256 &&
        sha256(readFileSync(footer)) === beforeFooter.sha256,
      "Native JSON trace changed materialized project inputs",
    );
    return {
      root,
      relativeFooter: relative(root, footer),
      config: beforeConfig,
      footer: beforeFooter,
      generatedImports,
      generatedOptions,
      rootManifest: manifest,
      trace: {
        executable: native,
        args,
        cwd: process.cwd(),
        status: trace.status,
        compilationAccepted: false,
        role: "resolution observation only; actual checker status retained; original semantic gates remain authoritative",
        stdoutSha256: sha256(stdout),
        stderrSha256: sha256(stderr),
        blocks,
      },
      resolved,
    };
  });
  writeFileSync(
    join(destination, "receipt.json"),
    `${JSON.stringify(
      {
        schema: "vize.authoredJsonResolution",
        version: 1,
        binding,
        cache,
        cacheOverride: configured ?? null,
        visited,
        native: nativeIdentity,
        authored,
        captures,
        scope:
          "read existing default-cache inputs after the original core-tools command; additional native resolution trace only",
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      phase: "json-resolution",
      mirrors: captures.length,
      receipt: join(destination, "receipt.json"),
    }),
  );
}
const phase = process.argv[2];
ensure(
  phase === "controls" ||
    phase === "preflight" ||
    phase === "finalize" ||
    phase === "json-resolution" ||
    phase === "alias-tests",
  "Expected controls, preflight, finalize, json-resolution or alias-tests",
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
  if (phase === "alias-tests") {
    checkControlAliases(binding);
    process.exit(0);
  }
  if (phase === "json-resolution") {
    captureJsonResolution(binding);
    process.exit(0);
  }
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
