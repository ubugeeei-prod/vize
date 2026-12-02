import assert from "node:assert/strict";
import test from "node:test";
import { parseCargoBuildOutput } from "./release-cargo-output.ts";
const target = {
  kind: ["bin"],
  crate_types: ["bin"],
  name: "vize",
  src_path: "/source/src/main.rs",
  edition: "2024",
};
const artifact = {
  reason: "compiler-artifact",
  package_id: "path+file:///source#vize@0.474.0",
  manifest_path: "/source/Cargo.toml",
  target,
  profile: { opt_level: "3", test: false, debug_assertions: false, overflow_checks: false },
  fresh: false,
  features: ["native"],
  filenames: ["/target/release/vize"],
  executable: "/target/release/vize",
};
const message = {
  reason: "compiler-message",
  package_id: artifact.package_id,
  manifest_path: artifact.manifest_path,
  target,
  message: {
    level: "warning",
    message: "retained compiler diagnostic",
    rendered: "full original rendered diagnostic",
  },
};
const executed = (name = "dragonbox_ecma", version = "0.1.12") => ({
  reason: "build-script-executed",
  package_id: `registry+https://github.com/rust-lang/crates.io-index#${name}@${version}`,
  out_dir: "/target/build/owner/out",
  linked_libs: [],
  linked_paths: [],
  cfgs: [],
  env: [],
});
const finished = { reason: "build-finished", success: true };
const encode = (rows: unknown[]): string =>
  rows.map((row) => (typeof row === "string" ? row : JSON.stringify(row))).join("\n") + "\n";
test("every Cargo JSON message remains retained and structurally admitted", () => {
  const rows = [executed(), artifact, message, finished];
  const parsed = parseCargoBuildOutput(encode(rows));
  assert.deepEqual(parsed.rows, rows);
  assert.deepEqual(parsed.buildScriptText, []);
  const workspace = { ...executed(), package_id: "path+file:///source/vize#0.474.0" };
  const current = parseCargoBuildOutput(
    encode(["[vize 0.474.0] cargo:rerun-if-changed=build.rs", workspace, artifact, finished]),
  );
  assert.equal(current.buildScriptText[0]?.package, "vize@0.474.0");
});
test("only executed source-known script instructions and pinned cc probes classify separately", () => {
  const cargo = "[dragonbox_ecma 0.1.12] cargo:rerun-if-changed=build.rs";
  const cc = "[psm 0.1.32] HOST_CC = None";
  const metadata = "[libmimalloc-sys 0.1.49] cargo:INCLUDE_DIR=/target/build/mimalloc/include";
  const rows = [
    cargo,
    executed(),
    cc,
    executed("psm", "0.1.32"),
    metadata,
    executed("libmimalloc-sys", "0.1.49"),
    artifact,
    finished,
  ];
  const parsed = parseCargoBuildOutput(encode(rows));
  assert.deepEqual(parsed.rows, [rows[1], rows[3], rows[5], artifact, finished]);
  assert.deepEqual(
    parsed.buildScriptText.map((row) => row.raw),
    [cargo, cc, metadata],
  );
  assert.deepEqual(
    parsed.buildScriptText.map((row) => row.classification),
    ["cargo-instruction", "cc-variable-probe", "cargo-instruction"],
  );
});
test("unknown text malformed JSON reasons and artifact fields cannot disappear", () => {
  for (const invalid of [
    "arbitrary text",
    "{broken JSON",
    JSON.stringify({ reason: "new-unknown-kind" }),
    JSON.stringify({ ...artifact, fresh: "false" }),
  ])
    assert.throws(() => parseCargoBuildOutput(encode([invalid, executed(), artifact, finished])));
  assert.throws(() =>
    parseCargoBuildOutput(
      encode(["[foreign 1.0.0] cargo:rustc-cfg=known", executed(), artifact, finished]),
    ),
  );
});
test("unknown instructions probes or incomplete builds refuse rather than qualify", () => {
  for (const invalid of [
    "[dragonbox_ecma 0.1.12] cargo:unknown=ignored",
    "[dragonbox_ecma 0.1.12] cargo:rustc-cfg=",
    "[psm 0.1.32] UNKNOWN_CC = None",
    "[psm 0.1.32] HOST_CC = Some(compiler)",
    "",
  ])
    assert.throws(() =>
      parseCargoBuildOutput(
        encode([invalid, executed(), executed("psm", "0.1.32"), artifact, finished]),
      ),
    );
  assert.throws(() => parseCargoBuildOutput(encode([executed(), artifact])));
  assert.throws(() => parseCargoBuildOutput(encode([executed(), artifact, finished, finished])));
  assert.throws(() =>
    parseCargoBuildOutput(encode([executed(), artifact, { ...finished, success: false }])),
  );
});
