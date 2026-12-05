// Investigation only: the original coverage command and all Rust sources stay unchanged.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { coverageDebugger } from "./coverage-stack-debugger.ts";

const anchor = "5ec7a6f052abe41b23a44affe7e268aadff560c0";
const [phase, output] = process.argv.slice(2);
assert(output && path.isAbsolute(output));
fs.mkdirSync(output, { recursive: true });
const target = fs.realpathSync("target/llvm-cov-target");
const save = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n");
const sha = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const command = (program: string, args: string[]) => {
  const result = spawnSync(program, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
const cases = [
  {
    package: "vize_atelier_dom",
    binary: "integration",
    test: "l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack",
  },
  {
    package: "vize_maestro",
    binary: "vize_maestro",
    test: "server::handlers::tests::css::jsx_style_elements_keep_completion_and_hover_opt_in_precedence",
  },
];

if (phase === "snapshot") {
  // Checkout intentionally retains one commit. Fetch only the immutable public
  // comparison object after the original coverage command has finished.
  const available = spawnSync("git", ["cat-file", "-e", `${anchor}^{commit}`]);
  if (available.status !== 0) command("git", ["fetch", "--no-tags", "--depth=1", "origin", anchor]);
  save("source.json", { anchor, source: command("git", ["rev-parse", "HEAD"]) });
  assert.equal(
    command("git", [
      "diff",
      "--name-only",
      anchor,
      "HEAD",
      "--",
      "*.rs",
      "Cargo.toml",
      "Cargo.lock",
      ".cargo",
      "rust-toolchain.toml",
      ".config/nextest.toml",
      "tools/config/vite-plus/tasks/test-benchmark.ts",
    ]),
    "",
    "diagnostic branch must keep the original production, test and coverage inputs",
  );
  const binaries: Record<string, string> = {};
  const walk = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory() && entry.name !== "incremental") walk(file);
      else if (
        entry.isFile() &&
        /^(?:integration|vize_maestro|l4_recorded_links)(?:-[a-f0-9]+)?$/u.test(entry.name) &&
        (fs.statSync(file).mode & 0o111) !== 0
      )
        binaries[file] = sha(file);
    }
  };
  walk(target);
  assert(Object.keys(binaries).length > 0, "original instrumented test executables required");
  save("before.json", {
    anchor,
    source: command("git", ["rev-parse", "HEAD"]),
    target,
    cases,
    binaries,
  });
  save("versions.json", {
    rustc: command("rustc", ["--version", "--verbose"]),
    llvmCov: command("cargo", ["llvm-cov", "--version"]),
    nextest: command("cargo", ["nextest", "--version"]),
    gdb: command(coverageDebugger().program, [...coverageDebugger().args, "--version"]),
  });
  fs.copyFileSync(coverageDebugger().receipt, path.join(output, "debugger-provider.json"));
} else if (phase === "collect") {
  const before = JSON.parse(fs.readFileSync(path.join(output, "before.json"), "utf8"));
  assert.equal(before.source, command("git", ["rev-parse", "HEAD"]));
  const observations = [];
  for (const planned of cases) {
    // The original coverage run already produced these package-scoped executables.
    // Select from that retained census without invoking Cargo or rebuilding anything.
    const packageDirectory = path.join(target, "debug", "build", planned.package) + path.sep;
    const matching = Object.keys(before.binaries).filter(
      (file) =>
        file.startsWith(packageDirectory) &&
        path.basename(file).startsWith(planned.binary + "-"),
    );
    assert.equal(matching.length, 1, "one original package test executable required");
    const executable = fs.realpathSync(matching[0]!);
    assert.equal(executable, matching[0]);
    assert(executable.startsWith(target + path.sep));
    assert.equal(
      sha(executable),
      before.binaries[executable],
      "the original coverage ELF must be unchanged",
    );
    const sections = command("readelf", ["--section-headers", "--wide", executable]);
    assert.match(sections, /__llvm_prf/u, "actual coverage instrumentation required");
    const label = planned.package;
    const environment = {
      ...process.env,
      LLVM_PROFILE_FILE: path.join(output, `${label}-%p-%m.profraw`),
      VIZE_NATIVE_SYNTAX_CAPTURE_DIR: path.join(output, "native-syntax"),
    };
    const listing = spawnSync(executable, ["--list"], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      env: environment,
    });
    assert.ifError(listing.error);
    assert.equal(listing.status, 0, listing.stderr);
    assert(listing.stdout.includes(planned.test + ": test"));
    fs.writeFileSync(path.join(output, label + "-list.txt"), listing.stdout);
    const args = [
      "--signal=TERM",
      "--kill-after=2s",
      "90s",
      coverageDebugger().program,
      ...coverageDebugger().args,
      "--batch",
      "--nx",
      "--nh",
      "--return-child-result",
      "-x",
      "tools/ci/programs/coverage-stack/backtrace.gdb",
      "--args",
      executable,
      "--exact",
      planned.test,
      "--nocapture",
      "--test-threads",
      "1",
    ];
    const result = spawnSync("/usr/bin/timeout", args, {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      env: environment,
    });
    const log = result.stdout + "\n" + result.stderr;
    fs.writeFileSync(path.join(output, label + "-gdb.txt"), log);
    assert.equal(sha(executable), before.binaries[executable]);
    observations.push({
      ...planned,
      executable,
      sha256: before.binaries[executable],
      command: { program: "/usr/bin/timeout", args },
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      originalElfUnchanged: true,
      coverageInstrumented: true,
      overflowReproduced: /stack overflow/u.test(log) && /SIGABRT/u.test(log),
    });
  }
  save("observations.json", { anchor, source: before.source, cases: observations });
  console.log(
    JSON.stringify(
      observations.map(({ package: pkg, overflowReproduced, status }) => ({
        package: pkg,
        overflowReproduced,
        status,
      })),
    ),
  );
} else throw new Error("expected snapshot or collect");
