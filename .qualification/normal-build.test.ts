import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NORMAL_BUILD_ARGS, normalArtifact } from "./build-normal.ts";
import { object, sha } from "./cache-campaign-schema.ts";

test("raw normal builder preserves the frozen owner recipe and refuses malformed or profiled artifacts", () => {
  const policy: unknown = JSON.parse(
    readFileSync(new URL("./process-retention-policy.json", import.meta.url), "utf8"),
  );
  object(policy, "retention policy");
  object(policy.normalBuild, "frozen normal build owner");
  const original = readFileSync(
    new URL("../tools/benchmarks/scripts/pr-performance-build.ts", import.meta.url),
  );
  assert.equal(sha(original), policy.normalBuild.sha256);
  const text = original.toString("utf8"),
    start = text.indexOf("const flags = [\n"),
    end = text.indexOf("\n];", start);
  assert(start >= 0 && end > start);
  const expected = text
    .slice(start + "const flags = [\n".length, end)
    .split("\n")
    .map((line) => {
      const value = line.trim();
      assert(value.endsWith(","));
      const literal = value.slice(0, -1);
      if (literal.startsWith("'")) {
        assert(literal.endsWith("'") && !literal.includes("\\"));
        return literal.slice(1, -1);
      }
      const parsed: unknown = JSON.parse(literal);
      assert(typeof parsed === "string");
      return parsed;
    });
  assert.deepEqual(NORMAL_BUILD_ARGS, expected);
  const artifact = {
    reason: "compiler-artifact",
    target: { name: "vize", kind: ["bin"] },
    fresh: false,
    executable: "/fresh/ci-opt/vize",
    features: ["default"],
    profile: { debug_assertions: false, test: false },
  };
  assert.equal(
    normalArtifact(Buffer.from(JSON.stringify(artifact))).executable,
    artifact.executable,
  );
  for (const value of [
    { ...artifact, fresh: true },
    { ...artifact, features: ["profiling"] },
    { ...artifact, profile: { debug_assertions: true, test: false } },
    { ...artifact, profile: { debug_assertions: false, test: true } },
  ])
    assert.throws(() => normalArtifact(Buffer.from(JSON.stringify(value))));
  assert.throws(() =>
    normalArtifact(Buffer.from(`unexpected Cargo text\n${JSON.stringify(artifact)}`)),
  );
  assert.throws(() => normalArtifact(Buffer.from([0xff])));
});

test("all preflight negative repair and full-corpus predicates retain their original source bytes", () => {
  const original = readFileSync(
    new URL("../tools/benchmarks/scripts/pr-performance-observation-check.ts", import.meta.url),
    "utf8",
  );
  const current = readFileSync(new URL("./qualify-preflight.ts", import.meta.url), "utf8");
  const boundary = "const repair = (id: string, source: string) => {";
  assert(original.includes(boundary) && current.includes(boundary));
  assert.equal(
    current.slice(current.indexOf(boundary)),
    original.slice(original.indexOf(boundary)),
    "observer transport adaptation must not rewrite diagnostic plant admission predicates",
  );
});
