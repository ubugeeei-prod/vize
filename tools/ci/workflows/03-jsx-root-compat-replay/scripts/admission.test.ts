/** Synthetic receipt controls only; the tiny ELF marker is never loaded as NAPI. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { admit, sha } from "./admission.ts";

function fixture(
  directory: string,
  mutate: (
    receipt: Record<string, any>,
    rows: Record<string, any>[],
    addon: Buffer,
  ) => void = () => {},
) {
  const root = "/original/runner/vize",
    native = root + "/npm/native",
    revision = "1".repeat(40),
    token = "a".repeat(32);
  const image = {
    id: "fixture-not-native",
    sourceIdentity: { head: revision, tree: "2".repeat(40) },
    artifactId: 9,
    archiveSha256: "3".repeat(64),
  };
  const addon = Buffer.alloc(64);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]).copy(addon);
  const cargo = {
    reason: "compiler-artifact",
    target: {
      name: "vize_vitrine",
      kind: ["cdylib", "rlib"],
      src_path: root + "/crates/vize_vitrine/src/lib.rs",
    },
    features: ["default", "glyph", "legacy", "napi"],
    fresh: false,
    profile: {
      opt_level: "0",
      debuginfo: "line-tables-only",
      debug_assertions: true,
      overflow_checks: true,
      test: false,
    },
    filenames: [root + "/target/debug/libvize_vitrine.so"],
  };
  const rows = [
    cargo,
    { reason: "build-finished", success: true },
    {
      reason: "build-script-executed",
      package_id: "path+file://" + root + "/crates/vize_vitrine#0.474.0",
      env: [
        ["VIZE_NATIVE_BUILD_TOKEN", token],
        ["VIZE_PLUGIN_HOST_BUILD_ID", revision + ":fixture"],
      ],
    },
  ];
  const environment = Object.fromEntries(
    [
      "CARGO",
      "CARGO_TARGET_DIR",
      "CARGO_BUILD_TARGET",
      "CARGO_BUILD_JOBS",
      "RUSTFLAGS",
      "CARGO_ENCODED_RUSTFLAGS",
      "CC",
      "CXX",
      "SDKROOT",
    ].map((key) => [key, null]),
  );
  const receipt = {
    schema: "vize.public-native-formatter-build",
    version: 2,
    source: image.sourceIdentity,
    environment: { before: environment, after: environment },
    process: {
      command: [
        "pnpm",
        "exec",
        "napi",
        "build",
        "--platform",
        "--manifest-path",
        "../../crates/vize_vitrine/Cargo.toml",
        "-p",
        "vize_vitrine",
        "--features",
        "napi,legacy",
        "--output-dir",
        native + "/.artifacts/native",
        "--no-js",
        "--",
        "--message-format=json-render-diagnostics",
        "--locked",
        "--config",
        'profile.dev.debug="line-tables-only"',
      ],
      exitStatus: 0,
      signal: null,
      error: null,
      stdout: {},
      stderr: {},
    },
    emitted: { cargo, filename: cargo.filenames[0] },
    generated: { name: "vize-vitrine.linux-x64-gnu.node", sha256: sha(addon) },
    frozen: {
      path: native + "/.artifacts/native/formatter-history/formatter-observe.node",
      sha256: sha(addon),
    },
    toolchain: {
      node: "v24.14.0",
      provider: { before: { fixture: "historical only" } },
      after: {
        phase: "producer-after-build",
        qualified: true,
        images: { fixture: "historical only" },
      },
    },
  };
  mutate(receipt, rows, addon);
  const stdout = Buffer.from(rows.map((row) => JSON.stringify(row)).join("\n") + "\n"),
    stderr = Buffer.alloc(0);
  for (const [name, bytes] of [
    ["stdout", stdout],
    ["stderr", stderr],
  ] as const) {
    receipt.process[name] = { base64: bytes.toString("base64"), sha256: sha(bytes) };
    writeFileSync(join(directory, `cargo.${name}.bin`), bytes);
  }
  writeFileSync(join(directory, "build-receipt.json"), JSON.stringify(receipt));
  writeFileSync(join(directory, "formatter-observe.node"), addon);
  return image;
}

test("synthetic original source/Cargo/member custody binds token and exact byte hashes", () => {
  const directory = mkdtempSync(join(tmpdir(), "jsx-replay-admission-"));
  try {
    const result = admit(fixture(directory), directory);
    assert.equal(result.expectedToken, "a".repeat(32));
    assert.equal(result.imageBytes, 64);
    assert.equal(result.physicalExportPending, true);
  } finally {
    rmSync(directory, { recursive: true });
  }
});
test("changed schema/process/profile/freshness/token/member/source cannot acquire admission", () => {
  for (const mutate of [
    (receipt: Record<string, any>) => {
      receipt.version = 1;
    },
    (receipt: Record<string, any>) => {
      receipt.process.exitStatus = 1;
    },
    (_: Record<string, any>, rows: Record<string, any>[]) => {
      rows[0]!.profile.opt_level = "3";
    },
    (_: Record<string, any>, rows: Record<string, any>[]) => {
      rows[0]!.fresh = true;
    },
    (_: Record<string, any>, rows: Record<string, any>[]) => {
      rows[2]!.env = [];
    },
    (_: Record<string, any>, _rows: Record<string, any>[], addon: Buffer) => {
      addon[12] = 1;
    },
    (receipt: Record<string, any>) => {
      receipt.generated.sha256 = "f".repeat(64);
    },
    (receipt: Record<string, any>) => {
      receipt.source = { head: "f".repeat(40) };
    },
  ]) {
    const directory = mkdtempSync(join(tmpdir(), "jsx-replay-refuse-"));
    try {
      const image = fixture(directory, mutate);
      assert.throws(() => admit(image, directory));
    } finally {
      rmSync(directory, { recursive: true });
    }
  }
});
