import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  BASE,
  HEAD,
  HOOK_SHA256,
  LABELS,
  ROOT,
  TEST,
  observations,
  peakRss,
  releaseTestCommand,
  requireTest,
  selectExecutable,
  validateBuildEnvironment,
  validateHostCargoConfig,
  validatePairs,
} from "./template-key-owned-profile-contract.mjs";

const workspace = realpathSync(process.env.GITHUB_WORKSPACE);
const driver = path.join(workspace, "driver"),
  head = path.join(workspace, "head"),
  base = path.join(workspace, "base");
const evidence = path.join(workspace, "template-key-owned-profile");
const target = path.join(
  realpathSync(process.env.RUNNER_TEMP),
  `template-key-owned-profile-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
);
assert(
  !existsSync(evidence) && !existsSync(target),
  "a campaign needs fresh evidence and build directories",
);
mkdirSync(evidence);
const manifest = {
  schema: 1,
  source_head: HEAD,
  source_base: BASE,
  purpose:
    "normal and instrumented same-ELF whole-input single-rule/default-registry observations; no automatic regression threshold",
  commands: [],
  started_at: new Date().toISOString(),
};
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const save = () =>
  writeFileSync(path.join(evidence, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

function git(root, args) {
  const r = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
function identity(root, expected) {
  assert.match(expected, /^[a-f0-9]{40}$/u);
  assert.equal(git(root, ["rev-parse", "HEAD"]).trim(), expected);
  assert.equal(git(root, ["status", "--porcelain", "--untracked-files=normal"]), "");
  return { commit: expected, tree: git(root, ["rev-parse", "HEAD^{tree}"]).trim() };
}
function physical(root, file) {
  const location = path.join(root, file);
  assert(lstatSync(location).isFile());
  const blob = git(root, ["rev-parse", `HEAD:${file}`]).trim();
  assert.equal(git(root, ["hash-object", "--no-filters", location]).trim(), blob);
  return { file, blob, sha256: sha256(readFileSync(location)) };
}
function elf(file) {
  assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file), file);
  const bytes = readFileSync(file);
  assert.deepEqual([...bytes.subarray(0, 4)], [127, 69, 76, 70]);
  return { file, bytes: bytes.length, sha256: sha256(bytes) };
}
function execute(label, executable, args, cwd = head, env = process.env) {
  assert.match(label, /^[a-z0-9-]+$/u);
  const out = path.join(evidence, `${label}.stdout`),
    err = path.join(evidence, `${label}.stderr`);
  const stdout = openSync(out, "wx"),
    stderr = openSync(err, "wx");
  let result;
  const started_at = new Date().toISOString();
  try {
    result = spawnSync(executable, args, { cwd, env, stdio: ["ignore", stdout, stderr] });
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  manifest.commands.push({
    label,
    executable,
    args,
    cwd,
    started_at,
    ended_at: new Date().toISOString(),
    status: result.status,
    signal: result.signal,
    error: result.error?.message,
    stdout: path.basename(out),
    stderr: path.basename(err),
  });
  save();
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${label} failed; retained logs are authoritative`);
  return readFileSync(out, "utf8");
}
function hook(root) {
  const source = readFileSync(
    path.join(root, "crates/vize_patina/src/rules/vue/no_template_key.rs"),
    "utf8",
  );
  const start = source.indexOf("    fn enter_element<'a>(&self, ctx: &mut LintContext");
  assert(start >= 0);
  const end = source.indexOf("\n    }\n}", start);
  assert(end > start);
  return source.slice(start, end + 6);
}

try {
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.HEAD_SHA, HEAD);
  assert.equal(process.env.BASE_SHA, BASE);
  assert.equal(process.env.RUSTUP_TOOLCHAIN, "1.100.0");
  assert.equal(process.env.CARGO_INCREMENTAL, "0");
  assert.equal(process.env.CARGO_BUILD_JOBS, "8");
  assert.equal(process.env.RAYON_NUM_THREADS, "1");
  validateBuildEnvironment(process.env);
  manifest.sources = {
    driver: identity(driver, process.env.DRIVER_SHA),
    head: identity(head, HEAD),
    base: identity(base, BASE),
  };
  manifest.environment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(PATH|RUSTUP_TOOLCHAIN|RAYON_NUM_THREADS|CARGO_.*|RUSTC.*|RUSTFLAGS|RUNNER_(OS|ARCH)|GITHUB_(RUN_ID|RUN_ATTEMPT|WORKFLOW_SHA))$/u.test(
        name,
      ),
    ),
  );
  const files = [
    "Cargo.toml",
    "Cargo.lock",
    ".cargo/config.toml",
    "crates/vize_patina/Cargo.toml",
    "crates/vize_patina/src/rules/vue/no_template_key.rs",
    "crates/vize_patina/src/markup/element/queries.rs",
    "crates/vize_patina/src/markup/lint_headers.rs",
    "crates/vize_patina/src/markup/batch.rs",
    "crates/vize_patina/src/markup/rule.rs",
    "crates/vize_patina/src/markup/l2.rs",
    "crates/vize_patina/src/markup/l2/headers.rs",
    "crates/vize_patina/src/context/callback_order.rs",
    "crates/vize_patina/src/linter/engine/sfc/facade.rs",
    `${ROOT}.rs`,
  ];
  manifest.source_files = files.map((file) => physical(head, file));
  assert.equal(hook(head), hook(base));
  assert.equal(sha256(hook(head)), HOOK_SHA256);
  const harness = [`${ROOT}/profile.rs`, `${ROOT}/profile/traffic.rs`, `${ROOT}/profile/normal.rs`];
  manifest.harness = harness.map((file) => physical(driver, file));
  const footer = "\n#[cfg(test)]\nmod profile;\n";
  const owner = path.join(head, `${ROOT}.rs`);
  const original = readFileSync(owner);
  assert(!original.toString("utf8").includes("mod profile;"));
  for (const file of harness) {
    mkdirSync(path.dirname(path.join(head, file)), { recursive: true });
    copyFileSync(path.join(driver, file), path.join(head, file));
  }
  writeFileSync(owner, Buffer.concat([original, Buffer.from(footer)]));
  manifest.overlay = {
    owner: `${ROOT}.rs`,
    original_sha256: sha256(original),
    footer,
    overlaid_sha256: sha256(readFileSync(owner)),
    harness: manifest.harness,
  };
  assert.deepEqual(git(head, ["diff", "--name-only"]).trim().split("\n"), [`${ROOT}.rs`]);
  const cargoHome = process.env.CARGO_HOME || path.join(process.env.HOME, ".cargo");
  assert.equal(realpathSync(cargoHome), realpathSync(path.join(process.env.HOME, ".cargo")));
  assert(!existsSync(path.join(cargoHome, "config")));
  const hostConfig = readFileSync(path.join(cargoHome, "config.toml"), "utf8");
  validateHostCargoConfig(hostConfig, path.join(process.env.RUNNER_TEMP, "wild-install/wild"));
  manifest.host_cargo_config_sha256 = sha256(hostConfig);
  assert.match(execute("rustc-version", "rustc", ["-vV"]), /^release: 1\.100\.0$/mu);
  assert.match(execute("cargo-version", "cargo", ["-vV"]), /^release: 1\.100\.0$/mu);
  execute("cpu", "lscpu", []);
  execute("kernel", "uname", ["-a"]);
  execute("time-version", "/usr/bin/time", ["--version"]);
  manifest.time_sha256 = sha256(readFileSync(realpathSync("/usr/bin/time")));
  const env = {
    ...process.env,
    CARGO_TARGET_DIR: target,
    LC_ALL: "C",
  };
  manifest.variants = {};
  const variants = {};
  // The target starts empty. Only the test adapter changes for the second
  // package rebuild, so unchanged dependency artifacts can be reused.
  for (const mode of ["instrumented", "normal"]) {
    const adapter = `${ROOT}/profile/${mode === "normal" ? "normal" : "traffic"}.rs`;
    copyFileSync(path.join(driver, adapter), path.join(head, `${ROOT}/profile/traffic.rs`));
    const directory = path.join(evidence, mode);
    mkdirSync(directory);
    const variantEnv = { ...env, TEMPLATE_KEY_EVIDENCE: directory };
    const build = execute(
      `build-${mode}`,
      "cargo",
      [
        "test",
        "--locked",
        "--release",
        "-p",
        "vize_patina",
        "--lib",
        "--no-run",
        "--message-format=json",
        "--verbose",
        "--color",
        "never",
      ],
      head,
      variantEnv,
    );
    const records = build
      .split(/\r?\n/u)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert(records.some((row) => row.reason === "build-finished" && row.success === true));
    const artifact = selectExecutable(records, head, target);
    const variant = {
      adapter,
      adapter_sha256: sha256(readFileSync(path.join(head, `${ROOT}/profile/traffic.rs`))),
      cargo_artifact: artifact,
      rustc_command: releaseTestCommand(
        readFileSync(path.join(evidence, `build-${mode}.stderr`), "utf8"),
      ),
      elf: elf(artifact.executable),
    };
    manifest.variants[mode] = variant;
    const notes = execute(`elf-notes-${mode}`, "readelf", ["--notes", artifact.executable]);
    const ids = [...notes.matchAll(/Build ID: ([a-f0-9]+)/gu)];
    assert.equal(ids.length, 1);
    variant.elf.build_id = ids[0][1];
    const retained = path.join(evidence, `patina-${mode}-release-lib-test.elf`);
    copyFileSync(artifact.executable, retained);
    assert.equal(elf(retained).sha256, variant.elf.sha256);
    variant.elf.retained = path.basename(retained);
    for (const suffix of ["paired_positive_inputs", "individual_positive_memory"]) {
      const listing = execute(
        `list-${mode}-${suffix.replaceAll("_", "-")}`,
        retained,
        [`${TEST}${suffix}`, "--exact", "--ignored", "--list"],
        head,
        variantEnv,
      );
      assert.equal(listing.trim(), `${TEST}${suffix}: test\n\n1 test, 0 benchmarks`);
    }
    const stdout = execute(
      `paired-${mode}`,
      retained,
      [`${TEST}paired_positive_inputs`, "--exact", "--ignored", "--nocapture", "--test-threads=1"],
      head,
      variantEnv,
    );
    const report = validatePairs(
      stdout,
      readFileSync(path.join(evidence, `paired-${mode}.stderr`), "utf8"),
      mode === "instrumented",
    );
    variant.inputs = LABELS.map((label) => {
      const input = readFileSync(path.join(directory, `${label}.vue`));
      const original = readFileSync(path.join(directory, `${label}.original.packet`));
      const selected = readFileSync(path.join(directory, `${label}.selected.packet`));
      assert.deepEqual(original, selected);
      if (mode === "instrumented") {
        const measured = report.cases.find((row) => row.label === label);
        assert(measured);
        assert.equal(measured.allocations.original.source_bytes, input.length);
        assert.equal(measured.allocations.selected.source_bytes, input.length);
      }
      return {
        label,
        source_bytes: input.length,
        source_sha256: sha256(input),
        complete_packet_bytes: original.length,
        complete_packet_sha256: sha256(original),
      };
    });
    assert.equal(elf(artifact.executable).sha256, variant.elf.sha256);
    assert.equal(elf(retained).sha256, variant.elf.sha256);
    variants[mode] = { report, retained, directory };
  }
  assert.deepEqual(manifest.variants.normal.inputs, manifest.variants.instrumented.inputs);
  assert.notEqual(manifest.variants.normal.elf.sha256, manifest.variants.instrumented.elf.sha256);
  const report = {
    ...variants.normal.report,
    instrumented: variants.instrumented.report,
    total_sample_count: 744,
  };
  const executable = variants.normal.retained;
  const memory = [];
  for (const scope of ["single", "default"])
    for (const lane of ["template", "sfc"])
      for (let pair = 0; pair < 3; pair++) {
        const label = `${scope}-${lane}-2048`;
        const input = path.join(variants.normal.directory, `${label}.vue`);
        for (const arm of pair % 2 ? ["selected", "original"] : ["original", "selected"]) {
          const id = `memory-${scope}-${lane}-${pair}-${arm}`,
            rss = path.join(evidence, `${id}.time`);
          const output = execute(
            id,
            "/usr/bin/time",
            [
              "--verbose",
              "--output",
              rss,
              executable,
              `${TEST}individual_positive_memory`,
              "--exact",
              "--ignored",
              "--nocapture",
              "--test-threads=1",
            ],
            head,
            {
              ...env,
              TEMPLATE_KEY_INPUT: input,
              TEMPLATE_KEY_SCOPE: scope,
              TEMPLATE_KEY_LANE: lane,
              TEMPLATE_KEY_ARM: arm,
            },
          );
          requireTest(output, "individual_positive_memory");
          const rows = observations(readFileSync(path.join(evidence, `${id}.stderr`), "utf8"));
          assert.deepEqual(rows, [
            {
              kind: "memory",
              scope,
              arm,
              lane,
              rows: 2048,
              iterations: 16,
              source_bytes: readFileSync(input).length,
            },
          ]);
          memory.push({
            scope,
            lane,
            pair,
            arm,
            peak_rss_bytes: peakRss(readFileSync(rss, "utf8")),
            qualified: true,
            scope_note:
              "kernel process peak RSS of an isolated arm; normal System allocator ELF, setup and 16 complete lint calls included",
          });
        }
      }
  assert.equal(memory.length, 24);
  report.memory = memory;
  for (const mode of ["instrumented", "normal"])
    assert.equal(elf(variants[mode].retained).sha256, manifest.variants[mode].elf.sha256);
  assert.deepEqual(readFileSync(owner), Buffer.concat([original, Buffer.from(footer)]));
  assert.equal(git(head, ["rev-parse", "HEAD"]).trim(), HEAD);
  assert.deepEqual(git(head, ["diff", "--name-only"]).trim().split("\n"), [`${ROOT}.rs`]);
  assert.deepEqual(
    git(head, ["ls-files", "--others", "--exclude-standard"]).trim().split("\n").sort(),
    [...harness].sort(),
  );
  for (const file of manifest.source_files.filter((row) => row.file !== `${ROOT}.rs`))
    assert.deepEqual(physical(head, file.file), file);
  for (const file of manifest.harness) {
    const expected = file.file.endsWith("/traffic.rs")
      ? manifest.variants.normal.adapter_sha256
      : file.sha256;
    assert.equal(sha256(readFileSync(path.join(head, file.file))), expected);
  }
  assert.deepEqual(identity(driver, process.env.DRIVER_SHA), manifest.sources.driver);
  assert.deepEqual(identity(base, BASE), manifest.sources.base);
  writeFileSync(path.join(evidence, "report.json"), JSON.stringify(report, null, 2) + "\n");
  const summary = [
    "Normal and instrumented NoTemplateKey whole-input observations",
    "",
    `Source head: ${HEAD}`,
    `Original hook base: ${BASE}`,
    `Driver: ${process.env.DRIVER_SHA}`,
    `Normal ELF SHA256: ${manifest.variants.normal.elf.sha256}`,
    `Instrumented ELF SHA256: ${manifest.variants.instrumented.elf.sha256}`,
    "",
    "372 normal System-allocator pairs plus 372 instrumented mimalloc pairs, 24 allocation windows and 24 normal isolated process peak-RSS observations are retained. Each ELF compares the actual native consumer with its byte-identical original hook. The primary latency below uses the ordinary library host's System allocator without counters; the secondary instrumented latency remains in report.json. The shipped CLI selects mimalloc separately; this campaign is distinct from canonical CLI timing. Allocation counters can amplify allocation-cost differences. Each allocation window is one observation, not a distribution. No sample is discarded and no success threshold is inferred.",
    "",
    "| Case | Original p50 ns | Native p50 ns | Original p95 ns | Native p95 ns | Median ratio | Calls old/new | Requested bytes old/new | Live peak old/new |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...report.cases.map((row) => {
      const allocation = report.instrumented.cases.find(
        (value) => value.label === row.label,
      ).allocations;
      return `| ${row.label} | ${row.original_p50_ns.toFixed(3)} | ${row.selected_p50_ns.toFixed(3)} | ${row.original_p95_ns.toFixed(3)} | ${row.selected_p95_ns.toFixed(3)} | ${row.median_ratio.toFixed(6)} | ${allocation.original.calls}/${allocation.selected.calls} | ${allocation.original.requested_bytes}/${allocation.selected.requested_bytes} | ${allocation.original.peak_bytes_over_start}/${allocation.selected.peak_bytes_over_start} |`;
    }),
    "",
  ].join("\n");
  writeFileSync(path.join(evidence, "summary.md"), summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: "a" });
  manifest.validated = true;
} catch (error) {
  manifest.validated = false;
  manifest.failure = error.stack || String(error);
  throw error;
} finally {
  manifest.finished_at = new Date().toISOString();
  save();
}
