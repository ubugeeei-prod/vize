import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asNumber, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import { decode, guardedOutput, hash, type SourceOptions } from "./source-identity.ts";
import type { BuildRole } from "./source-build.ts";
import { save } from "./plan.ts";

export function context() {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.version, "v24.14.0");
  const root = process.env.VIZE_LINKED_ROOT;
  assert(root && path.isAbsolute(root));
  assert.equal(fs.realpathSync(root), root);
  const budget = asRecord(parseJson(fs.readFileSync(path.join(root, "budget.json"), "utf8")));
  const started = asNumber(budget.startedMs),
    deadline = asNumber(budget.workDeadlineMs),
    archiveEnd = asNumber(budget.archiveDeadlineMs);
  assert([started, deadline, archiveEnd].every(Number.isSafeInteger));
  assert.equal(deadline - started, 80 * 60000);
  assert.equal(archiveEnd - deadline, 10 * 60000);
  assert(Date.now() >= started && Date.now() < deadline);
  assert.equal(process.env.VIZE_LINKED_WORK_DEADLINE_MS, String(deadline));
  assert.equal(
    os.availableParallelism(),
    32,
    "actual32-CPU affinity required before this registered host scope",
  );
  const sourceRoot = fs.realpathSync(path.resolve("../source")),
    driverRoot = fs.realpathSync(process.cwd());
  assert(sourceRoot !== driverRoot && !sourceRoot.startsWith(root + path.sep));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "8",
    GOMAXPROCS: "8",
    RUSTUP_TOOLCHAIN: "1.100.0",
  };
  for (const key of Object.keys(env))
    if (
      /TOKEN|PASSWORD|SECRET|CREDENTIAL|AUTH|^GITHUB_(?:ENV|OUTPUT|PATH)$|^VIZE_(?:LSP_CURRENT_BASELINE|PERF_)/u.test(
        key,
      )
    )
      delete env[key];
  save(path.join(root, "driver-start.json"), {
    pid: process.pid,
    startedMs: Date.now(),
    budget,
    driverRoot,
    sourceRoot,
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      availableParallelism: os.availableParallelism(),
      cpus: os.cpus(),
      bootId: fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
      cpuMax: fs.existsSync("/sys/fs/cgroup/cpu.max")
        ? fs.readFileSync("/sys/fs/cgroup/cpu.max", "utf8")
        : null,
    },
    scope: "new95m job/80m work/10m archive;5m setup/finalization outside absolute clocks",
  });
  return { root, sourceRoot, driverRoot, deadline, archiveEnd, env };
}

export async function greenSource(
  options: SourceOptions,
  runId: number,
  revision: string,
  preview: string,
  tree: string,
) {
  const env = { ...options.env, GH_TOKEN: process.env.GH_TOKEN };
  assert(env.GH_TOKEN);
  const read = async (label: string, endpoint: string) =>
    asRecord(
      parseJson(
        decode(await guardedOutput({ ...options, env, label, argv: ["gh", "api", endpoint] })),
      ),
    );
  const run = await read(`${options.label}-ci`, `repos/ubugeeei-prod/vize/actions/runs/${runId}`);
  assert.equal(run.id, runId);
  assert.equal(run.head_sha, revision);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "success");
  assert.equal(run.name, `Check ${run.event} @ ${preview}`);
  const commit = await read(
    `${options.label}-tree`,
    `repos/ubugeeei-prod/vize/git/commits/${preview}`,
  );
  assert.equal(commit.sha, preview);
  assert.equal(asRecord(commit.tree).sha, tree);
}

export async function linker(options: SourceOptions) {
  const command = async (label: string, argv: string[]) =>
    decode(await guardedOutput({ ...options, label: `${options.label}-${label}`, argv })).trim();
  const clang = fs.realpathSync(await command("clang-path", ["which", "clang"]));
  const temporary = process.env.RUNNER_TEMP;
  assert(temporary);
  const wild = fs.realpathSync(path.join(temporary, "wild-install/wild"));
  for (const [key, value] of Object.entries(options.env))
    if (
      value &&
      (/RUSTFLAGS$/u.test(key) ||
        /^CARGO_TARGET_.*_(?:LINKER|AR)$/u.test(key) ||
        key === "RUSTC_LINKER")
    )
      assert.fail(`unreviewed effective-linker override ${key}`);
  const cargoHome = options.env.CARGO_HOME ?? path.join(options.env.HOME!, ".cargo");
  assert.equal(cargoHome, path.join(options.env.HOME!, ".cargo"));
  const allowed = new Map<string, Buffer>([
    [
      path.join(options.sourceRoot, ".cargo/config.toml"),
      await guardedOutput({
        ...options,
        label: `${options.label}-tracked-cargo-config`,
        argv: ["git", "show", "HEAD:.cargo/config.toml"],
      }),
    ],
    [
      path.join(cargoHome, "config.toml"),
      Buffer.from(
        ["gnu", "musl"]
          .map(
            (libc) =>
              `# Added by wild GitHub Action\n[target.x86_64-unknown-linux-${libc}]\nlinker = "clang"\nrustflags = ["-Clink-arg=--ld-path=${temporary}/wild-install/wild"]\n\n`,
          )
          .join(""),
      ),
    ],
  ]);
  const paths = new Set(allowed.keys());
  for (let current = options.sourceRoot; ; current = path.dirname(current)) {
    for (const name of ["config", "config.toml"]) paths.add(path.join(current, ".cargo", name));
    if (path.dirname(current) === current) break;
  }
  paths.add(path.join(cargoHome, "config"));
  const configuration: unknown[] = [];
  for (const file of [...paths].sort()) {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false }),
      expected = allowed.get(file);
    if (!expected) {
      assert.equal(stat, undefined, `unreviewed ancestor Cargo configuration ${file}`);
      continue;
    }
    assert(stat?.isFile() && !stat.isSymbolicLink());
    assert.equal(fs.realpathSync(file), file);
    const bytes = fs.readFileSync(file);
    assert.deepEqual(
      bytes,
      expected,
      `effective target linker must be the authenticated clang/Wild config: ${file}`,
    );
    if (file.startsWith(options.sourceRoot + path.sep))
      assert(
        !bytes.includes(Buffer.from("[target.x86_64-unknown-linux-gnu]")),
        "repository target override needs separate admission",
      );
    configuration.push({ file, sha256: hash(bytes), bytesBase64: bytes.toString("base64") });
  }
  const result = {
    clang: {
      path: clang,
      sha256: hash(fs.readFileSync(clang)),
      version: await command("clang-version", [clang, "--version"]),
    },
    wild: {
      path: wild,
      sha256: hash(fs.readFileSync(wild)),
      version: await command("wild-version", [wild, "--version"]),
    },
  };
  assert.match(result.wild.version, /^Wild(?: version)? 0\.9\.0\b/iu);
  assert.match(result.clang.version, /clang version 18\./u);
  save(path.join(options.evidence, `${options.label}-linker.json`), { ...result, configuration });
  return result;
}

export async function stage(options: SourceOptions, role: BuildRole) {
  await guardedOutput({ ...options, argv: ["git", "checkout", "--detach", role.revision] });
  assert.equal(hash(fs.readFileSync(role.elf.path)), role.elf.sha256);
  const target = path.join(options.sourceRoot, "target/ci");
  fs.mkdirSync(target, { recursive: true });
  assert.equal(fs.realpathSync(target), target);
  const binary = path.join(target, "vize");
  for (const name of [binary, `${binary}.differential-build.json`]) {
    const found = fs.lstatSync(name, { throwIfNoEntry: false });
    assert(!found || (found.isFile() && !found.isSymbolicLink()));
  }
  fs.copyFileSync(role.elf.path, binary);
  fs.chmodSync(binary, role.elf.mode & 0o777);
  assert.equal(hash(fs.readFileSync(binary)), role.elf.sha256);
  fs.writeFileSync(
    `${binary}.differential-build.json`,
    JSON.stringify(
      {
        schema: "vize.differential.build",
        version: 1,
        recipe: "cargo build --release -p vize",
        sourceRevision: role.revision,
        binaryPath: "target/ci/vize",
        binarySha256: role.elf.sha256,
        cliVersion: role.cliVersion,
      },
      null,
      2,
    ) + "\n",
  );
  return binary;
}

export function dependencies(role: BuildRole) {
  return role.artifacts
    .map((row) => ({
      packageId: row.packageId,
      name: row.name,
      kind: row.kind,
      features: [...row.features].sort(),
      profile: row.profile,
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en"));
}

export const sourceRevision = async (options: SourceOptions) =>
  decode(
    await guardedOutput({ ...options, argv: ["git", "rev-parse", `${options.revision}^{tree}`] }),
  ).trim();
