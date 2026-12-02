import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const hash = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
export function record(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
}
export const inputs = [
  {
    id: "original-v-once-three-parameter-call",
    source:
      "const App = () => <ul>{items.map((item, index, all) => <li v-once>{all.length}</li>)}</ul>;",
  },
  { id: "already-supported-scalar", source: "const App = () => <p>{value}</p>;" },
  {
    id: "single-parameter-v-once",
    source: "const App = () => <ul>{items.map(item => <li v-once>{item.name}</li>)}</ul>;",
  },
  {
    id: "original-call-without-v-once",
    source: "const App = () => <ul>{items.map((item, index, all) => <li>{all.length}</li>)}</ul>;",
  },
  {
    id: "disjoint-supported-and-error-roots",
    source:
      "const Good = () => <p>{value}</p>; const Bad = () => <ul>{items.map((item, index, all) => <li v-once>{all.length}</li>)}</ul>;",
  },
] as const;
export function verifyReceipt(value: unknown, expected: Record<string, unknown>) {
  record(value);
  record(value.source);
  record(value.process);
  record(value.emitted);
  record(value.emitted.cargo);
  record(value.emitted.cargo.profile);
  record(value.generated);
  record(value.frozen);
  record(value.environment);
  record(value.toolchain);
  assert.equal(value.schema, "vize.public-native-formatter-build");
  assert.equal(value.version, 2);
  assert.deepEqual(value.source, expected.source);
  assert.equal(value.source.workingDiff, hash(""));
  assert.equal(value.process.exitStatus, 0);
  assert.equal(value.process.signal, null);
  assert.equal(value.process.error, null);
  assert.deepEqual(value.process.command, expected.command);
  assert.deepEqual(value.environment.before, value.environment.after);
  assert.deepEqual(value.environment, expected.environment);
  assert.deepEqual(value.emitted.cargo.features, ["default", "glyph", "legacy", "napi"]);
  assert.equal(value.emitted.cargo.fresh, false);
  assert.deepEqual(value.emitted.cargo.profile, {
    opt_level: "0",
    debuginfo: "line-tables-only",
    debug_assertions: true,
    overflow_checks: true,
    test: false,
  });
  assert.equal(value.generated.name, "vize-vitrine.linux-x64-gnu.node");
  assert.equal(value.generated.sha256, expected.imageSha256);
  assert.equal(value.frozen.sha256, expected.imageSha256);
  assert.equal(value.toolchain.node, "v24.14.0");
  record(value.process.stdout);
  assert.ok(typeof value.process.stdout.base64 === "string");
  const stdout = Buffer.from(value.process.stdout.base64, "base64");
  assert.equal(hash(stdout), value.process.stdout.sha256);
  const messages: unknown[] = stdout
    .toString()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const artifacts = messages.filter((message) => {
    record(message);
    if (message.reason !== "compiler-artifact") return false;
    record(message.target);
    return (
      message.target.name === "vize_vitrine" &&
      Array.isArray(message.target.kind) &&
      message.target.kind.includes("cdylib")
    );
  });
  assert.equal(artifacts.length, 1);
  assert.deepEqual(artifacts[0], value.emitted.cargo);
  const tokens = messages
    .flatMap((message) => {
      record(message);
      return message.reason === "build-script-executed" && Array.isArray(message.env)
        ? message.env
        : [];
    })
    .filter((pair: unknown) => Array.isArray(pair) && pair[0] === "VIZE_NATIVE_BUILD_TOKEN")
    .map((pair: unknown) => {
      assert.ok(Array.isArray(pair));
      return pair[1] as unknown;
    });
  assert.deepEqual(tokens, [expected.token]);
  return value;
}
