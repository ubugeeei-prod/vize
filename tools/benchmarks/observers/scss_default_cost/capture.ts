// FIRST scoped default-API cost observation. Existing 110/108 caps are untouched.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  Commands,
  commandLabel,
  authenticateImage,
  hash,
  physical,
  save,
  successful,
  type Image,
} from "../scss_local_functional/protocol.ts";
import { inventory, pinFiles, type Pin } from "../scss_local_functional/custody.ts";
import {
  authenticateHost,
  bootstrap,
  executable,
  finalHost,
  linuxPreflight,
} from "../scss_local_functional/linux-host.ts";
import { plannedLabels } from "./cost-protocol.ts";
import { judge, type Side } from "./judges.ts";
import { acquire } from "./build.ts";
import { observeSide } from "./observation.ts";
import { authenticateTools, retainEngines, type Tool } from "./execution-proof.ts";

const directory = path.dirname(fileURLToPath(import.meta.url));
const driver = fs.realpathSync(path.resolve(directory, "../../../.."));
const sourceB = fs.realpathSync(process.argv[2]!);
const sourceH = fs.realpathSync(process.argv[3]!);
const out = path.resolve(process.argv[4]!);
assert(!fs.existsSync(out), "no overwritten observations");
fs.mkdirSync(out);
const pins = JSON.parse(physical(path.join(directory, "pins.json")).toString()) as {
  base: string;
  head: string;
  epoch: string;
  driverParent: string;
  overlay: Pin[];
  unchanged: Pin[];
  driverFiles: string[];
  pairDelta: { path: string; status: string }[];
  inputs: { id: string; body: string; sha256: string }[];
};
const driverSha = process.env.DRIVER_SHA ?? "";
const commands = new Commands(out, 100 * 60_000, 105 * 60_000);
const errors: string[] = [];
const sides: Record<string, Side> = {};
const custody: {
  root: string;
  head: string;
  label: string;
  before: Awaited<ReturnType<typeof inventory>>;
}[] = [];
let host: Awaited<ReturnType<typeof bootstrap>> | undefined;
const env: NodeJS.ProcessEnv = Object.fromEntries(
  ["PATH", "HOME", "USER", "TMPDIR", "RUSTUP_HOME"].flatMap((key) =>
    process.env[key] ? [[key, process.env[key]]] : [],
  ),
);
Object.assign(env, {
  LANG: "C",
  LC_ALL: "C",
  RUSTUP_TOOLCHAIN: "1.100.0",
  CARGO_INCREMENTAL: "0",
  CARGO_TERM_COLOR: "never",
  CARGO_BUILD_JOBS: "8",
  CARGO_HOME: path.join(out, "cargo-home"),
  SOURCE_DATE_EPOCH: pins.epoch,
  GITHUB_SHA: driverSha,
});
const git = async (label: string, root: string, argv: string[]) =>
  successful(
    await commands.run(label, "git", ["--no-replace-objects", ...argv], root, env, 120_000),
  );
const active = path.join(out, "active"),
  target = path.join(out, "target");
const overlayNames = ["scss_default_cost.rs", "scss_default_cost/observer.rs"];
const common = path.join(directory, "../scss_local_functional");
const retained: Image[] = [];
let engines: Tool[] = [];
let valgrindPin: { path: string; sha256: string } | undefined;
function checkOverlay(source: string): void {
  for (const [i, name] of overlayNames.entries()) {
    const bytes = physical(path.join(directory, name));
    assert.equal(hash(bytes), pins.overlay[i]!.sha256);
    assert.deepEqual(physical(path.join(source, "crates/vize_atelier_sfc/tests", name)), bytes);
  }
}

try {
  save(path.join(out, "consumer.json"), {
    driver: driverSha,
    base: pins.base,
    head: pins.head,
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    event: process.env.GITHUB_EVENT_NAME,
    profile: "ci-opt thin LTO /16 codegen units; new declared compiled plan",
    allocator: "original CountingAllocator<System>::system",
    timingScope:
      "existing allocation harness and process-traced managed-family supervision; no universal latency claim",
    historicalMetricTransfer: false,
    stage110Or108Completion: false,
  });
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.0");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.GITHUB_EVENT_NAME, "push");
  assert.equal(process.env.GITHUB_REF, "refs/heads/ci/scss-default-cost-first-20261205");
  assert.match(driverSha, /^[a-f0-9]{40}$/);
  assert.equal(process.env.GITHUB_SHA, driverSha);
  assert.equal(
    fs.realpathSync(fileURLToPath(import.meta.url)),
    path.join(driver, "tools/benchmarks/observers/scss_default_cost/capture.ts"),
  );
  for (const key of Object.keys(process.env))
    assert(
      !/^(RUSTC(?:_.*)?|RUSTFLAGS|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_.*|CARGO_TARGET_.*_(?:RUSTFLAGS|LINKER))$/.test(
        key,
      ),
      "undeclared compiler/profile override " + key,
    );
  // Validate every future command label before any source-owned compilation.
  for (const label of plannedLabels()) commandLabel(label);
  // Actual benign Linux ownership/retirement is proved before Cargo or products.
  host = await bootstrap(commands, driver, common, driverSha, env);
  for (const [root, head, label] of [
    [driver, driverSha, "driver"],
    [sourceB, pins.base, "base"],
    [sourceH, pins.head, "head"],
  ]) {
    const before = await inventory(commands, root!, head!, label! + "-before", env);
    custody.push({ root: root!, head: head!, label: label!, before });
  }
  assert.equal(
    (await git("driver-parent", driver, ["show", "-s", "--format=%P", "HEAD"])).toString().trim(),
    pins.driverParent,
  );
  assert.deepEqual(
    (await git("driver-path-delta", driver, ["diff", "--name-only", pins.driverParent, "HEAD"]))
      .toString()
      .trim()
      .split("\n")
      .sort(),
    [...pins.driverFiles].sort(),
  );
  for (const file of pins.driverFiles)
    assert.equal(custody[0]!.before.rows.find((row) => row.path === file)?.mode, "100644");
  assert.equal(
    (await git("base-clock", sourceB, ["show", "-s", "--format=%ct", "HEAD"])).toString().trim(),
    pins.epoch,
  );
  const delta = (
    await git("exact-source-pair", sourceH, ["diff", "--name-status", pins.base, pins.head])
  )
    .toString()
    .trim()
    .split("\n")
    .map((line) => {
      const [status, file] = line.split("\t");
      return { path: file, status };
    });
  assert.deepEqual(delta, pins.pairDelta);
  for (const root of [sourceB, sourceH]) {
    pinFiles(root, pins.unchanged);
    for (const [i, name] of overlayNames.entries()) {
      const destination = path.join(root, "crates/vize_atelier_sfc/tests", name);
      assert(!fs.existsSync(destination));
      const bytes = physical(path.join(directory, name));
      assert.equal(hash(bytes), pins.overlay[i]!.sha256);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, bytes, { flag: "wx", mode: 0o644 });
    }
    checkOverlay(root);
  }
  const version = successful(
    await commands.run("rustc-version", "rustc", ["-vV"], driver, env, 30_000),
  ).toString();
  assert(
    version.includes("release: 1.100.0\n") && version.includes("host: x86_64-unknown-linux-gnu\n"),
  );
  const compiler = successful(
    await commands.run("rustc-path", "rustup", ["which", "rustc"], driver, env, 30_000),
  )
    .toString()
    .trim();
  save(path.join(out, "compiler.json"), {
    path: compiler,
    sha256: hash(physical(compiler)),
    version,
  });
  successful(await commands.run("cargo-version", "cargo", ["-vV"], driver, env, 30_000));
  successful(await commands.run("host", "uname", ["-a"], driver, env, 30_000));
  successful(await commands.run("cpu", "lscpu", [], driver, env, 30_000));
  const valgrind = executable("valgrind", env.PATH!);
  assert.equal(
    successful(await commands.run("valgrind-version", valgrind, ["--version"], driver, env, 30_000))
      .toString()
      .trim(),
    "valgrind-3.22.0",
  );
  const valgrindSha = hash(physical(valgrind));
  valgrindPin = { path: valgrind, sha256: valgrindSha };
  save(path.join(out, "valgrind-image.json"), valgrindPin);
  fs.copyFileSync(valgrind, path.join(out, "valgrind-launcher"), fs.constants.COPYFILE_EXCL);
  engines = await retainEngines(commands, driver, env);
  await linuxPreflight(commands, common, driver, env);
  const { parseTomlLite } = await import(
    pathToFileURL(path.join(driver, "tools/support/compat/davinci/toml-lite.ts")).href
  );
  const lock = parseTomlLite(physical(path.join(sourceB, "Cargo.lock")).toString()) as {
    package: { name: string; version: string }[];
  };
  const prefixes = new Set(lock.package.map((row) => `${row.name} ${row.version}`));
  const instructionLib = await import(
    pathToFileURL(path.join(driver, "tools/benchmarks/scripts/instruction-counts-lib.mjs")).href
  );
  fs.mkdirSync(active);
  for (const [role, source] of [
    ["b", sourceB],
    ["h", sourceH],
    ["b-twin", sourceB],
    ["h-twin", sourceH],
  ]) {
    const roleOut = path.join(out, role!);
    fs.mkdirSync(roleOut);
    assert(!fs.existsSync(target), "same fresh target for every build");
    for (const item of custody) {
      assert.deepEqual(
        await inventory(commands, item.root, item.head, `${role}-${item.label}-prebuild`, env),
        item.before,
      );
    }
    checkOverlay(source!);
    pinFiles(source!, pins.unchanged);
    authenticateHost(host);
    const acquired = {
      images: await acquire(
        commands,
        role!,
        source!,
        target,
        roleOut,
        env,
        prefixes,
        compiler,
        retained,
      ),
    };
    sides[role!] = await observeSide(
      commands,
      role!,
      source!,
      active,
      roleOut,
      acquired.images,
      valgrind,
      engines,
      pins.inputs,
      instructionLib,
      errors,
    );
    for (const item of acquired.images) authenticateImage(item);
    fs.unlinkSync(path.join(active, "probe"));
    fs.rmSync(target, { recursive: true });
  }
  assert.equal(hash(physical(valgrind)), valgrindSha);
  const holds = judge(sides);
  save(path.join(out, "all-observations-and-judges.json"), {
    sides,
    holds,
    timingScope: "existing-harness-instrumented; no universal latency guarantee",
    old110And108CapsUnchanged: true,
  });
  errors.push(...holds);
} catch (error) {
  errors.push(String(error));
} finally {
  commands.cleanup = true;
  if (!commands.quiescent) errors.push("incomplete managed family; final custody forbidden");
  if (commands.quiescent) {
    try {
      authenticateTools(engines);
    } catch (error) {
      errors.push(String(error));
    }
    if (valgrindPin)
      try {
        assert.equal(hash(physical(valgrindPin.path)), valgrindPin.sha256);
        assert.equal(hash(physical(path.join(out, "valgrind-launcher"))), valgrindPin.sha256);
      } catch (error) {
        errors.push(String(error));
      }
    for (const image of retained)
      try {
        assert.equal(hash(physical(image.copy)), image.sha256);
        assert.equal(physical(image.copy).length, image.bytes);
      } catch (error) {
        errors.push(String(error));
      }
    for (const item of custody)
      try {
        assert.deepEqual(
          await inventory(commands, item.root, item.head, item.label + "-finally", env),
          item.before,
        );
        if (item.root !== driver) {
          checkOverlay(item.root);
          pinFiles(item.root, pins.unchanged);
        }
      } catch (error) {
        errors.push(String(error));
      }
    if (host)
      try {
        await finalHost(commands, driver, env, host);
        authenticateHost(host);
      } catch (error) {
        errors.push(String(error));
      }
  }
  save(path.join(out, "receipt.json"), {
    phase: errors.length ? "failed-partial-or-held" : "complete",
    errors,
    driver: driverSha,
    base: pins.base,
    head: pins.head,
    sourceDateEpoch: pins.epoch,
    commands: commands.sequence,
    nativeInvocations: commands.nativeExecutions,
    images: retained,
    managedFamilyQuiescent: commands.quiescent,
    completedSides: Object.keys(sides),
    noHistoricalMetricTransfer: true,
    noFourStyleGateCompletion: true,
  });
  if (errors.length) process.exitCode = 1;
}
