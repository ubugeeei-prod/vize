/** Unit controls only: never invoke a product CLI or build Cargo artifacts. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { matchingCliVersion } from "./build.ts";
import { median, schedule, schedulePreflight } from "./campaign.ts";
import {
  ROOT,
  array,
  cacheWitness,
  object,
  packet,
  parseJson,
  parsePlan,
  readJson,
  stable,
  verifyInputs,
} from "./protocol.ts";
import type { Comparison, Lane, Mode, Role } from "./protocol.ts";
import type { Observer, Phase } from "./campaign.ts";
const raw = object(readJson(path.join(ROOT, "plan.json"))),
  plan = parsePlan(fs.readFileSync(path.join(ROOT, "plan.json"), "utf8"));
const strict = object(object(raw.workloads)["reported-strict"]),
  workload = plan.workloads["reported-strict"]!;
const candidate = object(strict.independentPacketCandidates).head;
const parse = (value: unknown) =>
  packet(JSON.stringify(value), workload.expectedCheckedFiles, workload.expectedPrograms);

test("the owning CLI version survives private unversioned roots and refuses side mismatches", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "functional-version-unit-"));
  try {
    for (const side of ["base", "head"]) {
      fs.mkdirSync(path.join(root, side, "npm/cli"), { recursive: true });
      fs.writeFileSync(path.join(root, side, "package.json"), '{"private":true}');
      fs.writeFileSync(path.join(root, side, "npm/cli/package.json"), '{"version":"0.999.0"}');
    }
    assert.equal(matchingCliVersion(root), "0.999.0");
    fs.writeFileSync(path.join(root, "head/npm/cli/package.json"), '{"version":"0.999.1"}');
    assert.throws(() => matchingCliVersion(root));
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
test("complete packets retain program metadata and identical diagnostic duplicates", () => {
  assert.deepEqual(parse(candidate), candidate);
  const value = structuredClone(object(candidate)),
    files = array(value.files),
    file = object(files[0]),
    diagnostics = array(file.diagnostics);
  diagnostics.push(diagnostics[0]);
  value.errorCount = Number(value.errorCount) + 1;
  assert.deepEqual(parse(value), value);
  value.errorCount = Number(value.errorCount) - 1;
  assert.throws(() => parse(value));
});
test("incomplete files, metadata drift, unknown fields and duplicate JSON keys fail", () => {
  const changes: ((v: Record<string, unknown>) => void)[] = [
    (v) => {
      object(array(v.programs)[0]).compilerOptions = { strict: false };
    },
    (v) => {
      array(object(array(v.programs)[0]).files).pop();
    },
    (v) => {
      array(v.files).pop();
    },
    (v) => {
      v.fileCount = 1;
    },
    (v) => {
      object(array(v.files)[0]).unknown = true;
    },
    (v) => {
      array(object(array(v.files)[0]).diagnostics).push("hint:extra");
    },
  ];
  for (const change of changes) {
    const value = structuredClone(object(candidate));
    change(value);
    assert.throws(() => parse(value));
  }
  for (const json of [
    '{"files":[],"files":[]}',
    '{"outer":{"x":1,"x":2}}',
    "[01]",
    "[true,]",
    '"unterminated',
    "null extra",
  ])
    assert.throws(() => parseJson(json));
});
test("real receipt key/hash/size and build-info presence remain mandatory", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "functional-cache-unit-"));
  try {
    fs.writeFileSync(path.join(root, "program.tsbuildinfo"), "actual-body");
    fs.writeFileSync(path.join(root, "program.receipt.tsbuildinfo"), '{"key":"actual-key"}');
    const before = cacheWitness(root);
    assert.equal(before.receipts[0]!.key, "actual-key");
    stable(before, cacheWitness(root));
    fs.writeFileSync(path.join(root, "program.tsbuildinfo"), "changed-body");
    assert.throws(() => stable(before, cacheWitness(root)));
    fs.unlinkSync(path.join(root, "program.tsbuildinfo"));
    assert.throws(() => stable(cacheWitness(root), before));
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
test("immutable original inputs and genuine five/six authorities remain distinct from unreviewed CLI packets", () => {
  for (const id of Object.keys(plan.workloads))
    verifyInputs(plan, id, path.join(ROOT, "inputs", id));
  const vectors = object(strict.semanticVectors);
  assert.equal(array(vectors.base).length, 5);
  assert.equal(array(vectors.head).length, 6);
  assert.match(
    String(object(array(vectors.base)[2]).message),
    /\$ComponentCheckProps<__NoCtx_CheckProps_2/u,
  );
  for (const value of Object.values(object(raw.workloads)))
    assert.deepEqual(object(value).expectedFullPackets, { base: null, head: null });
  assert.ok(!fs.existsSync(path.join(ROOT, "reviewed-oracle-lock.json")));
});
test("actual preflight and benchmark schedulers retain every balanced pair and AA/HH control", () => {
  const rows: {
    lane: Lane;
    mode: Mode;
    comparison: Comparison;
    id: string;
    label: 0 | 1;
    phase: Phase;
    index: number;
    role: Role;
  }[] = [];
  const observe: Observer = (lane, mode, comparison, id, label, phase, index) => {
    rows.push({
      lane,
      mode,
      comparison,
      id,
      label,
      phase,
      index,
      role: plan.comparisons[comparison][label],
    });
  };
  schedulePreflight(plan, observe);
  assert.equal(rows.length, 144);
  assert.ok(rows.every((row) => row.phase === "prime"));
  rows.length = 0;
  schedule(plan, observe);
  assert.equal(rows.length, 4104);
  for (const lane of plan.lanes)
    for (const mode of plan.modes)
      for (const comparison of ["ab", "aa", "hh"] as const)
        for (const id of Object.keys(plan.workloads)) {
          const pairs = Array.from({ length: 16 }, (_, index) =>
            rows.filter(
              (row) =>
                row.lane === lane &&
                row.mode === mode &&
                row.comparison === comparison &&
                row.id === id &&
                row.phase === "timing" &&
                row.index === index,
            ),
          );
          assert.ok(pairs.every((pair) => pair.length === 2));
          assert.equal(
            pairs.filter((pair) => pair[0]!.label === 0 && pair[1]!.label === 1).length,
            8,
          );
          assert.equal(
            pairs.filter((pair) => pair[0]!.label === 1 && pair[1]!.label === 0).length,
            8,
          );
        }
  assert.ok(rows.filter((row) => row.comparison === "aa").every((row) => row.role === "base"));
  assert.ok(rows.filter((row) => row.comparison === "hh").every((row) => row.role === "head"));
});

test("median uses the mean of both central values for sixteen paired observations", () => {
  assert.equal(median(Array.from({ length: 16 }, (_, index) => index + 1)), 8.5);
  assert.equal(median([3, 1, 2]), 2);
  assert.throws(() => median([]));
});

test("build controls refuse compiler/linker target injections and observe Cargo ancestor/home configs", async () => {
  const {
    assertNormalCompilerEnvironment,
    effectiveCargoConfigs,
    assertNoCompilerInstrumentation,
  } = await import("./build-environment.ts");
  assertNormalCompilerEnvironment({ HOME: "/preserved/home", PATH: "/normal/bin" });
  for (const key of [
    "RUSTFLAGS",
    "RUSTC_WRAPPER",
    "CARGO_PROFILE_RELEASE_LTO",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
    "CC_x86_64_unknown_linux_gnu",
    "x86_64_unknown_linux_gnu_CC",
    "CXX",
    "LD",
    "AR",
    "LDFLAGS",
    "LD_PRELOAD",
    "CMAKE_C_COMPILER",
  ])
    assert.throws(() => assertNormalCompilerEnvironment({ [key]: "injected" }), key);
  assertNoCompilerInstrumentation("Running rustc --crate-name normal -C opt-level=3");
  assert.throws(() => assertNoCompilerInstrumentation("Running rustc -C instrument-coverage"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "functional-config-unit-"));
  try {
    const source = path.join(root, "pair/base"),
      home = path.join(root, "home");
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(path.join(root, "pair/.cargo"), { recursive: true });
    fs.mkdirSync(path.join(home, ".cargo"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "pair/.cargo/config.toml"),
      "[net]\ngit-fetch-with-cli = true\n",
    );
    fs.writeFileSync(path.join(home, ".cargo/config"), "[build]\njobs = 2\n");
    const before = effectiveCargoConfigs([source], home);
    assert.ok(
      before.some(
        (row) => row.path === fs.realpathSync(path.join(root, "pair/.cargo/config.toml")),
      ),
    );
    assert.ok(before.some((row) => row.path === fs.realpathSync(path.join(home, ".cargo/config"))));
    fs.writeFileSync(path.join(home, ".cargo/config"), "[build]\njobs = 3\n");
    assert.notDeepEqual(effectiveCargoConfigs([source], home), before);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
test("pinned toolchain incremental zero is preserved and receipted while other controls are refused", async () => {
  const { assertNormalCompilerEnvironment } = await import("./build-environment.ts");
  assertNormalCompilerEnvironment({ CARGO_INCREMENTAL: "0" });
  for (const value of ["1", "true", "00", "0 ", "0\n"])
    assert.throws(() => assertNormalCompilerEnvironment({ CARGO_INCREMENTAL: value }));
  for (const key of ["RUSTFLAGS", "RUSTC_WRAPPER", "CARGO_PROFILE_RELEASE_LTO"])
    assert.throws(() => assertNormalCompilerEnvironment({ CARGO_INCREMENTAL: "0", [key]: "0" }));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "functional-incremental-unit-"));
  try {
    const moduleUrl = new URL("./build-environment.ts", import.meta.url).href;
    const script = `import { prepareBuildEnvironment } from ${JSON.stringify(moduleUrl)};
      process.stdout.write(JSON.stringify(prepareBuildEnvironment(${JSON.stringify(root)}, ${JSON.stringify(path.join(root, "proof"))}, true)));`;
    const result = object(
      parseJson(
        execFileSync(process.execPath, ["--input-type=module", "-e", script], {
          env: {
            HOME: root,
            PATH: process.env.PATH,
            CARGO_HOME: path.join(root, "cargo"),
            CARGO_INCREMENTAL: "0",
          },
          encoding: "utf8",
        }),
      ),
    );
    assert.equal(object(result.environment).CARGO_INCREMENTAL, "0");
    const receipt = object(result.receipt);
    assert.equal(object(receipt.compilerAndLinkerEnvironment).CARGO_INCREMENTAL, "0");
    assert.equal(object(receipt.inheritedAllowlistedEnvironment).CARGO_INCREMENTAL, "0");
    const policy = object(receipt.incrementalPolicy);
    assert.equal(policy.acceptedNonemptyValue, "0");
    assert.equal(policy.action, "dtolnay/rust-toolchain@d1031067263f94b142dd6c0ce24c5eb9d02d52a0");
    assert.equal(policy.actionBlob, "744b29c21b56922b6a180c476be09dc511fbe716");
    assert.deepEqual(readJson(path.join(root, "proof/build-environment.json")), receipt);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("provider receipt identifies actual lock-authenticated Linux x64 bytes", async () => {
  const { verifyProviderBytes } = await import("./provider.ts");
  const binary = fs.readFileSync(path.join(ROOT, "provider-bytes/tsc-linux-x64")),
    manifest = fs.readFileSync(path.join(ROOT, "provider-bytes/package.json"));
  verifyProviderBytes(binary, manifest, plan.provider, plan.runtime.corsaSha256);
  assert.equal(binary.subarray(0, 4).toString("hex"), "7f454c46");
  assert.equal(binary.readUInt16LE(18), 62);
  const changed = Buffer.from(binary);
  changed[0] = 0;
  assert.throws(() =>
    verifyProviderBytes(changed, manifest, plan.provider, plan.runtime.corsaSha256),
  );
  const foreign = Buffer.from(
    JSON.stringify({
      name: "@typescript/typescript-darwin-arm64",
      version: "7.0.2",
      os: ["darwin"],
      cpu: ["arm64"],
    }),
  );
  assert.throws(() =>
    verifyProviderBytes(binary, foreign, plan.provider, plan.runtime.corsaSha256),
  );
});
test("per-role profile receipts refuse relabelled ci-opt binaries as release", async () => {
  const { validateProfileReceipt } = await import("./build-receipt.ts");
  const ci = {
    profile: "ci-opt",
    command: [
      "cargo",
      "build",
      "--profile",
      "ci-opt",
      'profile.ci-opt.lto="thin"',
      "profile.ci-opt.codegen-units=16",
    ],
    glibcVerification: null,
    zig: null,
    cargoZigbuild: null,
  };
  validateProfileReceipt(ci, "ci-opt");
  assert.throws(() => validateProfileReceipt(ci, "release"));
  assert.throws(() => validateProfileReceipt({ ...ci, profile: "release" }, "release"));
  const release = {
    profile: "release",
    command: [
      "cargo",
      "zigbuild",
      "--release",
      "--target",
      "x86_64-unknown-linux-gnu.2.17",
      'profile.release.lto="fat"',
      "profile.release.codegen-units=1",
    ],
    zig: "unit-only-version",
    cargoZigbuild: "unit-only-version",
    glibcVerification: {
      status: 0,
      stdout: "",
      command: ["node", "tools/ci/commands/github/verify-glibc-symbols.ts", "/unit/binary"],
      verifierSha256: "a".repeat(64),
    },
  };
  validateProfileReceipt(release, "release");
  assert.throws(() =>
    validateProfileReceipt(
      { ...release, glibcVerification: { ...release.glibcVerification, status: 1 } },
      "release",
    ),
  );
});
