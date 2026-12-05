// All fabricated Cargo/ELF/packet objects below are contract controls only.
// They are never product observations or frozen expected public outputs.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  BASE,
  HEAD,
  BASE_TREE,
  HEAD_TREE,
  EXAMPLE,
  OVERLAY,
  TRIPLE,
  sha,
  loadSpec,
  validatePacket,
  validateElf,
  validateBuild,
  assertRustControl,
  freezeOldWitness,
  compareHeadPacket,
  physicalDirectory,
  assertPhysicalFileDigest,
  assertOrdinaryCompilerEnvironment,
  rustcArguments,
} from "./contract.mjs";
import { preserveExecutable } from "./controller.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)),
  spec = loadSpec(here);
const copy = (value) => structuredClone(value);
function elf() {
  const bytes = Buffer.alloc(256);
  bytes.set([127, 69, 76, 70, 2, 1, 1]);
  bytes.writeUInt16LE(3, 16);
  bytes.writeUInt16LE(62, 18);
  bytes.writeUInt32LE(1, 20);
  bytes.writeBigUInt64LE(64n, 32);
  bytes.writeUInt16LE(64, 52);
  bytes.writeUInt16LE(56, 54);
  bytes.writeUInt16LE(1, 56);
  bytes.writeUInt32LE(1, 64);
  bytes.writeUInt32LE(5, 68);
  bytes.writeBigUInt64LE(0n, 72);
  bytes.writeBigUInt64LE(256n, 96);
  bytes.writeBigUInt64LE(256n, 104);
  return bytes;
}
function fixture(role = "base", kind = "capture") {
  const source = `/source/${role}`,
    target = `/targets/${role}`;
  const name =
    kind === "capture"
      ? EXAMPLE
      : kind === "new-tests"
        ? spec.freeze.newTests.target
        : "vize_canon";
  const binding = {
    role,
    kind,
    source_sha: role === "base" ? BASE : HEAD,
    source_tree: role === "base" ? BASE_TREE : HEAD_TREE,
    source_root: source,
    target_root: target,
    executable: `${target}/${TRIPLE}/ci/${kind === "capture" ? "examples" : "deps"}/${name}`,
    retained: `/retained/${role}-${kind}.elf`,
    rustc_path: "/toolchains/1.100.0-x86_64-unknown-linux-gnu/bin/rustc",
  };
  const artifact = {
    reason: "compiler-artifact",
    fresh: false,
    executable: binding.executable,
    manifest_path: `${source}/crates/vize_canon/Cargo.toml`,
    package_id: `path+file://${source}/crates/vize_canon#0.474.0`,
    features: ["default", "native"],
    profile: {
      opt_level: "0",
      debuginfo: 0,
      debug_assertions: true,
      overflow_checks: true,
      test: kind !== "capture",
    },
    target: {
      name,
      kind: [kind === "capture" ? "example" : kind === "new-tests" ? "test" : "lib"],
      crate_types: [kind === "capture" ? "bin" : "lib"],
      src_path: `${source}/${kind === "capture" ? OVERLAY : kind === "new-tests" ? `crates/vize_canon/tests/${name}.rs` : "crates/vize_canon/src/lib.rs"}`,
    },
  };
  const command = `Running \`${binding.rustc_path} --crate-name ${name} --target ${TRIPLE} -C codegen-units=256 --cfg 'feature="default"' --cfg 'feature="native"'${kind === "capture" ? "" : " --test source.rs"}\``;
  return {
    binding,
    rows: [artifact, { reason: "build-finished", success: true }],
    command,
    bytes: elf(),
  };
}
const build = (value) => validateBuild(spec, value.binding, value.rows, value.command, value.bytes);
function syntheticPacket() {
  return {
    schema: "vize.canon.template-directive-public-packets",
    version: 1,
    scope: spec.input.scope,
    rows: spec.input.cases.map((input) => ({
      id: input.id,
      originalInput: copy(input),
      publicDiagnosticPacket: input.finished.map((diagnostic) => ({
        start: diagnostic.start,
        end: diagnostic.end,
        code: diagnostic.code,
        severity: diagnostic.severity,
        message: diagnostic.message,
        origin: { kind: "Checker", payload: copy(diagnostic.payload) },
      })),
      markupObservations: {
        scope: "isolated supplied templateBody; no SFC selection or native completion authority",
        legacy: {
          fullErrors: "[]",
          refusesWholeTemplate: false,
          originalExactInterpolationSpans: [],
        },
        l1AuthoredDiagnostics: {
          fullErrors: "[]",
          hasReportedErrors: false,
          rawInterpolationSpans: [],
        },
        l1Component: {
          fullErrors: "[]",
          unsupportedHeads: "[]",
          hasReportedErrors: false,
          rawInterpolationSpans: [],
        },
      },
    })),
  };
}
const bytes = (value) => Buffer.from(JSON.stringify(value));

test("an import or nonapproved entry cannot build or execute a product", async () => {
  const { main } = await import("./controller.mjs");
  await assert.rejects(main([]), /only the reviewed --actions entry/u);
});

test("all frozen 81 inputs retain all13 original source families", () => {
  assert.equal(spec.input.cases.length, 81);
  assert.equal(spec.freeze.originalTests.names.length, 13);
  assert.equal(spec.freeze.newTests.names.length, 6);
  assert.equal(
    spec.freeze.selectedSources.base["crates/vize_canon/tests/template_directive_program_owner.rs"],
    null,
  );
  assert(
    spec.freeze.selectedSources.head["crates/vize_canon/tests/template_directive_program_owner.rs"],
  );
});

test("every full packet field and all81 original inputs survive envelope validation", () => {
  validatePacket(bytes(syntheticPacket()), spec);
});

test("a missing row, changed source, offset, scope or original diagnostic is refused", () => {
  const mutations = [
    (packet) => packet.rows.pop(),
    (packet) => {
      packet.rows[0].id = "narrowed";
    },
    (packet) => {
      packet.rows[0].originalInput.source += " ";
    },
    (packet) => {
      packet.rows[0].originalInput.finished[0].start++;
    },
    (packet) => {
      packet.scope = "native acceptance";
    },
  ];
  for (const mutation of mutations) {
    const packet = syntheticPacket();
    mutation(packet);
    assert.throws(() => validatePacket(bytes(packet), spec));
  }
});

test("dropping a public diagnostic field or origin payload never passes", () => {
  for (const field of ["start", "end", "code", "severity", "message", "origin"]) {
    const packet = syntheticPacket();
    delete packet.rows[0].publicDiagnosticPacket[0][field];
    assert.throws(() => validatePacket(bytes(packet), spec));
  }
  const packet = syntheticPacket();
  delete packet.rows[0].publicDiagnosticPacket[0].origin.payload;
  assert.throws(() => validatePacket(bytes(packet), spec));
});

test("out-of-source public spans and forged original markup spans refuse", () => {
  const packet = syntheticPacket();
  packet.rows[0].publicDiagnosticPacket[0].end = 1e9;
  assert.throws(() => validatePacket(bytes(packet), spec));
  const markup = syntheticPacket();
  markup.rows[0].markupObservations.l1Component.rawInterpolationSpans.push({
    start: 0,
    end: 2,
    rawTrimmed: "forged",
  });
  assert.throws(() => validatePacket(bytes(markup), spec));
});

test("partial JSON, extra framing and extra product fields refuse", () => {
  const packet = bytes(syntheticPacket());
  assert.throws(() => validatePacket(packet.subarray(0, packet.length - 1), spec));
  assert.throws(() => validatePacket(Buffer.concat([packet, Buffer.from("\n")]), spec));
  const extended = syntheticPacket();
  extended.nativeAcceptance = 1;
  assert.throws(() => validatePacket(bytes(extended), spec));
});

test("five reviewed Cargo/ELF build identities accept only their own source target", () => {
  for (const [role, kind] of [
    ["base", "original-tests"],
    ["base", "capture"],
    ["head", "original-tests"],
    ["head", "new-tests"],
    ["head", "capture"],
  ])
    assert(build(fixture(role, kind)));
});

test("mixed source tree, package root, feature, profile or cached ELF refuses", () => {
  const mutations = [
    (value) => {
      value.binding.source_sha = HEAD;
    },
    (value) => {
      value.binding.source_tree = HEAD_TREE;
    },
    (value) => {
      value.rows[0].manifest_path = "/unrelated/Cargo.toml";
    },
    (value) => {
      value.rows[0].features.push("profiling");
    },
    (value) => {
      value.rows[0].fresh = true;
    },
    (value) => {
      value.rows[0].profile.opt_level = "3";
    },
    (value) => {
      value.rows[0].profile.test = true;
    },
    (value) => {
      value.rows[0].target.src_path = "/foreign/observer.rs";
    },
    (value) => {
      value.rows.push(copy(value.rows[0]));
    },
    (value) => {
      value.rows.at(-1).success = false;
    },
    (value) => {
      value.command += " -C target-cpu=native";
    },
    (value) => {
      value.command += " --cfg instrumented";
    },
  ];
  for (const mutation of mutations) {
    const value = fixture();
    mutation(value);
    assert.throws(() => build(value));
  }
});

test("wrong ELF machine, missing load range or nonexecutable image refuses", () => {
  for (const mutation of [
    (value) => value.fill(0, 0, 4),
    (value) => value.writeUInt16LE(183, 18),
    (value) => value.writeUInt16LE(0, 56),
    (value) => value.writeUInt32LE(4, 68),
    (value) => value.writeBigUInt64LE(99999n, 96),
  ]) {
    const image = elf();
    mutation(image);
    assert.throws(() => validateElf(image));
  }
});

test("only two identical complete OLD executable packets mint a private witness", () => {
  const old = build(fixture()),
    packet = bytes(syntheticPacket());
  const witness = freezeOldWitness(spec, old, packet, packet);
  assert.equal(witness.source_sha, BASE);
  assert.equal(witness.packet_sha256, sha(packet));
  assert.equal(typeof witness.bytes, "number", "the mutable expected Buffer is never exposed");
  assert.throws(() => freezeOldWitness(spec, build(fixture("head")), packet, packet));
  const changed = syntheticPacket();
  changed.rows[0].publicDiagnosticPacket[0].message += " changed";
  assert.throws(() => freezeOldWitness(spec, old, packet, bytes(changed)));
});

test("head cannot author its oracle or change any whole packet field", () => {
  const packet = bytes(syntheticPacket()),
    old = build(fixture()),
    head = build(fixture("head"));
  const witness = freezeOldWitness(spec, old, packet, packet);
  assert.equal(compareHeadPacket(spec, witness, head, packet).cases, 81);
  assert.throws(() =>
    compareHeadPacket(spec, { source_sha: BASE, packet_sha256: sha(packet) }, head, packet),
  );
  for (const mutation of [
    (value) => value.rows[0].publicDiagnosticPacket.pop(),
    (value) => {
      value.rows[0].publicDiagnosticPacket[0].origin.payload.case = "head-derived";
    },
    (value) => {
      value.rows[0].markupObservations.legacy.refusesWholeTemplate = true;
    },
    (value) => {
      value.rows[0].markupObservations.l1Component.fullErrors = "changed complete diagnostics";
    },
  ]) {
    const changed = syntheticPacket();
    mutation(changed);
    assert.throws(() => compareHeadPacket(spec, witness, head, bytes(changed)));
  }
});

test("all original test names, counts and successful nonignored verdicts are mandatory", () => {
  const names = spec.freeze.originalTests.names,
    prefix = spec.freeze.originalTests.prefix;
  const stdout = `running 13 tests\n${names.map((name) => `test ${prefix}${name} ... ok`).join("\n")}\ntest result: ok. 13 passed; 0 failed; 0 ignored; 0 measured; 900 filtered out;\n`;
  assertRustControl(stdout, names, prefix);
  assert.throws(() => assertRustControl(stdout.replace("13 passed", "12 passed"), names, prefix));
  assert.throws(() => assertRustControl(stdout.replace("0 ignored", "1 ignored"), names, prefix));
  assert.throws(() => assertRustControl(stdout.replace(names[0], "renamed_oracle"), names, prefix));
});

function files(run) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "canon-functional-physical-")),
  );
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("actual executable bytes are retained before a metadata rejection", () => {
  files((root) => {
    const source = path.join(root, "actual.elf"),
      retained = path.join(root, "retained.elf");
    fs.writeFileSync(source, elf());
    const saved = preserveExecutable(source, root, retained);
    const value = fixture();
    value.rows[0].profile.opt_level = "3";
    assert.throws(() => build(value));
    assert.equal(saved.sha256, sha(fs.readFileSync(retained)));
    assert.equal(saved.sha256, sha(fs.readFileSync(source)));
    assert.equal(saved.bytes, 256);
  });
});

test("execution and retained copies each refuse a real subsequent byte mutation", () => {
  files((root) => {
    const source = path.join(root, "actual.elf"),
      retained = path.join(root, "retained.elf");
    fs.writeFileSync(source, elf());
    const saved = preserveExecutable(source, root, retained);
    fs.appendFileSync(source, "changed");
    assert.throws(() => assertPhysicalFileDigest(source, saved.sha256));
    fs.appendFileSync(retained, "changed");
    assert.throws(() => assertPhysicalFileDigest(retained, saved.sha256));
  });
});

test("top-level and parent symlinks cannot substitute a same-byte source checkout", () => {
  files((root) => {
    const actual = path.join(root, "actual"),
      link = path.join(root, "link");
    fs.mkdirSync(actual);
    fs.mkdirSync(path.join(actual, "nested"));
    fs.symlinkSync(actual, link, "dir");
    assert.throws(() => physicalDirectory(link));
    assert.throws(() => physicalDirectory(path.join(link, "nested")));
    assert.equal(physicalDirectory(actual), actual);
  });
});

test("peer exact opt-level append reproduction is refused without changing ci metadata", () => {
  const value = fixture();
  value.command += " -C opt-level=3";
  assert.equal(value.rows[0].profile.opt_level, "0");
  assert.throws(() => build(value));
});

test("peer exact debug-assertions append reproduction is refused without changing ci metadata", () => {
  const value = fixture();
  value.command += " -C debug-assertions=off";
  assert.equal(value.rows[0].profile.debug_assertions, true);
  assert.throws(() => build(value));
});

test("peer exact codegen-units append reproduction is refused without changing ci metadata", () => {
  const value = fixture();
  value.command += " -C codegen-units=1";
  assert(value.command.includes("-C codegen-units=256"));
  assert.throws(() => build(value));
});

test("ordinary ci admits absent defaults or sole explicit values and attached or long codegen syntax", () => {
  for (const units of [
    "-C codegen-units=256",
    "-Ccodegen-units=256",
    "--codegen codegen-units=256",
    "--codegen=codegen-units=256",
    "-C 'codegen-units=256'",
  ]) {
    const value = fixture();
    value.command = value.command.replace("-C codegen-units=256", units);
    assert(build(value));
    value.command =
      value.command.slice(0, -1) +
      " -C opt-level=0 -Cdebug-assertions=on -C debuginfo=0 -Coverflow-checks=on`";
    assert(build(value));
  }
});

test("actual in-command contradictory and duplicate codegen values cannot override ordinary ci", () => {
  for (const extra of [
    "-C opt-level=3",
    "-Copt-level=3",
    "--codegen=opt-level=3",
    "-C opt_level=3",
    "-O",
    "-C debug-assertions=off",
    "-Cdebug-assertions=off",
    "--codegen debug_assertions=off",
    "-C codegen-units=1",
    "-Ccodegen-units=1",
    "--codegen=codegen-units=1",
    "-C codegen-units=256",
    "-Ccodegen_units=256",
    "-C opt-level=0 -Copt-level=0",
    "-C debug-assertions=on -Cdebug-assertions=on",
    "-C debuginfo=2",
    "-g",
    "-Coverflow-checks=off",
    "-Clto=thin",
    "-Ctarget-cpu=native",
    "--codegen=target-feature=+avx2",
  ]) {
    const value = fixture();
    value.command = value.command.slice(0, -1) + ` ${extra}\``;
    assert.throws(() => build(value), extra);
  }
});

test("documented compiler wrapper config aliases and target or profile environment overrides refuse", () => {
  assertOrdinaryCompilerEnvironment({});
  assertOrdinaryCompilerEnvironment({
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "12",
    RUSTUP_TOOLCHAIN: "1.100.0",
  });
  for (const name of [
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "RUSTC",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "CARGO_BUILD_RUSTFLAGS",
    "CARGO_BUILD_RUSTC",
    "CARGO_BUILD_RUSTC_WRAPPER",
    "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
    "CARGO_TARGET_AARCH64_APPLE_DARWIN_RUSTFLAGS",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER",
    "CARGO_PROFILE_CI_OPT_LEVEL",
    "CARGO_PROFILE_CI_BUILD_OVERRIDE_OPT_LEVEL",
    "CARGO_PROFILE_DEV_DEBUG_ASSERTIONS",
    "CARGO_BUILD_TARGET",
    "CARGO_BUILD_TARGET_DIR",
    "CARGO_TARGET_DIR",
    "CARGO_BUILD_BUILD_DIR",
    "CARGO_BUILD_INCREMENTAL",
    "CARGO_INCREMENTAL",
  ])
    assert.throws(() => assertOrdinaryCompilerEnvironment({ [name]: "1" }), name);
});

test("quoted Cargo data cannot masquerade as codegen and malformed or wrapped command lines refuse", () => {
  const value = fixture();
  value.command = value.command.replace(
    "Running `",
    "Running `DESCRIPTION='-C opt-level=3' EMPTY='' ",
  );
  assert(build(value));
  assert(rustcArguments(value.command, value.binding.rustc_path).includes("codegen-units=256"));
  for (const alter of [
    (command) => command.replace("Running `", "Running `/unreviewed/wrapper "),
    (command) => command.slice(0, -1),
    (command) => command.slice(0, -1) + " -C 'opt-level=0`",
    (command) => command.slice(0, -1) + " -C`",
  ]) {
    const malformed = fixture();
    malformed.command = alter(malformed.command);
    assert.throws(() => build(malformed));
  }
});
