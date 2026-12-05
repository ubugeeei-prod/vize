import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PACKAGES, validatePackageInventory } from "./multilib.mjs";
const actual =
  "g++-multilib\t4:13.2.0-7ubuntu1\ngcc-multilib\t4:13.2.0-7ubuntu1\nlibc6:amd64\t2.39-0ubuntu8.12\nlibc6:i386\t2.39-0ubuntu8.12\nlibc6-dbg:amd64\t2.39-0ubuntu8.12\nlibc6-dbg:i386\t2.39-0ubuntu8.12\nlibc6-i386\t2.39-0ubuntu8.12\nvalgrind\t1:3.22.0-0ubuntu3\n";
const raw = () => ({ row: { status: 0, signal: null, error: null }, stdout: actual, stderr: "" });
test("actual first-run dpkg inventory exactly matches all8 explicitly queried packages", () => {
  assert.equal(PACKAGES.length, 8);
  assert.deepEqual(validatePackageInventory(raw()), actual.trimEnd().split("\n"));
  const bootstrap = readFileSync(new URL("bootstrap.mjs", import.meta.url), "utf8");
  assert(bootstrap.includes('"multilib-contract.test.mjs"'));
});
test("missing duplicate renamed unversioned extra and failed package receipts receive no support credit", () => {
  for (const change of [
    (r) => {
      r.stdout = r.stdout.split("\n").slice(1).join("\n");
    },
    (r) => {
      r.stdout = r.stdout.replace("libc6:i386", "libc6:amd64");
    },
    (r) => {
      r.stdout = r.stdout.replace("valgrind\t", "unrelated\t");
    },
    (r) => {
      r.stdout = r.stdout.replace("valgrind\t1:3.22.0-0ubuntu3", "valgrind\t");
    },
    (r) => {
      r.stdout += "unrelated\t1.0\n";
    },
    (r) => {
      r.row.status = 1;
    },
    (r) => {
      r.row.signal = "SIGKILL";
    },
    (r) => {
      r.row.error = "spawn";
    },
    (r) => {
      r.stderr = "warning";
    },
  ]) {
    const r = raw();
    change(r);
    assert.throws(() => validatePackageInventory(r));
  }
});
