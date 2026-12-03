/** Raw factory contracts only; copied markers never establish native compiler authority. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  nativeCache,
  requireNativeCache,
  validateNativeSnapshot,
} from "../../tools/benchmarks/scripts/tsrx-cli-native-cache.ts";
import {
  beginRetainedObservationCache,
  listPreservedCacheRoots,
} from "../../tools/benchmarks/scripts/tsrx-observation/cache-lifecycle.ts";
import {
  RawCacheSnapshotError,
  retainCacheSnapshot,
} from "../../tools/benchmarks/scripts/tsrx-observation/raw-cache-snapshot.ts";

function fixture() {
  const directory = fs.mkdtempSync(join(tmpdir(), "tsrx-raw-snapshot-control-"));
  const lease = beginRetainedObservationCache(process.cwd(), join(directory, "evidence"));
  return {
    directory,
    lease,
    destination: join(directory, "raw"),
    put(path: string, data: string | Buffer, root = lease.cache.env.VIZE_CANON_CACHE_ROOT) {
      fs.writeFileSync(join(root, path), data);
    },
    cleanup() {
      fs.rmSync(lease.cache.root, { recursive: true, force: true });
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}
test("complete raw rows retain malformed bytes and clean-shaped JSON without either schema gaining authority", () => {
  const f = fixture();
  try {
    const malformed = Buffer.from([255, 0]),
      clean = JSON.stringify({
        version: "7.0.2",
        fileNames: ["fixture.ts"],
        fileInfos: [{}],
        semanticDiagnosticsPerFile: [],
        options: {},
      });
    f.put("00.tsbuildinfo", malformed);
    f.put("01.tsbuildinfo", clean);
    const snapshot = retainCacheSnapshot(f.lease.cache, f.destination);
    assert.equal(snapshot.complete, true);
    assert.equal(snapshot.files.length, 2);
    for (const file of snapshot.files) {
      assert.equal(file.original, join(f.lease.cache.env.VIZE_CANON_CACHE_ROOT, file.path));
      assert.equal(file.retained, join(f.destination, file.root, file.path));
      assert.deepEqual(file.data, fs.readFileSync(file.original));
      assert.deepEqual(file.data, fs.readFileSync(file.retained));
      assert.equal(file.bytes, file.data.length);
      assert.equal(file.sha256, createHash("sha256").update(file.data).digest("hex"));
    }
    const raw = JSON.parse(fs.readFileSync(snapshot.reportPath, "utf8"));
    assert.equal(raw.rawRetentionComplete, true);
    assert.equal(raw.nativeQualified, false);
    assert.equal(fs.existsSync(join(f.destination, "native-cache-retention.json")), false);
    const strict = join(f.directory, "strict");
    assert.throws(() => nativeCache(f.lease.cache, strict));
    const report = JSON.parse(fs.readFileSync(join(strict, "native-cache-retention.json"), "utf8"));
    assert.equal(report.rawRetentionComplete, true);
    assert.equal(report.validationComplete, true);
    assert.equal(report.nativeQualified, false);
    assert.equal(report.failures.length, 2);
    assert.deepEqual(
      fs.readFileSync(join(strict, "VIZE_CANON_CACHE_ROOT/00.tsbuildinfo")),
      malformed,
    );
    assert(fs.existsSync(f.lease.cache.root));
  } finally {
    f.cleanup();
  }
});
test("raw copy failure exposes only verified sibling rows while retaining the full failed inventory", () => {
  const f = fixture();
  try {
    f.put("00.bin", Buffer.from([1]));
    f.put("01.bin", Buffer.from([2]));
    f.put("sibling.bin", Buffer.from([3]), f.lease.cache.env.XDG_CACHE_HOME);
    fs.mkdirSync(join(f.destination, "VIZE_CANON_CACHE_ROOT"), { recursive: true });
    fs.writeFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/00.bin"), "prior bytes");
    assert.throws(
      () => retainCacheSnapshot(f.lease.cache, f.destination),
      (error: unknown) => {
        assert(error instanceof RawCacheSnapshotError);
        const snapshot = error.snapshot;
        assert.equal(snapshot.complete, false);
        assert.deepEqual(
          snapshot.files.map((file) => file.path),
          ["01.bin", "sibling.bin"],
        );
        assert(
          snapshot.members.some(
            (member) => member.kind === "regular" && member.path === "00.bin" && !member.copied,
          ),
        );
        assert.equal(snapshot.failures[0]?.stage, "copy");
        assert.equal(
          JSON.parse(fs.readFileSync(snapshot.reportPath, "utf8")).rawRetentionComplete,
          false,
        );
        return true;
      },
    );
    assert.equal(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/00.bin"), "utf8"),
      "prior bytes",
    );
    assert.deepEqual(listPreservedCacheRoots(join(f.directory, "evidence")), [f.lease.cache.root]);
  } finally {
    f.cleanup();
  }
});
test("raw directory and link inventory never turns an external target into a regular cache row", () => {
  const f = fixture();
  try {
    const external = join(f.directory, "external");
    fs.mkdirSync(external);
    fs.writeFileSync(join(external, "not-a-member.tsbuildinfo"), "external bytes");
    const link = join(f.lease.cache.env.VIZE_CANON_CACHE_ROOT, "alias");
    fs.symlinkSync(external, link);
    fs.mkdirSync(join(f.lease.cache.env.XDG_CACHE_HOME, "empty"));
    const snapshot = retainCacheSnapshot(f.lease.cache, f.destination);
    assert.deepEqual(snapshot.files, []);
    const member = snapshot.members.find((row) => row.kind === "symlink");
    assert(member?.kind === "symlink");
    assert.deepEqual(member.linkTarget, fs.readlinkSync(link, { encoding: "buffer" }));
    assert(fs.lstatSync(member.retained).isSymbolicLink());
    assert(
      snapshot.members.some(
        (row) => row.kind === "directory" && row.path === "empty" && row.copied,
      ),
    );
    const strict = join(f.directory, "strict");
    assert.deepEqual(nativeCache(f.lease.cache, strict), []);
    const report = JSON.parse(fs.readFileSync(join(strict, "native-cache-retention.json"), "utf8"));
    assert.equal(report.rawRetentionComplete, true);
    assert.equal(report.nativeQualified, false);
  } finally {
    f.cleanup();
  }
});
test("raw read failure still copies that member and returns verified siblings in its typed failure", (t) => {
  const f = fixture(),
    read = fs.readFileSync;
  try {
    f.put("00.bin", Buffer.from([4]));
    f.put("01.bin", Buffer.from([5]));
    const original = join(f.lease.cache.env.VIZE_CANON_CACHE_ROOT, "00.bin");
    const mock = t.mock.method(
      fs,
      "readFileSync",
      (...args: Parameters<typeof fs.readFileSync>) => {
        if (args[0] === original) throw new Error("controlled raw read refusal");
        return read(...args);
      },
    );
    assert.throws(
      () => retainCacheSnapshot(f.lease.cache, f.destination),
      (error: unknown) => {
        assert(error instanceof RawCacheSnapshotError);
        assert.equal(error.snapshot.complete, false);
        assert.deepEqual(
          error.snapshot.files.map((file) => file.path),
          ["01.bin"],
        );
        assert.equal(error.snapshot.failures[0]?.stage, "read");
        return true;
      },
    );
    mock.mock.restore();
    assert.deepEqual(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/00.bin")),
      Buffer.from([4]),
    );
    assert.deepEqual(listPreservedCacheRoots(join(f.directory, "evidence")), [f.lease.cache.root]);
  } finally {
    f.cleanup();
  }
});

test("strict snapshot validation consumes the retained bytes without rereading or recopying originals", (t) => {
  const f = fixture(),
    read = fs.readFileSync;
  try {
    f.put(
      "case.tsbuildinfo",
      JSON.stringify({
        version: "7.0.2",
        fileNames: ["fixture.ts"],
        fileInfos: [{}],
        semanticDiagnosticsPerFile: [[1, []]],
        options: {},
      }),
    );
    f.put("case.receipt.tsbuildinfo", '{"key":"fixture"}');
    const snapshot = retainCacheSnapshot(f.lease.cache, f.destination);
    let originalReads = 0;
    const mock = t.mock.method(
      fs,
      "readFileSync",
      (...args: Parameters<typeof fs.readFileSync>) => {
        if (snapshot.files.some((file) => args[0] === file.original)) {
          originalReads++;
          throw new Error("original reread refused");
        }
        return read(...args);
      },
    );
    const files = validateNativeSnapshot(snapshot, f.destination);
    requireNativeCache(files);
    mock.mock.restore();
    assert.equal(originalReads, 0);
    assert.equal(files.length, 2);
    assert.equal(
      JSON.parse(fs.readFileSync(join(f.destination, "native-cache-retention.json"), "utf8"))
        .nativeQualified,
      true,
    );
    assert(fs.existsSync(f.lease.cache.root));
  } finally {
    f.cleanup();
  }
});

test("raw IO and native validation failures both preserve and diagnose all copied siblings", () => {
  const f = fixture();
  try {
    f.put("00.bin", "original");
    f.put("01.tsbuildinfo", Buffer.from([255]));
    f.put("02.bin", "sibling");
    fs.mkdirSync(join(f.destination, "VIZE_CANON_CACHE_ROOT"), { recursive: true });
    fs.writeFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/00.bin"), "prior evidence");
    assert.throws(() => nativeCache(f.lease.cache, f.destination), AggregateError);
    const report = JSON.parse(
      fs.readFileSync(join(f.destination, "native-cache-retention.json"), "utf8"),
    );
    assert.deepEqual(
      report.failures.map((row: { stage: string }) => row.stage),
      ["copy", "validate"],
    );
    assert.equal(report.rawRetentionComplete, false);
    assert.equal(report.nativeQualified, false);
    assert.deepEqual(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/01.tsbuildinfo")),
      Buffer.from([255]),
    );
    assert.equal(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/02.bin"), "utf8"),
      "sibling",
    );
    assert.deepEqual(listPreservedCacheRoots(join(f.directory, "evidence")), [f.lease.cache.root]);
  } finally {
    f.cleanup();
  }
});
