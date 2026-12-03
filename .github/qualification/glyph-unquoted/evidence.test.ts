import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ids, fixturePaths, originalFixtureHashes } from "./protocol.ts";
import { packets, samePackets, noAllocationRegression, json, sha } from "./evidence.ts";
function rows() {
  return ids.map((id, index) => ({
    id,
    source: readFileSync(
      new URL(
        index < 4
          ? "../../../" + fixturePaths[index]
          : "./fixtures/" + (index === 4 ? "unquoted-eight.txt" : "quoted-eight.txt"),
        import.meta.url,
      ),
      "utf8",
    ),
    output:
      index < 4
        ? "complete baseline output\n"
        : readFileSync(
            new URL(
              "./fixtures/" +
                (index === 4 ? "unquoted-eight.expected.txt" : "quoted-eight.expected.txt"),
              import.meta.url,
            ),
            "utf8",
          ),
    changed: id.startsWith("formatter_sfc_") ? true : null,
    allocationCalls: 10,
    peakBytes: 500,
    retainedBytes: 200,
  }));
}
function raw(value: unknown[]) {
  return Buffer.from(value.map((x) => JSON.stringify(x)).join("\n") + "\n");
}
test("all six full packets preserve source, whitespace and complete outputs", () => {
  const r = packets(raw(rows()), "allocations");
  samePackets(r, r);
  noAllocationRegression(r, r);
});
test("missing duplicate or reordered cases refuse", () => {
  const r = rows();
  assert.throws(() => packets(raw(r.slice(1)), "allocations"));
  assert.throws(() => packets(raw([r[0], r[0], ...r.slice(2)]), "allocations"));
  assert.throws(() => packets(raw([...r].reverse()), "allocations"));
});
test("invalid UTF8 and incomplete closed records refuse", () => {
  assert.throws(() => packets(Buffer.from([255]), "allocations"));
  assert.throws(() => packets(raw(rows()).subarray(0, -1), "allocations"));
  assert.throws(() => json(Buffer.from("{")));
});
test("every positive allocation component must not increase", () => {
  const a = packets(raw(rows()), "allocations");
  for (const key of ["allocationCalls", "peakBytes", "retainedBytes"] as const) {
    const b = structuredClone(a);
    b[0]![key] = 1000;
    assert.throws(() => noAllocationRegression(a, b));
  }
});
test("whole output bytes and duplicate content are compared without normalization", () => {
  const a = packets(raw(rows()), "allocations");
  const b = structuredClone(a);
  b[0]!.packet += " ";
  assert.throws(() => samePackets(a, b));
  const changed = structuredClone(a);
  changed[0]!.changed = !changed[0]!.changed;
  assert.throws(() => samePackets(a, changed));
});
test("each separately frozen new output and exact original input must match", () => {
  for (const key of ["source", "output"] as const) {
    const a = rows();
    a[4]![key] += " ";
    assert.throws(() => packets(raw(a), "allocations"));
  }
  const a = rows();
  a[5]!.output = "";
  assert.throws(() => packets(raw(a), "allocations"));
});
test("all three original fixture bodies remain byte frozen and slash cases separate", () => {
  const a = rows();
  assert.equal(a.length, 6);
  for (const [path, expected] of originalFixtureHashes)
    assert.equal(sha(readFileSync(new URL("../../../" + path, import.meta.url))), expected);
  for (const row of a.slice(4)) {
    assert.equal((row.source.match(/data-a\d=/gu) || []).length, 8);
    assert.ok(!row.source.includes("href=/"));
    assert.ok(row.source.includes("abcdefghijklmnop"));
  }
});
test("unexpected fields, null and missing/zero counts cannot qualify", () => {
  const a = rows();
  a[0]!.allocationCalls = 0;
  assert.throws(() => packets(raw(a), "allocations"));
  const b = rows();
  assert.throws(() => packets(raw([{ ...b[0], changed: null }, ...b.slice(1)]), "allocations"));
  assert.throws(() => packets(raw([{ ...b[0], hidden: true }, ...b.slice(1)]), "allocations"));
  assert.throws(() => packets(raw([null, ...b.slice(1)]), "allocations"));
});

test("real Git authenticates the exact tracked bench and declared fixture/provider overlay order", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { expectedOverlayStatus } = await import("./runner.ts");
  const { overlays } = await import("./protocol.ts");
  const root = mkdtempSync(join(tmpdir(), "glyph-overlay-control-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trimEnd();
  try {
    git("init", "-q");
    writeFileSync(join(root, ".gitignore"), "node_modules/\n");
    for (const [from, to] of overlays) {
      const path = join(root, to);
      mkdirSync(dirname(path), { recursive: true });
      if (from === "formatter_instructions.rs") writeFileSync(path, "unchanged original bench\n");
    }
    git("add", ".");
    git(
      "-c",
      "user.name=Control",
      "-c",
      "user.email=control@example.invalid",
      "commit",
      "-qm",
      "baseline",
    );
    for (const [, to] of overlays)
      writeFileSync(join(root, to), "exact declared validation overlay\n");
    symlinkSync(tmpdir(), join(root, "node_modules"), "dir");
    assert.equal(git("status", "--porcelain=v1", "--untracked-files=all"), expectedOverlayStatus());
    writeFileSync(join(root, "undeclared"), "must refuse\n");
    assert.notEqual(
      git("status", "--porcelain=v1", "--untracked-files=all"),
      expectedOverlayStatus(),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
