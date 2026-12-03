/** Frozen, fail-first correctness only. Plan/controls never run Cargo locally. */
import { spawnSync } from "node:child_process";
import {
  closeSync,
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { availableParallelism, cpus, release, totalmem } from "node:os";
import { fixtures } from "./fixtures.ts";
import { sourceWorldFixtureBytes } from "./source-world-fixtures.ts";
import {
  expectedNativeSourceCounts,
  expectedSourceWorldCounts,
  validateSourceCheckpoints,
  validateSourceCustody,
  validateSourceWorlds,
} from "./source-world-evidence.ts";
import { budget, budgetControlTests, validateSupervision } from "./budget.ts";
import {
  array,
  buildArtifact,
  buildArgv,
  buildFeatures,
  commands,
  creusotPin,
  diffArgv,
  equal,
  featureMetadataArgv,
  invariant,
  json,
  locks,
  metadataCommands,
  metadataContexts,
  natural,
  patchSha256,
  record,
  requireExit,
  requireFullObservationEquality,
  sha,
  source,
  string,
  utf8,
  validateHarness,
  validateMetadata,
  validateObservation,
} from "./evidence.ts";
import type { Lane, MetadataCounts } from "./evidence.ts";
const here = dirname(fileURLToPath(import.meta.url));
const example = "native_script_facts_observer";
const overlayRelative = `crates/vize_atelier_sfc/examples/${example}.rs`;
const overlayModuleDirectory = `crates/vize_atelier_sfc/examples/${example}`;
const overlays = [overlayRelative, `${overlayModuleDirectory}/source_world_adapter.rs`, `${overlayModuleDirectory}/source_world_common.rs`];
const driverFiles = [
  "runner.ts","evidence.ts","evidence.test.ts","fixtures.ts","observer.rs","protocol.json","budget.ts","budget.test.ts","budget-fixture.ts",
  "source-world-fixtures.ts","source-world-evidence.ts","source-world-tests.ts","source-world-common.rs","source-world-baseline.rs","source-world-candidate.rs",
];
const fixtureBytes = Buffer.from(JSON.stringify(fixtures));
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
function plain(path: string): Buffer {
  const stat = lstatSync(path);
  invariant(stat.isFile() && !stat.isSymbolicLink(), `not a physical regular file: ${path}`);
  return readFileSync(path);
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}
export function childEnvironment(
  ambient: NodeJS.ProcessEnv,
  target?: string,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "TMP",
    "TEMP",
    "CARGO_HOME",
    "RUSTUP_HOME",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
  ]) {
    const value = ambient[key];
    if (value !== undefined) result[key] = value;
  }
  invariant(
    result.HOME !== undefined && result.HOME.length > 0,
    "HOME must remain available to the native toolchain",
  );
  Object.assign(result, {
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_TERM_COLOR: "never",
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "2",
    RUST_MIN_STACK: "16777216",
    GIT_TERMINAL_PROMPT: "0",
  });
  if (target !== undefined) result.CARGO_TARGET_DIR = target;
  return result;
}
function run(
  executable: string,
  argv: readonly string[],
  cwd: string,
  directory: string,
  env: Record<string, string>,
): Buffer {
  mkdirSync(directory);
  writeJson(join(directory, "invocation.json"), {
    executable,
    argv,
    cwd,
    environmentKeys: Object.keys(env).sort(),
    fixedEnvironment: {
      RUSTUP_TOOLCHAIN: env.RUSTUP_TOOLCHAIN,
      CARGO_TARGET_DIR: env.CARGO_TARGET_DIR ?? null,
      CARGO_INCREMENTAL: env.CARGO_INCREMENTAL,
      CARGO_BUILD_JOBS: env.CARGO_BUILD_JOBS,
    },
    startedAt: new Date().toISOString(),
    pidIntent: { parentPid: process.pid, helperPid: null, supervisorPid: null },
  });
  const outPath = join(directory, "stdout.raw"),
    errPath = join(directory, "stderr.raw");
  const out = openSync(outPath, "wx"),
    err = openSync(errPath, "wx");
  let status: { exitCode: number | null; signal: string | null; spawnError: string | null };
  try {
    const deadline = Number(process.env.NATIVE_SCRIPT_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
    invariant(
      Number.isSafeInteger(deadline) && deadline > 0,
      "missing first-step shared work deadline",
    );
    const child = spawnSync(
      process.execPath,
      [join(here, "budget.ts"), directory, String(deadline), executable, ...argv],
      { cwd, env, stdio: ["ignore", out, err] },
    );
    status = {
      exitCode: child.status,
      signal: child.signal,
      spawnError: child.error?.message ?? null,
    };
  } catch (error) {
    status = { exitCode: null, signal: null, spawnError: errorMessage(error) };
  } finally {
    closeSync(out);
    closeSync(err);
  }
  // Raw file descriptors and status are durable before any decoding or assertion.
  writeJson(join(directory, "status.json"), { ...status, finishedAt: new Date().toISOString() });
  const stdout = plain(outPath),
    stderr = plain(errPath);
  writeJson(join(directory, "streams.json"), {
    stdoutBytes: stdout.length,
    stdoutSha256: sha(stdout),
    stderrBytes: stderr.length,
    stderrSha256: sha(stderr),
  });
  requireExit(status);
  validateSupervision(json(plain(join(directory, "supervisor-status.json"))));
  return stdout;
}
function git(cwd: string, argv: readonly string[], directory: string): Buffer {
  return run("git", argv, cwd, directory, childEnvironment(process.env));
}
function gitText(cwd: string, argv: readonly string[], directory: string): string {
  return utf8(git(cwd, argv, directory)).trim();
}
function driverCopy(directory: string): void {
  mkdirSync(directory);
  const records: { name: string; sha256: string }[] = [];
  for (const name of driverFiles) {
    const bytes = plain(join(here, name));
    writeFileSync(join(directory, name), bytes, { flag: "wx" });
    records.push({ name, sha256: sha(bytes) });
  }
  writeJson(join(directory, "receipt.json"), {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    host: {
      declaredRunner: process.env.NATIVE_SCRIPT_RUNNER_LABEL ?? null,
      availableParallelism: availableParallelism(),
      logicalCpus: cpus().length,
      processorModels: [...new Set(cpus().map((cpu) => cpu.model))],
      release: release(),
      totalMemoryBytes: totalmem(),
    },
    files: records,
  });
}
export function verifyPlan(): Record<string, unknown> {
  const protocol = record(json(plain(join(here, "protocol.json"))), "protocol");
  invariant(
    protocol.schema === "vize.native-script-facts-protocol.v1" &&
      protocol.scope === "bounded correctness only" &&
      protocol.closureEvidence === false &&
      protocol.performanceEvidence === false,
    "unsupported scope/closure/performance claim",
  );
  equal(protocol.source, source, "frozen source refs/trees changed");
  equal(protocol.budget, budget, "frozen shared work/archive budget changed");
  equal(
    protocol.budgetControlTests,
    budgetControlTests,
    "frozen actual process-group controls changed",
  );
  invariant(protocol.patchSha256 === patchSha256, "frozen source diff changed");
  equal(protocol.diffArgv, diffArgv, "canonical full diff command changed");
  equal(protocol.locks, locks, "four owning lock pins changed");
  equal(protocol.creusot, creusotPin, "owning Creusot source/wrapper pin changed");
  equal(protocol.metadataContexts, metadataContexts, "four full resolver contexts/counts changed");
  equal(protocol.metadataCommands, metadataCommands(), "full locked metadata argv changed");
  equal(
    protocol.runtime,
    {
      node: "24.14.0",
      rust: "1.100.0",
      profile: "ci",
      host: "linux-x64",
      runnerLabel: "ubuntu-24.04",
      cargoBuildJobs: 2,
      independentFreshTargets: true,
    },
    "frozen qualification runtime changed",
  );
  equal(
    protocol.compileOptions,
    {
      filenamePattern: "/native-script-facts/{fixture-name}.vue",
      sourceMap: true,
      comparison: "complete serialized SFC result and full original syntax/fact/cache byte stream",
    },
    "complete compile/position observation options changed",
  );
  invariant(
    protocol.fixtureCount === 48 && protocol.fixtureSha256 === sha(fixtureBytes),
    "frozen fixture bytes/count changed",
  );
  invariant(
    protocol.observerSha256 === sha(plain(join(here, "observer.rs"))),
    "common native observer bytes changed",
  );
  equal(
    protocol.outcomes,
    { complete: 40, syntax: 4, external: 2, container: 2 },
    "frozen outcome partition changed",
  );
  equal(
    protocol.witnesses,
    {
      baselineTests: 59,
      candidateTests: 116,
      observationCasesPerLane: 48,
      cacheGroupsPerLane: 8,
      cacheFullSnapshotsPerLane: 23,
      fullMetadataContextsPerLane: 4,
      publicTypeWorldsPerLane: 8,
      publicTypeLookupsPerLane: 64,
      publicTypeImportLookupsPerLane: 32,
      publicTypePropertyResultsPerLane: 64,
      publicTypeEventResultsPerLane: 24,
      originalSourceWorldsPerLane: 8,
      originalSourceWorldCheckpointsPerLane: 168,
      originalSourceWorldCounts: expectedSourceWorldCounts,
      candidateActualOriginalOwners: expectedNativeSourceCounts,
    },
    "frozen positive counts changed",
  );
  invariant(
    protocol.typeWorldScope ===
      "opt-in retained original module snapshots and native structural queries; mutable public string APIs remain compatibility",
    "native type-world scope changed",
  );
  equal(
    protocol.commands,
    { baseline: commands("baseline"), candidate: commands("candidate") },
    "frozen argv/test identities changed",
  );
  equal(
    protocol.buildArgv,
    {baseline:buildArgv("baseline"),candidate:buildArgv("candidate")},
    "frozen native build command changed",
  );
  equal(protocol.featureMetadataArgv,{baseline:featureMetadataArgv("baseline"),candidate:featureMetadataArgv("candidate")},"full owning selected feature graphs changed");
  equal(protocol.sourceWorld,{
    fixtureSha256:sha(sourceWorldFixtureBytes),
    schema:"vize.original-type-source-custody.v1",
    root:"/tmp/native-type-snapshot-reference",
    comparison:"all eight entire ordered module/lookup/property/event packets; separate actual ownership and cache custody",
    commonSha256:sha(plain(join(here,"source-world-common.rs"))),
    adapters:{baseline:sha(plain(join(here,"source-world-baseline.rs"))),candidate:sha(plain(join(here,"source-world-candidate.rs")))},
    buildFeatures:{baseline:buildFeatures("baseline"),candidate:buildFeatures("candidate")},
    nativeFileUnitCheckerAuthorityGranted:false,
    oldStringApiIndependentGrammar:true,
  },"frozen original-source comparison/witness/adapter contract changed");
  return protocol;
}
function outside(parent: string, leaf: string): string {
  invariant(/^[a-z0-9-]+$/.test(leaf), "unsafe artifact directory name");
  return join(realpathSync(parent), leaf);
}
function verifySource(
  lane: Lane,
  root: string,
  artifact: string,
  suffix: string,
  overlayAllowed: boolean,
): void {
  const head = gitText(root, ["rev-parse", "HEAD"], join(artifact, `source-${suffix}-head`));
  const tree = gitText(root, ["rev-parse", "HEAD^{tree}"], join(artifact, `source-${suffix}-tree`));
  invariant(
    head === source[lane].head && tree === source[lane].tree,
    "physical source HEAD/tree differs from frozen source",
  );
  invariant(
    git(root, ["diff", "--exit-code", "HEAD", "--"], join(artifact, `source-${suffix}-tracked`))
      .length === 0,
    "tracked source bytes changed",
  );
  const untracked = utf8(
    git(
      root,
      ["ls-files", "--others", "--exclude-standard", "-z"],
      join(artifact, `source-${suffix}-untracked`),
    ),
  )
    .split("\0")
    .filter((name) => name.length > 0);
  equal(untracked, overlayAllowed ? [...overlays].sort() : [], "unexpected untracked source overlay");
  for (const [path, hash] of Object.entries(locks[lane])) {
    const bytes = plain(join(root, path));
    const retained = join(artifact, "owning-locks", suffix, path);
    mkdirSync(dirname(retained), { recursive: true });
    writeFileSync(retained, bytes, { flag: "wx" });
    invariant(sha(bytes) === hash, `owning lock bytes changed: ${path}`);
  }
  invariant(
    /^channel = "1\.100\.0"$/m.test(utf8(plain(join(root, "rust-toolchain.toml")))),
    "source Rust toolchain changed",
  );
}
function verifyCreusot(checkout: string, root: string, artifacts: string, suffix: string): string {
  const path = realpathSync(join(checkout, ".native-script-creusot"));
  invariant(
    gitText(path, ["rev-parse", "HEAD"], join(artifacts, `creusot-${suffix}-head`)) ===
      creusotPin.rev,
    "Creusot source differs from owning pin",
  );
  invariant(
    git(path, ["diff", "--exit-code", "HEAD", "--"], join(artifacts, `creusot-${suffix}-tracked`))
      .length === 0,
    "owning Creusot wrapper source mutated",
  );
  const wrapper = plain(join(path, "nix/creusot/mkCreusotWrapped.nix"));
  writeFileSync(join(artifacts, `creusot-${suffix}-wrapper.nix`), wrapper, { flag: "wx" });
  invariant(
    sha(wrapper) === creusotPin.wrapperSha256 &&
      utf8(wrapper).includes("patch.crates-io.creusot-std.path="),
    "owning Creusot wrapper patch changed",
  );
  const flake = record(
    json(plain(join(root, "tools/nix/creusot/flake.lock"))),
    "owning Creusot flake",
  );
  const owner = record(
    record(record(flake.nodes, "flake nodes").creusot, "Creusot node").locked,
    "Creusot locked source",
  );
  invariant(
    owner.rev === creusotPin.rev && owner.owner === "creusot-rs" && owner.repo === "creusot",
    "source flake does not own this Creusot patch",
  );
  writeJson(join(artifacts, `creusot-${suffix}.json`), creusotPin);
  return path;
}
export function execute(lane: Lane, artifactRoot: string): void {
  const artifacts = resolve(artifactRoot);
  const checkout = realpathSync(join(here, "../../../../../../"));
  const distance = relative(checkout, artifacts);
  invariant(
    distance === ".." || distance.startsWith("../") || isAbsolute(distance),
    "artifact directory must be outside driver source",
  );
  mkdirSync(artifacts); // Exclusive; a failed or completed run is never overwritten.
  let active = "driver";
  try {
    driverCopy(join(artifacts, "driver"));
    const protocol = verifyPlan();
    invariant(
      process.platform === "linux" && process.arch === "x64",
      "native execution is allowed only on the qualification Linux x64 runner",
    );
    invariant(
      process.versions.node === "24.14.0",
      "qualification Node runtime must match the frozen control runtime",
    );
    invariant(
      process.env.NATIVE_SCRIPT_RUNNER_LABEL === "ubuntu-24.04",
      "native correctness runner must match the prospective frozen Ubuntu controller",
    );
    const timeoutVersion = run(
      budget.supervisor,
      ["--version"],
      checkout,
      join(artifacts, "gnu-timeout-version"),
      childEnvironment(process.env),
    );
    invariant(
      utf8(timeoutVersion).startsWith("timeout (GNU coreutils)"),
      "actual Ubuntu GNU timeout supervisor required",
    );
    const supervisorBytes = plain(budget.supervisor);
    writeFileSync(join(artifacts, "gnu-timeout"), supervisorBytes, { flag: "wx" });
    writeJson(join(artifacts, "supervisor-identity.json"), {
      executable: budget.supervisor,
      sha256: sha(supervisorBytes),
      versionSha256: sha(timeoutVersion),
      budget,
    });
    invariant(
      process.env.GITHUB_EVENT_NAME === "workflow_dispatch",
      "native qualification requires explicit workflow dispatch",
    );
    const driverHead = gitText(checkout, ["rev-parse", "HEAD"], join(artifacts, "driver-head"));
    invariant(
      driverHead === process.env.NATIVE_SCRIPT_DRIVER_SHA,
      "driver source HEAD differs from the workflow's exact SHA",
    );
    invariant(
      git(checkout, ["diff", "--exit-code", "HEAD", "--"], join(artifacts, "driver-tracked-source"))
        .length === 0,
      "driver tracked source is dirty",
    );
    writeJson(join(artifacts, "driver-source.json"), {
      driverHead,
      workflowSha: process.env.NATIVE_SCRIPT_DRIVER_SHA,
      runId: process.env.GITHUB_RUN_ID,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    });
    active = "source-diff";
    const diff = git(checkout, diffArgv, join(artifacts, "source-diff"));
    invariant(sha(diff) === patchSha256, "complete source diff differs from frozen bytes");
    writeFileSync(join(artifacts, "source.patch"), diff, { flag: "wx" });
    const root = outside(dirname(artifacts), `native-script-${lane}-source`);
    invariant(!existsSync(root), "source checkout destination already exists");
    git(
      checkout,
      ["worktree", "add", "--detach", root, source[lane].head],
      join(artifacts, "checkout"),
    );
    verifySource(lane, root, artifacts, "before", false);
    const overlay = join(root, overlayRelative);
    invariant(!existsSync(overlay), "observer would replace existing production source");
    const observer = plain(join(here, "observer.rs"));
    writeFileSync(overlay, observer, { flag: "wx" });
    const fixturePath = join(artifacts, "fixtures.json");
    writeFileSync(fixturePath, fixtureBytes, { flag: "wx" });
    const target = outside(dirname(artifacts), `native-script-${lane}-target`);
    invariant(!existsSync(target), "native target must be independently fresh");
    mkdirSync(target);
    const env = childEnvironment(process.env, target);
    active = "owning-lock-metadata";
    const creusot = verifyCreusot(checkout, root, artifacts, "before");
    const metadata: { id: string; counts: MetadataCounts }[] = [];
    for (const command of metadataCommands()) {
      active = `metadata-${command.id}`;
      const argv = command.argv.map((arg) =>
        arg === 'patch.crates-io.creusot-std.path="@creusot-std"'
          ? "patch.crates-io.creusot-std.path=" + JSON.stringify(join(creusot, "creusot-std"))
          : arg,
      );
      const raw = run("cargo", argv, root, join(artifacts, active), env);
      metadata.push({ id: command.id, counts: validateMetadata(json(raw), command.packages) });
    }
    active = "build";
    const build = array(protocol.buildArgv, "build argv").map((item) => string(item, "build arg"));
    const rawBuild = run("cargo", build, root, join(artifacts, "build"), env);
    const built = join(target, "ci", "examples", example);
    buildArtifact(rawBuild, overlay, built);
    const binary = join(artifacts, `${lane}-observer`);
    copyFileSync(built, binary);
    chmodSync(binary, 0o755);
    const binaryHash = sha(plain(binary));
    invariant(binaryHash === sha(plain(built)), "copied native executable bytes changed");
    writeJson(join(artifacts, "binary.json"), {
      schema: "vize.native-script-binary.v1",
      sourceHead: source[lane].head,
      sourceTree: source[lane].tree,
      independentTarget: target,
      builtPath: built,
      overlaySource: overlay,
      copiedName: basename(binary),
      sha256: binaryHash,
      observerSha256: sha(observer),
      actualNativeCargoArtifact: true,
    });
    const passed: { id: string; tests: readonly string[] }[] = [];
    for (const command of commands(lane)) {
      active = command.id;
      const raw = run("cargo", command.argv, root, join(artifacts, command.id), env);
      validateHarness(raw, command.tests);
      passed.push({ id: command.id, tests: command.tests });
    }
    active = "observe";
    const raw = run(binary, [fixturePath], root, join(artifacts, "observe"), env);
    const counts = validateObservation(json(raw));
    invariant(
      sha(plain(binary)) === binaryHash && sha(plain(overlay)) === sha(observer),
      "native observer executable/source mutated during use",
    );
    verifySource(lane, root, artifacts, "after", true);
    verifyCreusot(checkout, root, artifacts, "after");
    writeJson(join(artifacts, "result.json"), {
      schema: "vize.native-script-facts-result.v1",
      lane,
      driverHead,
      accepted: true,
      scope: "bounded correctness only",
      closureEvidence: false,
      performanceEvidence: false,
      source: source[lane],
      protocolSha256: sha(plain(join(here, "protocol.json"))),
      observerSha256: sha(observer),
      fixtureSha256: sha(fixtureBytes),
      executableSha256: binaryHash,
      observationSha256: sha(raw),
      counts,
      metadata,
      passed,
    });
  } catch (error) {
    writeJson(join(artifacts, "failure.json"), {
      accepted: false,
      lane,
      active,
      error: errorMessage(error),
      rawOutputsRetained: true,
    });
    throw error;
  }
}
export function compare(baselineRoot: string, candidateRoot: string, output: string): void {
  verifyPlan();
  const observationBytes: Buffer[] = [];
  for (const lane of ["baseline", "candidate"] as const) {
    const root = realpathSync(lane === "baseline" ? baselineRoot : candidateRoot);
    const result = record(json(plain(join(root, "result.json"))), "lane result");
    invariant(
      result.schema === "vize.native-script-facts-result.v1" &&
        result.lane === lane &&
        result.accepted === true &&
        result.closureEvidence === false &&
        result.performanceEvidence === false,
      "lane was not accepted correctness-only evidence",
    );
    equal(result.source, source[lane], "lane exact source identity changed");
    function supervised(id: string): void {
      const directory = join(root, id);
      const status = json(plain(join(directory, "supervisor-status.json")));
      validateSupervision(status);
      const started = record(
        json(plain(join(directory, "supervisor-started.json"))),
        "actual supervisor PID receipt",
      );
      const intent = record(
        json(plain(join(directory, "invocation.json"))),
        "pre-spawn payload intent",
      );
      const pids = record(intent.pidIntent, "pre-spawn PID intent");
      invariant(
        natural(started.pid, "helper PID") > 1 &&
          natural(started.supervisorPid, "owned group PID") > 1 &&
          started.parentPid === pids.parentPid,
        "actual supervisor PID provenance missing",
      );
      equal(
        started.payload,
        { executable: intent.executable, argv: intent.argv },
        "supervisor changed payload executable or argv",
      );
      invariant(
        natural(
          record(status, "supervisor status").finishedAtMilliseconds,
          "finished milliseconds",
        ) <= natural(started.deadline, "shared absolute deadline"),
        "payload process group finalized after work budget",
      );
    }
    supervised("gnu-timeout-version");
    const supervisor = record(
      json(plain(join(root, "supervisor-identity.json"))),
      "actual GNU timeout identity",
    );
    invariant(
      supervisor.executable === budget.supervisor &&
        supervisor.sha256 === sha(plain(join(root, "gnu-timeout"))) &&
        supervisor.versionSha256 === sha(plain(join(root, "gnu-timeout-version", "stdout.raw"))),
      "actual supervisor binary/version custody changed",
    );
    equal(supervisor.budget, budget, "actual supervisor budget changed");
    const metadataResults: { id: string; counts: MetadataCounts }[] = [];
    for (const command of metadataCommands()) {
      supervised(`metadata-${command.id}`);
      requireExit(json(plain(join(root, `metadata-${command.id}`, "status.json"))));
      metadataResults.push({
        id: command.id,
        counts: validateMetadata(
          json(plain(join(root, `metadata-${command.id}`, "stdout.raw"))),
          command.packages,
        ),
      });
    }
    equal(result.metadata, metadataResults, "full owning resolver context evidence changed");
    for (const phase of ["before", "after"]) {
      equal(
        json(plain(join(root, `creusot-${phase}.json`))),
        creusotPin,
        "owning Creusot source receipt changed",
      );
      invariant(
        sha(plain(join(root, `creusot-${phase}-wrapper.nix`))) === creusotPin.wrapperSha256,
        "retained owning wrapper bytes changed",
      );
      for (const [path, checksum] of Object.entries(locks[lane]))
        invariant(
          sha(plain(join(root, "owning-locks", phase, path))) === checksum,
          "retained owning lock bytes changed",
        );
    }
    const driverSource = record(
      json(plain(join(root, "driver-source.json"))),
      "driver source receipt",
    );
    invariant(
      result.driverHead === process.env.NATIVE_SCRIPT_DRIVER_SHA &&
        driverSource.driverHead === result.driverHead &&
        driverSource.workflowSha === result.driverHead,
      "lane did not run this exact dispatched driver source",
    );
    const copies = record(json(plain(join(root, "driver", "receipt.json"))), "driver copies");
    const driverNames = [
      "runner.ts",
      "evidence.ts",
      "evidence.test.ts",
      "fixtures.ts",
      "observer.rs",
      "protocol.json",
      "budget.ts",
      "budget.test.ts",
      "budget-fixture.ts",
    ];
    const copyRows = array(copies.files, "driver file receipts").map((value) =>
      record(value, "driver file"),
    );
    equal(
      copyRows.map((value) => value.name),
      driverNames,
      "driver source file identities changed",
    );
    for (const value of copyRows) {
      const name = string(value.name, "driver file name");
      invariant(
        value.sha256 === sha(plain(join(root, "driver", name))) &&
          value.sha256 === sha(plain(join(here, name))),
        "exact driver source bytes changed across lanes",
      );
    }
    invariant(
      result.protocolSha256 === sha(plain(join(here, "protocol.json"))) &&
        result.observerSha256 === sha(plain(join(here, "observer.rs"))) &&
        result.fixtureSha256 === sha(fixtureBytes),
      "driver/protocol/observer/fixture bytes changed across lanes",
    );
    const binary = record(json(plain(join(root, "binary.json"))), "binary receipt");
    invariant(
      binary.actualNativeCargoArtifact === true &&
        binary.sha256 === result.executableSha256 &&
        binary.sha256 === sha(plain(join(root, `${lane}-observer`))),
      "actual copied native binary custody failed",
    );
    invariant(
      binary.sourceHead === source[lane].head &&
        binary.sourceTree === source[lane].tree &&
        binary.observerSha256 === result.observerSha256,
      "native executable source receipt changed",
    );
    const target = string(binary.independentTarget, "independent native target");
    invariant(
      target.endsWith(`/native-script-${lane}-target`) &&
        binary.builtPath === join(target, "ci", "examples", example),
      "fresh target/executable identity changed",
    );
    requireExit(json(plain(join(root, "build", "status.json"))));
    supervised("build");
    buildArtifact(
      plain(join(root, "build", "stdout.raw")),
      string(binary.overlaySource, "overlay source"),
      string(binary.builtPath, "built executable"),
    );
    const raw = plain(join(root, "observe", "stdout.raw"));
    requireExit(json(plain(join(root, "observe", "status.json"))));
    supervised("observe");
    invariant(sha(raw) === result.observationSha256, "raw full observation bytes changed");
    equal(
      result.counts,
      validateObservation(json(raw)),
      "native observation positive counts changed",
    );
    equal(
      result.passed,
      commands(lane).map((command) => ({ id: command.id, tests: command.tests })),
      "executed command/name receipts changed",
    );
    for (const command of commands(lane)) {
      supervised(command.id);
      requireExit(json(plain(join(root, command.id, "status.json"))));
      validateHarness(plain(join(root, command.id, "stdout.raw")), command.tests);
    }
    observationBytes.push(raw);
  }
  const baseline = observationBytes[0],
    candidate = observationBytes[1];
  invariant(
    baseline !== undefined && candidate !== undefined,
    "both complete native observation streams are required",
  );
  const counts = requireFullObservationEquality(baseline, candidate);
  writeJson(output, {
    schema: "vize.native-script-facts-comparison.v1",
    accepted: true,
    source,
    scope: "bounded correctness only",
    closureEvidence: false,
    performanceEvidence: false,
    exactFullObservationSha256: sha(baseline),
    counts,
    requiredPassedTests: { baseline: 59, candidate: 71 },
  });
}
export function main(argv: string[]): void {
  if (argv.length === 1 && argv[0] === "--verify-plan-only") {
    const protocol = verifyPlan();
    console.log(
      JSON.stringify({
        verifiedPlanOnly: true,
        protocolSha256: sha(plain(join(here, "protocol.json"))),
        source,
        rustExecuted: false,
        witnesses: protocol.witnesses,
      }),
    );
    return;
  }
  if (argv[0] === "compare") {
    const [mode, baseline, candidate, output] = argv;
    invariant(
      mode === "compare" &&
        argv.length === 4 &&
        baseline !== undefined &&
        candidate !== undefined &&
        output !== undefined,
      "compare <baseline-artifacts> <candidate-artifacts> <new-result-file>",
    );
    try {
      compare(baseline, candidate, output);
    } catch (error) {
      writeJson(output + ".failure.json", {
        schema: "vize.native-script-facts-comparison.v1",
        accepted: false,
        error: errorMessage(error),
        rawLaneEvidenceRetained: true,
      });
      throw error;
    }
    return;
  }
  const [lane, artifact] = argv;
  invariant(
    argv.length === 2 && (lane === "baseline" || lane === "candidate") && artifact !== undefined,
    "<baseline|candidate> <new-artifact-directory> | --verify-plan-only | compare ...",
  );
  execute(lane, artifact);
}
const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(errorMessage(error));
    process.exitCode = 1;
  }
}
