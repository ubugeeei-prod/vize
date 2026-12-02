/** Ownership/failure controls only; no CLI/native compiler is executed. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  beginRetainedObservationCache,
  withRetainedObservationCache,
  listPreservedCacheRoots,
  CacheLedgerError,
} from "../../tools/benchmarks/scripts/tsrx-observation/cache-lifecycle.ts";

function fixture() {
  const owner = fs.mkdtempSync(join(tmpdir(), "tsrx-cache-owner-control-"));
  const roots: string[] = [];
  return {
    owner,
    roots,
    cleanup() {
      for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(owner, { recursive: true, force: true });
    },
  };
}

test("pending physical root and every supported path are ledgered without changing HOME", () => {
  const f = fixture(),
    home = process.env.HOME;
  try {
    const lease = beginRetainedObservationCache(process.cwd(), f.owner);
    f.roots.push(lease.cache.root);
    assert.equal(process.env.HOME, home);
    assert.equal("HOME" in lease.cache.env, false);
    for (const value of Object.values(lease.cache.env)) assert.equal(fs.realpathSync(value), value);
    assert.deepEqual(listPreservedCacheRoots(f.owner), [lease.cache.root]);
    lease.preserve(new Error("later semantic failure"));
    assert(fs.existsSync(lease.cache.root));
    assert.throws(() => lease.admit(), /failed/u);
  } finally {
    f.cleanup();
  }
});

for (const request of [false, true])
  test(`a missing or premature callback admission cannot clean after later failure (${request})`, () => {
    const f = fixture();
    try {
      assert.throws(
        () =>
          withRetainedObservationCache(process.cwd(), f.owner, (cache, admit) => {
            f.roots.push(cache.root);
            fs.writeFileSync(join(cache.env.TMPDIR, "marker.bin"), Buffer.from([0xff, 0]));
            if (request) {
              admit();
              throw new Error("later bad packet");
            }
            return "capture alone";
          }),
        request ? /later bad packet/u : /explicit complete/u,
      );
      assert.deepEqual(listPreservedCacheRoots(f.owner), f.roots);
      assert.deepEqual(
        fs.readFileSync(join(f.roots[0]!, "tmp/marker.bin")),
        Buffer.from([0xff, 0]),
      );
    } finally {
      f.cleanup();
    }
  });

test("nested warm owners both survive a failed whole-case admission", () => {
  const f = fixture();
  try {
    assert.throws(
      () =>
        withRetainedObservationCache(process.cwd(), f.owner, (base, admitBase) => {
          f.roots.push(base.root);
          return withRetainedObservationCache(process.cwd(), f.owner, (head, admitHead) => {
            f.roots.push(head.root);
            assert.notEqual(base.root, head.root);
            admitHead();
            admitBase();
            throw new Error("whole case rejected");
          });
        }),
      /whole case rejected/u,
    );
    assert.deepEqual(listPreservedCacheRoots(f.owner), [...f.roots].sort());
  } finally {
    f.cleanup();
  }
});

test("successful explicit callback admission cleans only after the callback returns", () => {
  const f = fixture();
  try {
    const result = withRetainedObservationCache(process.cwd(), f.owner, (cache, admit) => {
      f.roots.push(cache.root);
      admit();
      assert(fs.existsSync(cache.root));
      return 42;
    });
    assert.equal(result, 42);
    assert.equal(fs.existsSync(f.roots[0]!), false);
    assert.deepEqual(listPreservedCacheRoots(f.owner), []);
  } finally {
    f.cleanup();
  }
});

test("failed ledger update leaves the prior pending root discoverable", (t) => {
  const f = fixture(),
    rename = fs.renameSync;
  try {
    const lease = beginRetainedObservationCache(process.cwd(), f.owner);
    f.roots.push(lease.cache.root);
    const mock = t.mock.method(fs, "renameSync", (...args: Parameters<typeof fs.renameSync>) => {
      if (String(args[1]).endsWith(".json")) throw new Error("controlled ledger update failure");
      return rename(...args);
    });
    assert.throws(() => lease.preserve(new Error("capture failed")), /ledger update/u);
    mock.mock.restore();
    assert.deepEqual(listPreservedCacheRoots(f.owner), f.roots);
    assert.throws(() => lease.admit(), /failed/u);
  } finally {
    f.cleanup();
  }
});

test("corrupted pending ledger refuses deletion, retains raw bytes and restores discovery", () => {
  const f = fixture();
  try {
    const lease = beginRetainedObservationCache(process.cwd(), f.owner);
    f.roots.push(lease.cache.root);
    const directory = join(f.owner, "cache-lifecycle"),
      name = fs.readdirSync(directory).find((name) => name.endsWith(".json"));
    assert(name);
    const path = join(directory, name);
    fs.writeFileSync(path, Buffer.from([0xff]));
    assert.throws(() => lease.admit(), TypeError);
    assert.deepEqual(fs.readFileSync(path + ".admission.bin"), Buffer.from([0xff]));
    assert.deepEqual(listPreservedCacheRoots(f.owner), f.roots);
    assert(fs.existsSync(lease.cache.root));
  } finally {
    f.cleanup();
  }
});

test("one invalid ledger cannot hide validated sibling roots from rescue", () => {
  const f = fixture();
  try {
    for (let index = 0; index < 2; index++)
      f.roots.push(beginRetainedObservationCache(process.cwd(), f.owner).cache.root);
    const directory = join(f.owner, "cache-lifecycle"),
      name = fs.readdirSync(directory).find((name) => name.endsWith(".json"));
    assert(name);
    fs.writeFileSync(join(directory, name), "{");
    assert.throws(
      () => listPreservedCacheRoots(f.owner),
      (error: unknown) => {
        assert(error instanceof CacheLedgerError);
        assert.equal(error.roots.length, 1);
        assert(f.roots.includes(error.roots[0]!));
        return true;
      },
    );
    for (const root of f.roots) assert(fs.existsSync(root));
  } finally {
    f.cleanup();
  }
});
