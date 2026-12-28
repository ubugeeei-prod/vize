import assert from "node:assert/strict";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { beforeInstanceSpreadProbe } from "../../.x/support/compat/content-mapper/instance-spread-probe-transition.ts";
import { emitGateOracle } from "./support/emit-props-gate-oracle.ts";

const read = (path: string) => fs.readFileSync(recordedSource(path), "utf8");
const oracle = emitGateOracle(read);

void test("the current resolver source successor preserves frozen proof and refuses changed source, closure or repins", () => {
  const fixture = "tests/_fixtures/tooling/emit-props-gate-current-source-20261105.json";
  const successor = JSON.parse(read(fixture));
  assert.deepEqual(oracle, JSON.parse(read(successor.predecessor.path)));
  for (const path of [
    fixture,
    ...successor.dependencies.map((entry: { path: string }) => entry.path),
  ]) {
    for (const body of ["", read(path) + "\n"])
      assert.throws(() =>
        emitGateOracle((selected) => (selected === path ? body : read(selected))),
      );
  }
  for (const entry of successor.sources) {
    const source = read(entry.path);
    const hunk = entry.hunks[0];
    const currentMarker = source.includes(hunk.after) ? hunk.after : "mod listener_relations;\n";
    assert.equal(source.split(currentMarker).length, 2);
    for (const changed of [
      `// unrelated prefix\n${source}`,
      source + "\n",
      source.replace(currentMarker, ""),
      source.replace(currentMarker, currentMarker + currentMarker),
      source.replace(currentMarker, currentMarker.replace("\n", "\n// unregistered delta\n")),
    ]) {
      assert.notEqual(changed, source);
      assert.throws(
        () => emitGateOracle((path) => (path === entry.path ? changed : read(path))),
        /selected emit gate producer/u,
      );
      const repinned = structuredClone(successor);
      repinned.sources.find((source: { path: string }) => source.path === entry.path).after = {
        bytes: Buffer.byteLength(changed),
        sha256: createHash("sha256").update(changed).digest("hex"),
      };
      assert.throws(
        () =>
          emitGateOracle((path) =>
            path === fixture
              ? JSON.stringify(repinned)
              : path === entry.path
                ? changed
                : read(path),
          ),
        /selected emit gate producer/u,
      );
    }
  }
});

void test("only the reviewed grouped listener emitter replays the old spread probe", () => {
  const path = "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs";
  const source = read(path);
  const frozen = read(`tests/_fixtures/byte-custody/${path}`);
  assert.equal(beforeInstanceSpreadProbe(path, source), frozen);
  assert.equal(beforeInstanceSpreadProbe(path, frozen), frozen);
  assert.equal(beforeInstanceSpreadProbe("unrelated.rs", source), source);
  const changed = source.replace("value_range.end", "value_range.start");
  assert.notEqual(changed, source);
  for (const unknown of [changed, source + "\n"]) {
    assert.equal(beforeInstanceSpreadProbe(path, unknown), unknown);
  }
});
