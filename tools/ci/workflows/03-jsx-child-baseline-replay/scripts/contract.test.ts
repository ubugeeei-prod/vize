import assert from "node:assert/strict";
import test from "node:test";
import { hash, inputs, verifyReceipt } from "./contract.ts";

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
