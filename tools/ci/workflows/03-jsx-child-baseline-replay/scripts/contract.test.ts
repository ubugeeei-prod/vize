import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { hash, inputs, verifyReceipt, retainSyntax } from "./contract.ts";

function fixture() {
  const source = { head: "physical", tree: "exact-tree", workingDiff: hash("") };
  const profile = {
    opt_level: "0",
    debuginfo: "line-tables-only",
    debug_assertions: true,
    overflow_checks: true,
    test: false,
  };
  const cargo = {
    reason: "compiler-artifact",
    target: { name: "vize_vitrine", kind: ["cdylib"] },
    profile,
    features: ["default", "glyph", "legacy", "napi"],
    fresh: false,
  };
  const stdout = Buffer.from(
    JSON.stringify(cargo) +
      "\n" +
      JSON.stringify({
        reason: "build-script-executed",
        env: [["VIZE_NATIVE_BUILD_TOKEN", "actual-token"]],
      }) +
      "\n",
  );
  const environment: {
    before: Record<string, string | null>;
    after: Record<string, string | null>;
  } = { before: { RUSTFLAGS: null }, after: { RUSTFLAGS: null } };
  const receipt = {
    schema: "vize.public-native-formatter-build",
    version: 2,
    source,
    process: {
      command: ["actual-build"],
      exitStatus: 0,
      signal: null,
      error: null,
      stdout: { base64: stdout.toString("base64"), sha256: hash(stdout) },
    },
    emitted: { cargo },
    generated: { name: "vize-vitrine.linux-x64-gnu.node", sha256: "image-hash" },
    frozen: { sha256: "image-hash" },
    environment,
    toolchain: { node: "v24.14.0" },
  };
  const expected = {
    source,
    command: ["actual-build"],
    imageSha256: "image-hash",
    token: "actual-token",
    environment,
  };
  return { receipt, expected };
}

test("constructed receipt controls reject changed source, recipe, image, features, environment and token", () => {
  const { receipt, expected } = fixture();
  verifyReceipt(receipt, expected);
  const changes = [
    (row: typeof receipt) => {
      row.source.head = "relabelled";
    },
    (row: typeof receipt) => {
      row.process.command.push("replacement");
    },
    (row: typeof receipt) => {
      row.frozen.sha256 = "changed";
    },
    (row: typeof receipt) => {
      row.emitted.cargo.features.pop();
    },
    (row: typeof receipt) => {
      row.emitted.cargo.fresh = true;
    },
    (row: typeof receipt) => {
      row.environment.after.RUSTFLAGS = "changed";
    },
    (row: typeof receipt) => {
      row.process.stdout.sha256 = "changed";
    },
  ];
  for (const mutate of changes) {
    const changed = structuredClone(receipt);
    mutate(changed);
    assert.throws(() => verifyReceipt(changed, expected));
  }
  assert.throws(() => verifyReceipt(receipt, { ...expected, token: "another-token" }));
});

test("original admission census includes exact error source and both dialect/map controls without unsupported options", () => {
  assert.equal(inputs.length, 5);
  assert.equal(new Set(inputs.map((input) => input.id)).size, 5);
  assert.equal(
    inputs[0].source,
    "const App = () => <ul>{items.map((item, index, all) => <li v-once>{all.length}</li>)}</ul>;",
  );
  const rows = inputs.flatMap((input) =>
    ["native", "babel"].flatMap((jsxCompat) =>
      [false, true].map((sourceMap) => ({ id: input.id, jsxCompat, sourceMap })),
    ),
  );
  assert.equal(rows.length, 20);
  assert.equal(new Set(rows.map((row) => JSON.stringify(row))).size, 20);
});

test("invalid UTF-8 keeps both actual child streams, hashes and nonzero status before decode refusal", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-baseline-raw-control-"));
  try {
    const result = spawnSync(
      process.execPath,
      [
        "-e",
        "process.stdout.write(Buffer.from([255]));process.stderr.write('actual stderr');process.exitCode=3",
      ],
      { timeout: 5_000, killSignal: "SIGTERM" },
    );
    assert.equal(result.status, 3);
    assert.throws(() => retainSyntax(directory, "invalid-utf8", result));
    assert.deepEqual(
      fs.readFileSync(path.join(directory, "invalid-utf8.stdout.bin")),
      Buffer.from([255]),
    );
    assert.equal(
      fs.readFileSync(path.join(directory, "invalid-utf8.stderr.bin")).toString(),
      "actual stderr",
    );
    const raw: unknown = JSON.parse(
      fs.readFileSync(path.join(directory, "invalid-utf8.raw.json"), "utf8"),
    );
    assert.ok(
      raw && typeof raw === "object" && "status" in raw && "stdout" in raw && "stderr" in raw,
    );
    assert.equal(raw.status, 3);
    assert.deepEqual(raw.stdout, {
      file: path.join(directory, "invalid-utf8.stdout.bin"),
      bytes: 1,
      sha256: hash(Buffer.from([255])),
    });
    assert.deepEqual(raw.stderr, {
      file: path.join(directory, "invalid-utf8.stderr.bin"),
      bytes: 13,
      sha256: hash("actual stderr"),
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
