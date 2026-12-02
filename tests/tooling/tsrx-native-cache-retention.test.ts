/** Controller-only faults; synthetic cache markers give no native product credit. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  nativeCache,
  requireNativeCache,
} from "../../tools/benchmarks/scripts/tsrx-cli-native-cache.ts";
import {
  beginRetainedObservationCache,
  listPreservedCacheRoots,
} from "../../tools/benchmarks/scripts/tsrx-observation/cache-lifecycle.ts";

const buildinfo = JSON.stringify({
  version: "7.0.2",
  fileNames: ["fixture.ts"],
  fileInfos: [{}],
  semanticDiagnosticsPerFile: [[1, []]],
  options: {},
});
function fixture() {
  const directory = fs.mkdtempSync(join(tmpdir(), "tsrx-cache-retention-control-"));
  const lease = beginRetainedObservationCache(process.cwd(), join(directory, "evidence"));
  const destination = join(directory, "snapshot");
  const put = (
    name: string,
    bytes: string | Buffer,
    root = lease.cache.env.VIZE_CANON_CACHE_ROOT,
  ) => fs.writeFileSync(join(root, name), bytes);
  return {
    directory,
    lease,
    destination,
    put,
    cleanup() {
      fs.rmSync(lease.cache.root, { recursive: true, force: true });
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("malformed first native member cannot prevent raw siblings and auxiliary bytes from surviving", () => {
  const f = fixture(),
    malformed = Buffer.from([0xff, 0, 0xfe]);
  try {
    f.put("00.tsbuildinfo", malformed);
    f.put("01.tsbuildinfo", buildinfo);
    f.put("auxiliary.bin", Buffer.from([0xfe, 0]));
    f.put("other.receipt.tsbuildinfo", '{"key":"fixture"}', f.lease.cache.env.XDG_CACHE_HOME);
    assert.throws(() => nativeCache(f.lease.cache, f.destination), TypeError);
    assert.deepEqual(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/00.tsbuildinfo")),
      malformed,
    );
    assert.equal(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/01.tsbuildinfo"), "utf8"),
      buildinfo,
    );
    assert.deepEqual(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/auxiliary.bin")),
      Buffer.from([0xfe, 0]),
    );
    assert.equal(
      fs.readFileSync(join(f.destination, "XDG_CACHE_HOME/other.receipt.tsbuildinfo"), "utf8"),
      '{"key":"fixture"}',
    );
    assert.deepEqual(listPreservedCacheRoots(join(f.directory, "evidence")), [f.lease.cache.root]);
  } finally {
    f.cleanup();
  }
});

test("a first destination collision refuses admission but does not prevent sibling copies", () => {
  const f = fixture();
  try {
    f.put("00.tsbuildinfo", buildinfo);
    f.put("01.tsbuildinfo", buildinfo);
    fs.mkdirSync(join(f.destination, "VIZE_CANON_CACHE_ROOT"), { recursive: true });
    fs.writeFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/00.tsbuildinfo"), "prior bytes");
    assert.throws(() => nativeCache(f.lease.cache, f.destination));
    assert.equal(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/00.tsbuildinfo"), "utf8"),
      "prior bytes",
    );
    assert.equal(
      fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/01.tsbuildinfo"), "utf8"),
      buildinfo,
    );
    assert(fs.existsSync(f.lease.cache.root));
  } finally {
    f.cleanup();
  }
});

test("a controlled source read failure still attempts its raw copy and every sibling", (t) => {
  const f = fixture();
  const actual = fs.readFileSync;
  try {
    f.put("00.tsbuildinfo", buildinfo);
    f.put("01.tsbuildinfo", buildinfo);
    const failure = join(f.lease.cache.env.VIZE_CANON_CACHE_ROOT, "00.tsbuildinfo");
    const mock = t.mock.method(
      fs,
      "readFileSync",
      (...args: Parameters<typeof fs.readFileSync>) => {
        if (args[0] === failure) throw new Error("controlled first read failure");
        return actual(...args);
      },
    );
    assert.throws(
      () => nativeCache(f.lease.cache, f.destination),
      /controlled first read failure/u,
    );
    mock.mock.restore();
    for (const name of ["00.tsbuildinfo", "01.tsbuildinfo"])
      assert.equal(
        fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT", name), "utf8"),
        buildinfo,
      );
    assert.deepEqual(listPreservedCacheRoots(join(f.directory, "evidence")), [f.lease.cache.root]);
  } finally {
    f.cleanup();
  }
});

test("enumeration failure in the first supported root still retains other roots", (t) => {
  const f = fixture(),
    actual = fs.readdirSync;
  try {
    f.put("other.tsbuildinfo", buildinfo, f.lease.cache.env.XDG_CACHE_HOME);
    const mock = t.mock.method(fs, "readdirSync", (...args: Parameters<typeof fs.readdirSync>) => {
      if (args[0] === f.lease.cache.env.VIZE_CANON_CACHE_ROOT)
        throw new Error("controlled enumeration failure");
      return actual(...args);
    });
    assert.throws(
      () => nativeCache(f.lease.cache, f.destination),
      /controlled enumeration failure/u,
    );
    mock.mock.restore();
    assert.equal(
      fs.readFileSync(join(f.destination, "XDG_CACHE_HOME/other.tsbuildinfo"), "utf8"),
      buildinfo,
    );
    assert(fs.existsSync(f.lease.cache.root));
  } finally {
    f.cleanup();
  }
});

test("symlink target membership is retained exactly without external bytes or native credit", () => {
  const f = fixture();
  try {
    const external = join(f.directory, "external");
    fs.mkdirSync(external);
    fs.writeFileSync(join(external, "secret.tsbuildinfo"), "must not be copied or parsed");
    const original = join(f.lease.cache.env.VIZE_CANON_CACHE_ROOT, "alias.tsbuildinfo");
    fs.symlinkSync(external, original);
    const files = nativeCache(f.lease.cache, f.destination);
    assert.deepEqual(files, []);
    assert.throws(() => requireNativeCache(files));
    const retained = join(f.destination, "VIZE_CANON_CACHE_ROOT/alias.tsbuildinfo");
    assert(fs.lstatSync(retained).isSymbolicLink());
    assert.deepEqual(
      fs.readlinkSync(retained, { encoding: "buffer" }),
      fs.readlinkSync(original, { encoding: "buffer" }),
    );
    assert.equal(fs.readdirSync(join(f.destination, "VIZE_CANON_CACHE_ROOT")).length, 1);
  } finally {
    f.cleanup();
  }
});

for (const [name, override] of [
  ["version drift", { version: "7.0.3" }],
  ["clean SDK shape", { semanticDiagnosticsPerFile: [] }],
  ["missing file information", { fileInfos: [] }],
] as const)
  test(`existing native schema still refuses ${name} after raw retention`, () => {
    const f = fixture();
    try {
      const value: unknown = JSON.parse(buildinfo);
      assert(value && typeof value === "object");
      const bytes = JSON.stringify({ ...value, ...override });
      f.put("case.tsbuildinfo", bytes);
      f.put("case.receipt.tsbuildinfo", '{"key":"fixture"}');
      assert.throws(() => nativeCache(f.lease.cache, f.destination));
      assert.equal(
        fs.readFileSync(join(f.destination, "VIZE_CANON_CACHE_ROOT/case.tsbuildinfo"), "utf8"),
        bytes,
      );
      assert(fs.existsSync(f.lease.cache.root));
    } finally {
      f.cleanup();
    }
  });

test("complete strict snapshot alone never removes a root before explicit owner admission", () => {
  const f = fixture();
  try {
    f.put("case.tsbuildinfo", buildinfo);
    f.put("case.receipt.tsbuildinfo", '{"key":"fixture"}');
    requireNativeCache(nativeCache(f.lease.cache, f.destination));
    assert(fs.existsSync(f.lease.cache.root));
    assert.deepEqual(listPreservedCacheRoots(join(f.directory, "evidence")), [f.lease.cache.root]);
    f.lease.admit();
    assert.equal(fs.existsSync(f.lease.cache.root), false);
    assert.deepEqual(listPreservedCacheRoots(join(f.directory, "evidence")), []);
  } finally {
    f.cleanup();
  }
});

test("empty directory membership survives an otherwise successful raw snapshot", () => {
  const f = fixture();
  try {
    fs.mkdirSync(join(f.lease.cache.env.XDG_CACHE_HOME, "empty-child"));
    assert.deepEqual(nativeCache(f.lease.cache, f.destination), []);
    assert(fs.statSync(join(f.destination, "XDG_CACHE_HOME/empty-child")).isDirectory());
    for (const root of ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR"])
      assert(fs.statSync(join(f.destination, root)).isDirectory());
  } finally {
    f.cleanup();
  }
});
