import { copyFileSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cargoMessages, retainRlibs, selectArtifacts } from "./artifacts.ts";
import { assertOutside, donor, git, plain, run, type Custody } from "./custody.ts";
import { here, plan, requireReviewed, verifyDocumentation } from "./protocol.ts";
import { prepareEvidenceDirectory } from "./evidence-directory.ts";
import { sourceState } from "./source-state.ts";
import { runWitnesses } from "./witnesses.ts";
import { retainNativeLinkInputs } from "./linked.ts";
import { retainInputs } from "./retention.ts";
import { array, equal, invariant, record, sha, text, utf8, writeJson } from "./values.ts";
function packageArgs(specification: Record<string, unknown>): string[] {
  return [
    ...array(specification.packages, "packages").flatMap((value) => ["-p", text(value, "package")]),
    "--features",
    array(specification.features, "features")
      .map((value) => text(value, "feature"))
      .join(","),
  ];
}
async function execute(
  sourceArg: string,
  evidenceArg: string,
  donorArg: string,
  driverArg: string,
): Promise<void> {
  const selected = plan();
  requireReviewed(selected.reviewed);
  invariant(
    process.env.GITHUB_ACTIONS === "true" &&
      process.env.GITHUB_EVENT_NAME === "push" &&
      process.env.GITHUB_REF === "refs/heads/ci/checkjs-source-qualification-20261203" &&
      process.version === "v24.14.0" &&
      process.platform === "linux" &&
      process.arch === "x64",
    "Exact hosted, reviewed branch-scoped Linux/Node lane",
  );
  const source = realpathSync(sourceArg),
    driver = realpathSync(driverArg),
    artifacts = resolve(evidenceArg);
  assertOutside(source, artifacts);
  assertOutside(driver, artifacts);
  const deadline = Number(process.env.NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
  prepareEvidenceDirectory(
    artifacts,
    join(dirname(artifacts), "original-js-context-budget"),
    deadline,
  );
  const context = await donor(realpathSync(donorArg), selected.donor);
  const supervisor = record(selected.donor.supervisor, "qualified GNU timeout identity");
  const supervisorPath = text(supervisor.path, "supervisor path");
  copyFileSync(supervisorPath, join(artifacts, "gnu-timeout"));
  invariant(
    sha(plain(supervisorPath)) === supervisor.sha256,
    "Exact qualified GNU timeout bytes before any payload",
  );
  writeJson(join(artifacts, "protocol.json"), selected.raw);
  writeJson(join(artifacts, "qualified-helper-provenance.json"), selected.donor);
  const target = join(dirname(artifacts), basename(artifacts) + "-target");
  assertOutside(source, target);
  invariant(!existsSync(target), "Independently fresh target");
  mkdirSync(target);
  context.env.CARGO_TARGET_DIR = target;
  let failure: unknown,
    complete = false,
    poststate = false;
  try {
    const supervisorVersion = run(
      context,
      supervisorPath,
      ["--version"],
      source,
      join(artifacts, "supervisor-version"),
    );
    invariant(
      sha(supervisorVersion.stdout) === supervisor.versionSha256,
      "Exact qualified GNU timeout version",
    );
    writeJson(join(artifacts, "supervisor-identity.json"), supervisor);
    invariant(
      sourceState(context, source, artifacts, "before", selected.raw),
      "Exact clean source before work",
    );
    equal(
      git(context, driver, ["rev-parse", "HEAD"], join(artifacts, "driver-head")).trim(),
      process.env.JS_CONTEXT_DRIVER_SHA,
      "Reviewed exact driver head",
    );
    equal(
      git(
        context,
        driver,
        ["status", "--porcelain=v1", "--untracked-files=all"],
        join(artifacts, "driver-status"),
      ),
      "",
      "Complete clean driver status",
    );
    equal(
      git(context, donorArg, ["rev-parse", "HEAD", "HEAD^{tree}"], join(artifacts, "donor-head"))
        .trim()
        .split("\n"),
      [selected.donor.head, selected.donor.tree],
      "Exact qualified donor source/tree",
    );
    equal(
      git(
        context,
        donorArg,
        ["status", "--porcelain=v1", "--untracked-files=all"],
        join(artifacts, "donor-status"),
      ),
      "",
      "Donor unmodified",
    );
    retainInputs(source, driver, context.donorRoot, artifacts, selected.raw);
    for (const raw of array(selected.raw.sourcePaths, "source paths")) {
      const row = record(raw, "source row"),
        path = text(row.file, "source file");
      invariant(sha(plain(join(source, path))) === row.sha256, `Frozen source bytes ${path}`);
    }
    verifyDocumentation(source, selected.cases);
    const inverse = record(selected.raw.inverse, "inverse");
    const inverseBytes = run(
      context,
      "git",
      array(inverse.argv, "inverse argv").map((value) => text(value, "arg")),
      source,
      join(artifacts, "inverse"),
    ).stdout;
    invariant(sha(inverseBytes) === inverse.sha256, "Exact canonical inverse bytes");
    const patch = join(artifacts, "inverse.patch");
    writeFileSync(patch, inverseBytes, { flag: "wx" });
    const inverseContext: Custody = {
      ...context,
      env: { ...context.env, GIT_INDEX_FILE: join(artifacts, "inverse.index") },
    };
    git(inverseContext, source, ["read-tree", "HEAD"], join(artifacts, "inverse-read"));
    git(
      inverseContext,
      source,
      ["apply", "--cached", "--binary", patch],
      join(artifacts, "inverse-apply"),
    );
    equal(
      git(inverseContext, source, ["write-tree"], join(artifacts, "inverse-tree")).trim(),
      inverse.tree,
      "Inverse reconstructs exact owning base",
    );
    const tooling = join(artifacts, "tooling");
    mkdirSync(tooling);
    const toolingPins = record(selected.raw.tooling, "tooling pins");
    for (const name of ["package.json", "package-lock.json"]) {
      const bytes = plain(join(here, "tooling", name));
      invariant(sha(bytes) === toolingPins[name], "Frozen tooling input");
      writeFileSync(join(tooling, name), bytes, { flag: "wx" });
    }
    const npm = join(dirname(process.execPath), "npm");
    equal(
      utf8(run(context, npm, ["--version"], tooling, join(artifacts, "npm-version")).stdout).trim(),
      "11.9.0",
      "Pinned Node-distributed npm",
    );
    run(
      context,
      npm,
      [
        "ci",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--registry=https://registry.npmjs.org",
      ],
      tooling,
      join(artifacts, "tooling-install"),
    );
    for (const [name, version] of [
      ["typescript", "6.0.3"],
      ["@types/node", "25.9.2"],
    ]) {
      invariant(name !== undefined && version !== undefined, "Tool package pin");
      const installed = record(
        JSON.parse(utf8(plain(join(tooling, "node_modules", name, "package.json")))),
        "installed tooling",
      );
      equal(installed.version, version, "Exact installed tooling version");
    }
    run(
      context,
      process.execPath,
      [
        join(tooling, "node_modules/typescript/bin/tsc"),
        "--project",
        join(here, "tsconfig.json"),
        "--typeRoots",
        join(tooling, "node_modules/@types"),
      ],
      driver,
      join(artifacts, "strict-typescript"),
    );
    const controlsRaw = run(
      context,
      process.execPath,
      ["--test", "--test-reporter=tap", join(here, "controls.test.ts")],
      driver,
      join(artifacts, "driver-controls"),
    );
    for (const line of ["# tests 15", "# pass 15", "# fail 0", "# skipped 0", "# cancelled 0"])
      invariant(
        utf8(controlsRaw.stdout).split("\n").includes(line),
        "Exact fifteen driver controls",
      );
    const identity = utf8(
      run(context, "rustc", ["--version", "--verbose"], source, join(artifacts, "rustc-version"))
        .stdout,
    );
    invariant(
      identity.startsWith("rustc 1.100.0 ") &&
        identity.split("\n").includes("host: x86_64-unknown-linux-gnu"),
      "Actual pinned Linux x64 Rust compiler",
    );
    run(context, "cargo", ["--version", "--verbose"], source, join(artifacts, "cargo-version"));
    // Exact qualified three Linux process/group controls; no whole-donor-campaign credit.
    const controls = join(artifacts, "linux-budget-controls");
    const controlContext = {
      ...context,
      env: {
        ...context.env,
        NATIVE_SCRIPT_BUDGET_CONTROLS_DIRECTORY: controls,
        NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS: String(context.deadline / 1000),
      },
    };
    const budgetRaw = run(
      controlContext,
      process.execPath,
      ["--test", "--test-reporter=tap", join(context.donorRoot, "budget.test.ts")],
      source,
      join(artifacts, "budget-controls"),
    );
    const budgetText = utf8(budgetRaw.stdout);
    for (const line of ["# tests 3", "# pass 3", "# fail 0", "# skipped 0", "# cancelled 0"])
      invariant(budgetText.split("\n").includes(line), "Exact three original Linux control counts");
    const args = packageArgs(selected.raw),
      profile = ["--locked", "--profile", "ci", ...args];
    run(
      context,
      "cargo",
      ["clippy", ...profile, "--keep-going", "--lib", "--tests", "--", "-Dwarnings"],
      source,
      join(artifacts, "strict-clippy"),
    );
    const rawBuild = run(
      context,
      "cargo",
      ["build", ...profile, "--lib", "--message-format=json"],
      source,
      join(artifacts, "rlib-build"),
    );
    const ownerMap = record(selected.raw.externCrates, "extern owners");
    const allBuildArtifacts = cargoMessages(rawBuild.stdout);
    const libraries = selectArtifacts(allBuildArtifacts, source, target, ownerMap, false);
    const libraryCopies = join(artifacts, "actual-rlibs");
    mkdirSync(libraryCopies);
    const retained = retainRlibs(libraries, libraryCopies, allBuildArtifacts);
    writeJson(join(artifacts, "rlib-receipt.json"), retained.records);
    const nativeInputs = retainNativeLinkInputs(
      rawBuild.stdout,
      target,
      join(artifacts, "native-link-inputs"),
    );
    runWitnesses(
      context,
      source,
      artifacts,
      target,
      ownerMap,
      profile,
      retained,
      nativeInputs,
      selected,
    );
    complete = true;
  } catch (error: unknown) {
    failure = error;
  } finally {
    try {
      poststate = sourceState(context, source, artifacts, "after", selected.raw);
    } catch (error: unknown) {
      writeJson(join(artifacts, "poststate-retention-failure.json"), {
        error: error instanceof Error ? error.message : String(error),
      });
      if (failure === undefined) failure = error;
    }
  }
  if (failure !== undefined || !complete || !poststate) {
    writeJson(join(artifacts, "failure.json"), {
      accepted: false,
      originalFailure: failure instanceof Error ? failure.stack : String(failure),
      complete,
      poststate,
      rawRetained: true,
    });
    throw failure ?? new Error("Mandatory complete clean poststate absent");
  }
  writeJson(join(artifacts, "result.json"), {
    accepted: true,
    source: selected.source,
    runtime: 27,
    positive: 7,
    positiveExecutions: 7,
    negative: 7,
    poststate,
    nativeFacts: false,
    checkJsPolicy: false,
    canonActivation: false,
    performanceEvidence: false,
  });
}
export async function main(argv: readonly string[]): Promise<void> {
  if (argv.length === 1 && argv[0] === "--verify-plan-only") {
    const selected = plan();
    console.log(
      JSON.stringify({
        verified: true,
        reviewed: selected.reviewed,
        runtime: 27,
        positive: 7,
        positiveExecutions: 7,
        negative: 7,
        rustExecuted: false,
      }),
    );
    return;
  }
  if (argv.length === 1 && argv[0] === "--admit") {
    requireReviewed(plan().reviewed);
    return;
  }
  if (argv.length === 1 && argv[0] === "--run") {
    const workspace = process.env.GITHUB_WORKSPACE,
      temp = process.env.RUNNER_TEMP;
    invariant(
      workspace !== undefined && temp !== undefined,
      "Actual hosted fixed workspace/temp roots",
    );
    await execute(
      join(workspace, "source"),
      join(temp, "original-js-context-correctness"),
      join(workspace, "qualified-budget"),
      join(workspace, "driver"),
    );
    return;
  }
  const [source, evidence, donorRoot, driver] = argv;
  invariant(
    argv.length === 4 &&
      source !== undefined &&
      evidence !== undefined &&
      donorRoot !== undefined &&
      driver !== undefined,
    "source evidence donor driver",
  );
  await execute(source, evidence, donorRoot, driver);
}
const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url)
  await main(process.argv.slice(2));
