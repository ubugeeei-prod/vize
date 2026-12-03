import assert from "node:assert/strict";
import { actualArtifact, cargoRows } from "../.product-diagnostics/contract.ts";
import { parseCargoBuildOutput } from "../.qualification/release-cargo-output.ts";
import { Evidence } from "./evidence.ts";
import { expected, type ArtifactPolicy } from "./policy.ts";
import { object } from "./state.ts";
export function normalArgs(lane: ArtifactPolicy["lane"]): string[] {
  if (lane === "kernel")
    return [
      "test",
      "--locked",
      "--profile",
      "ci-opt",
      "-p",
      "vize",
      "--lib",
      "--no-run",
      "--message-format=json-render-diagnostics",
    ];
  if (lane === "release")
    return [
      "build",
      "--locked",
      "--release",
      "-vv",
      "-p",
      "vize",
      "--bin",
      "vize",
      "--message-format=json-render-diagnostics",
    ];
  assert.equal(lane, "ci-opt");
  return [
    "build",
    "--locked",
    "--profile",
    "ci-opt",
    "-p",
    "vize",
    "--message-format=json-render-diagnostics",
    "--config",
    'profile.ci-opt.inherits="release"',
    "--config",
    'profile.ci-opt.lto="thin"',
    "--config",
    "profile.ci-opt.codegen-units=16",
    "--config",
    'profile.ci-opt.package.vize.strip="symbols"',
  ];
}
export function codegen(e: Evidence, policy: ArtifactPolicy, jobLog: string) {
  assert(policy.lane !== "fx4" && policy.lane !== "ref-value");
  const manifest = expected("codegen");
  assert.deepEqual(e.json("evidence/manifest.json"), manifest);
  assert(Array.isArray(manifest.sources));
  const selected =
    policy.lane === "kernel"
      ? manifest.sources.slice(1)
      : [manifest.sources[0], manifest.sources[2]];
  assert.equal(selected.length, 2);
  const profile = policy.lane === "release" ? "release" : "ci-opt",
    isTest = policy.lane === "kernel",
    args = normalArgs(policy.lane),
    names = ["rust-version", "effective-rustc", "objdump-version", "readelf-version", "nm-version"],
    elfs = [];
  const rust = e.process("rust-version");
  assert.equal(rust.executable, "rustc");
  assert.deepEqual(rust.args, ["--version", "--verbose"]);
  assert(e.text("evidence/rust-version.stdout").startsWith("rustc 1.100.0 "));
  const compiler = e.process("effective-rustc");
  assert.equal(compiler.executable, "rustup");
  assert.deepEqual(compiler.args, ["which", "--toolchain", "1.100.0", "rustc"]);
  const compilerImage = e.json("evidence/effective-rustc.json");
  assert(String(compilerImage.path).endsWith("/bin/rustc"));
  assert(e.text("evidence/effective-rustc.stdout").trim().endsWith("/bin/rustc"));
  assert.match(String(compilerImage.sha256), /^[a-f0-9]{64}$/u);
  assert(typeof compilerImage.bytes === "number" && compilerImage.bytes > 0);
  for (const tool of ["objdump", "readelf", "nm"]) {
    const p = e.process(tool + "-version");
    assert.equal(p.executable, tool);
    assert.deepEqual(p.args, ["--version"]);
  }
  const environment: unknown = JSON.parse(e.text("evidence/compiler-environment.json"));
  assert(Array.isArray(environment));
  for (const row of environment) {
    object(row);
    assert.equal(row.value, null, "original ordinary compiler override");
  }
  let sourceImages = 0;
  for (const value of selected) {
    object(value);
    assert(typeof value.role === "string" && typeof value.source === "string");
    sourceImages += e.source(`evidence/${value.role}/source/`, value);
    const role = value.role,
      receipt = e.json(`evidence/${role}-ordinary-custody.json`);
    assert.equal(receipt.source, value.source);
    assert.equal(receipt.profile, profile);
    assert.deepEqual(receipt.args, args);
    const build = e.process(role + "-normal-build");
    names.push(role + "-normal-build");
    assert.equal(build.executable, "cargo");
    assert.deepEqual(build.args, args);
    assert(String(build.cwd).endsWith("/" + role));
    object(build.environment);
    const root: string = String(build.cwd).slice(0, -role.length - 1),
      target: string = `${root}/codegen-target-${policy.lane}-${role}`;
    assert.equal(build.environment.CARGO_TARGET_DIR, target);
    const stdout = e.text(`evidence/${role}-normal-build.stdout`),
      rows = policy.lane === "release" ? parseCargoBuildOutput(stdout).rows : cargoRows(stdout);
    if (policy.lane === "release")
      assert.deepEqual(
        e.json(`evidence/${role}-release-classification.json`),
        parseCargoBuildOutput(stdout),
      );
    const artifact = actualArtifact(rows, "vize", isTest, profile, ["default", "glyph", "maestro"]);
    assert.deepEqual(receipt.artifact, artifact);
    object(receipt.normal);
    assert.equal(receipt.normal.original, artifact.executable);
    assert(String(artifact.executable).startsWith(target + "/"));
    const image = e.image(receipt.normal.retained);
    assert.equal(image.name, `evidence/elf/${role}-normal`);
    elfs.push(image);
    for (const [kind, tool, flags] of [
      ["sections", "readelf", ["-aW"]],
      ["assembly", "objdump", ["-drw"]],
    ] as const) {
      const label = `${role}-ordinary-${kind}`,
        p = e.process(label);
      names.push(label);
      assert.equal(p.executable, tool);
      object(receipt.normal.retained);
      assert.deepEqual(p.args, [...flags, receipt.normal.retained.path]);
      assert.equal(e.row(`evidence/${label}.stderr`).bytes, 0);
    }
  }
  const first = selected[0];
  object(first);
  const role = String(first.role),
    aux = e.process(role + "-symbolized-build");
  names.push(role + "-symbolized-build");
  assert.equal(aux.executable, "cargo");
  const config = `profile.${profile}.package.vize.strip="none"`,
    auxArgs = args.includes('profile.ci-opt.package.vize.strip="symbols"')
      ? args.map((a) => (a === 'profile.ci-opt.package.vize.strip="symbols"' ? config : a))
      : [...args, "--config", config];
  assert.deepEqual(aux.args, auxArgs);
  const auxText = e.text(`evidence/${role}-symbolized-build.stdout`),
    auxArtifact = actualArtifact(
      policy.lane === "release" ? parseCargoBuildOutput(auxText).rows : cargoRows(auxText),
      "vize",
      isTest,
      profile,
      ["default", "glyph", "maestro"],
    );
  const normal = e.json(`evidence/${role}-ordinary-custody.json`);
  object(normal.normal);
  const firstBuild = e.process(role + "-normal-build");
  assert.equal(aux.cwd, firstBuild.cwd);
  object(aux.environment);
  object(firstBuild.environment);
  assert.equal(aux.environment.CARGO_TARGET_DIR, firstBuild.environment.CARGO_TARGET_DIR);
  assert(String(auxArtifact.executable).startsWith(String(aux.environment.CARGO_TARGET_DIR) + "/"));
  const auxImage = e.row(`evidence/elf/${role}-symbolized`);
  assert(auxImage.elf);
  elfs.push(auxImage);
  assert.deepEqual(e.processNames(), names.sort());
  for (const name of names) {
    const p = e.process(name);
    object(p.environment);
    assert.equal(p.environment.RUSTUP_TOOLCHAIN, "1.100.0");
    assert.equal(p.environment.CARGO_BUILD_JOBS, "16");
    assert.equal(p.environment.CARGO_INCREMENTAL, "0");
    for (const key of [
      "RUSTFLAGS",
      "CARGO_ENCODED_RUSTFLAGS",
      "RUSTC_WRAPPER",
      "RUSTC_WORKSPACE_WRAPPER",
      "CORSA_PATH",
      "VIZE_TEST_TSGO_PATH",
      "VIZE_TEST_REQUIRE_TSGO",
      "VIZE_TEST_DISABLE_TSGO",
      "INSTA_UPDATE",
    ])
      assert.equal(p.environment[key], null);
  }
  assert.deepEqual(
    [...e.members.values()]
      .filter((r) => r.elf)
      .map((r) => r.name)
      .sort(),
    elfs.map((r) => r.name).sort(),
  );
  assert.equal(elfs.length, 3);
  assert(!e.members.has("evidence/receipt.json"));
  assert(
    ![...e.members.keys()].some(
      (name) =>
        name.endsWith("-text-equivalence.json") ||
        name.includes("-symbolized-assembly.") ||
        name.includes("-symbolized-symbols."),
    ),
    "later annotation stage cannot be invented",
  );
  fatalContext(policy, jobLog);
  return {
    scope: "fresh historical diagnostic bytes only, no measurement reconstruction or annotation",
    lane: policy.lane,
    profile,
    sourceImages,
    processes: names.length,
    elfs,
    recordedCompiler: compilerImage,
    expectedAddressRefusal: { ordinary: policy.ordinaryVA, auxiliary: policy.auxiliaryVA },
    annotationAdmitted: false,
  };
}

export function fatalContext(policy: ArtifactPolicy, jobLog: string): void {
  assert(jobLog.includes("AssertionError [ERR_ASSERTION]"));
  assert(
    jobLog.includes("at sameText (") &&
      jobLog.includes("contract.ts:237:") &&
      jobLog.includes("run-codegen.ts:166:"),
  );
  for (const [key, number] of [
    ["actual", policy.auxiliaryVA],
    ["expected", policy.ordinaryVA],
  ] as const) {
    assert(typeof number === "number");
    assert.equal([...jobLog.matchAll(new RegExp(`${key}:\\s*${number}n`, "gu"))].length, 1);
  }
  assert(!jobLog.includes("ERR_STRING_TOO_LONG"));
}
