/** Finite filesystem controls; no compiler, native loader or process campaign. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import test from "node:test";
import { RetentionStore, verifyBlob, type BlobReference } from "../cache-campaign-retention.ts";
import { withRetainedObservationCache } from "../retained-cache-lifecycle.ts";
import { InvalidJsxCacheWitness, observeJsxCacheRoot } from "./cache-witness.ts";

function fixture() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-jsx-cache-witness-")));
  const cwdPhysical = path.join(base, "source"),
    root = path.join(base, "cache"),
    output = path.join(base, "evidence");
  for (const directory of [
    cwdPhysical,
    root,
    output,
    ...["canon", "xdg", "tmp"].map((p) => path.join(root, p)),
  ])
    fs.mkdirSync(directory);
  const env = {
    VIZE_CANON_CACHE_ROOT: path.join(root, "canon"),
    XDG_CACHE_HOME: path.join(root, "xdg"),
    TMPDIR: path.join(root, "tmp"),
    TMP: path.join(root, "tmp"),
    TEMP: path.join(root, "tmp"),
  };
  return {
    base,
    cache: { root, cwdPhysical, env },
    store: new RetentionStore(output),
    output,
    remove: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}
function retained(output: string, reference: BlobReference | undefined) {
  assert(reference);
  return fs.readFileSync(path.join(output, reference.blob));
}
function invalid(run: () => unknown) {
  let observed: InvalidJsxCacheWitness | undefined;
  assert.throws(run, (error: unknown) => {
    if (error instanceof InvalidJsxCacheWitness) {
      observed = error;
      return true;
    }
    return false;
  });
  assert(observed);
  assert(
    observed.observation.witness.invalid.length > 0 ||
      observed.observation.manifestRetentionErrors.length > 0,
  );
  return observed.observation;
}
class RecordingStore extends RetentionStore {
  readonly buffers: Uint8Array[] = [];
  onPut?: (data: Uint8Array) => void;
  override put(data: Uint8Array) {
    this.buffers.push(data);
    const reference = super.put(data);
    this.onPut?.(data);
    return reference;
  }
}
test("observed empty means a complete existing tree, not missing evidence or statelessness", () => {
  const f = fixture();
  try {
    const observation = observeJsxCacheRoot(f.cache, f.store, "after");
    assert.deepEqual(observation.witness.invalid, []);
    assert.deepEqual(
      observation.witness.entries.map((e) => e.kind),
      ["directory", "directory", "directory", "directory"],
    );
    assert(observation.manifest);
    verifyBlob(f.output, observation.manifest);
    assert.deepEqual(
      JSON.parse(retained(f.output, observation.manifest).toString()),
      observation.witness,
    );
    assert.deepEqual(fs.readdirSync(f.cache.root).sort(), ["canon", "tmp", "xdg"]);
  } finally {
    f.remove();
  }
});
test("0B, unknown, hidden and nested files retain the actual full read buffers", () => {
  const f = fixture();
  try {
    fs.mkdirSync(path.join(f.cache.root, "unknown"));
    fs.writeFileSync(
      path.join(f.cache.root, "unknown", ".odd-extension"),
      Buffer.from([0xff, 0, 0x41]),
    );
    fs.writeFileSync(path.join(f.cache.root, "tmp", "empty"), Buffer.alloc(0));
    const store = new RecordingStore(f.output),
      observation = observeJsxCacheRoot(f.cache, store, "before");
    const files = observation.witness.entries.filter((e) => e.kind === "file");
    assert.equal(files.length, 2);
    for (const entry of files) {
      assert(entry.data);
      verifyBlob(f.output, entry.data);
    }
    assert.deepEqual(
      files.map((e) => retained(f.output, e.data)),
      [Buffer.alloc(0), Buffer.from([0xff, 0, 0x41])],
    );
    assert.equal(store.buffers[0]!.byteLength, 0);
    assert.deepEqual(store.buffers[1], Buffer.from([0xff, 0, 0x41]));
  } finally {
    f.remove();
  }
});
test("missing root is explicit invalid evidence and still has an outside manifest", () => {
  const f = fixture();
  try {
    fs.rmSync(f.cache.root, { recursive: true });
    const observation = invalid(() => observeJsxCacheRoot(f.cache, f.store, "after"));
    assert(observation.manifest);
    verifyBlob(f.output, observation.manifest);
    assert.deepEqual(
      observation.witness.entries.map((e) => e.kind),
      ["unreadable"],
    );
    assert.equal(fs.existsSync(f.cache.root), false);
  } finally {
    f.remove();
  }
});
test("wrong environment and retention roots never produce successful observations", () => {
  const f = fixture();
  try {
    const wrong = invalid(() =>
      observeJsxCacheRoot(
        { ...f.cache, env: { ...f.cache.env, TMP: f.cache.cwdPhysical } },
        f.store,
        "before",
      ),
    );
    assert(wrong.manifest);
    assert(fs.existsSync(f.cache.root));
    const inside = new RetentionStore(f.cache.root);
    const unsafe = invalid(() => observeJsxCacheRoot(f.cache, inside, "before"));
    assert.equal(unsafe.manifest, null);
    assert.deepEqual(fs.readdirSync(f.cache.root).sort(), ["canon", "tmp", "xdg"]);
  } finally {
    f.remove();
  }
});
test("a symlinked retention subtree cannot write observer bytes into the cache root", () => {
  const f = fixture();
  try {
    fs.symlinkSync(f.cache.root, path.join(f.output, "retained"));
    const observation = invalid(() => observeJsxCacheRoot(f.cache, f.store, "after"));
    assert.equal(observation.manifest, null);
    assert.deepEqual(fs.readdirSync(f.cache.root).sort(), ["canon", "tmp", "xdg"]);
  } finally {
    f.remove();
  }
});
test("symbolic link target bytes and hard-linked file bytes are retained before invalidity", () => {
  const f = fixture();
  try {
    const original = path.join(f.cache.root, "original");
    fs.writeFileSync(original, "linked data\n");
    fs.linkSync(original, path.join(f.cache.root, "hardlink"));
    fs.symlinkSync("unresolved-target", path.join(f.cache.root, "symbolic"));
    const observation = invalid(() => observeJsxCacheRoot(f.cache, f.store, "after"));
    const entries = observation.witness.entries;
    assert.deepEqual(
      entries.filter((e) => e.kind === "file").map((e) => retained(f.output, e.data)),
      [Buffer.from("linked data\n"), Buffer.from("linked data\n")],
    );
    assert.deepEqual(
      entries.filter((e) => e.kind === "link").map((e) => retained(f.output, e.data)),
      [Buffer.from("unresolved-target")],
    );
    assert(fs.lstatSync(path.join(f.cache.root, "symbolic")).isSymbolicLink());
  } finally {
    f.remove();
  }
});
test("a changed file retains the earlier actual buffer and preserves the changed original", () => {
  const f = fixture();
  try {
    const file = path.join(f.cache.root, "data");
    fs.writeFileSync(file, "before\n");
    const store = new RecordingStore(f.output);
    let changed = false;
    store.onPut = (data) => {
      if (!changed && Buffer.from(data).equals(Buffer.from("before\n"))) {
        changed = true;
        fs.writeFileSync(file, "after with a different size\n");
      }
    };
    const observation = invalid(() => observeJsxCacheRoot(f.cache, store, "after"));
    const entry = observation.witness.entries.find((e) => e.kind === "file");
    assert(entry);
    assert.equal(retained(f.output, entry.data).toString(), "before\n");
    assert.equal(fs.readFileSync(file, "utf8"), "after with a different size\n");
  } finally {
    f.remove();
  }
});
test("directory additions invalidate the single walk rather than triggering a favorable rescan", () => {
  const f = fixture();
  try {
    const file = path.join(f.cache.root, "data");
    fs.writeFileSync(file, "trigger\n");
    const store = new RecordingStore(f.output);
    let changed = false;
    store.onPut = (data) => {
      if (!changed && Buffer.from(data).equals(Buffer.from("trigger\n"))) {
        changed = true;
        fs.writeFileSync(path.join(f.cache.root, "late"), "late data\n");
      }
    };
    const observation = invalid(() => observeJsxCacheRoot(f.cache, store, "after"));
    const root = observation.witness.entries[0]!;
    assert.notDeepEqual(root.namesBeforeBase64, root.namesAfterBase64);
    assert.equal(fs.readFileSync(path.join(f.cache.root, "late"), "utf8"), "late data\n");
  } finally {
    f.remove();
  }
});
test("read failures retain explicit invalid evidence without deleting unreadable originals", (t) => {
  const f = fixture();
  try {
    const file = path.join(f.cache.root, "data");
    fs.writeFileSync(file, "unread\n");
    const ino = fs.statSync(file).ino;
    const original = fs.readFileSync;
    t.mock.method(fs, "readFileSync", (...args: unknown[]) => {
      if (typeof args[0] === "number" && fs.fstatSync(args[0]).ino === ino)
        throw new Error("finite fake read failure");
      return Reflect.apply(original, fs, args);
    });
    const observation = invalid(() => observeJsxCacheRoot(f.cache, f.store, "after"));
    assert(observation.manifest);
    assert.equal(fs.readFileSync(file, "utf8"), "unread\n");
  } finally {
    f.remove();
  }
});
test("virtual byte-name namespace preserves undecodable names without UTF8 path conversion", (t) => {
  const f = fixture();
  try {
    const directory = path.join(f.cache.root, "tmp"),
      backing = path.join(directory, "backing");
    fs.writeFileSync(backing, "byte-named content\n");
    const raw = Buffer.from([0xff, 0xfe]),
      virtual = Buffer.concat([Buffer.from(directory + path.sep), raw]);
    const readdir = fs.readdirSync,
      lstat = fs.lstatSync,
      open = fs.openSync;
    const mapped = (value: unknown) =>
      Buffer.isBuffer(value) && value.equals(virtual) ? backing : value;
    t.mock.method(fs, "readdirSync", (...args: unknown[]) => {
      if (Buffer.isBuffer(args[0]) && args[0].equals(Buffer.from(directory))) {
        assert.deepEqual(args[1], { encoding: "buffer" });
        return [raw];
      }
      return Reflect.apply(readdir, fs, args);
    });
    t.mock.method(fs, "lstatSync", (...args: unknown[]) =>
      Reflect.apply(lstat, fs, [mapped(args[0]), ...args.slice(1)]),
    );
    t.mock.method(fs, "openSync", (...args: unknown[]) =>
      Reflect.apply(open, fs, [mapped(args[0]), ...args.slice(1)]),
    );
    const observation = observeJsxCacheRoot(f.cache, f.store, "after"),
      entry = observation.witness.entries.find((e) => e.kind === "file");
    assert(entry);
    assert.deepEqual(entry.segmentsBase64, [Buffer.from("tmp").toString("base64"), "//4="]);
    assert.equal(retained(f.output, entry.data).toString(), "byte-named content\n");
  } finally {
    f.remove();
  }
});
test("retention failure has an explicit error and no invented manifest reference", () => {
  const f = fixture();
  try {
    class FailingStore extends RetentionStore {
      override put(_data: Uint8Array): BlobReference {
        throw new Error("finite fake retention failure");
      }
    }
    const observation = invalid(() =>
      observeJsxCacheRoot(f.cache, new FailingStore(f.output), "after"),
    );
    assert.equal(observation.manifest, null);
    assert.equal(observation.manifestRetentionErrors.length, 1);
    assert(fs.existsSync(f.cache.root));
  } finally {
    f.remove();
  }
});
test("final manifest refusal stays outside the already serialized filesystem witness", () => {
  const f = fixture();
  try {
    const first = observeJsxCacheRoot(f.cache, f.store, "after");
    assert(first.manifest);
    const file = path.join(f.output, first.manifest.blob);
    fs.chmodSync(file, 0o644);
    fs.writeFileSync(file, "corrupt old manifest\n");
    const observation = invalid(() =>
      observeJsxCacheRoot(f.cache, new RetentionStore(f.output), "after"),
    );
    assert.deepEqual(observation.witness.invalid, []);
    assert.equal(observation.manifestRetentionErrors.length, 1);
    assert(observation.manifest?.retentionError);
    assert.deepEqual(
      JSON.parse(retained(f.output, observation.manifest).toString()),
      observation.witness,
    );
    assert.equal(fs.readFileSync(file, "utf8"), "corrupt old manifest\n");
  } finally {
    f.remove();
  }
});
test("corrupt existing retained bytes refuse while preserving the actual new buffer", () => {
  const f = fixture();
  try {
    const data = Buffer.from("actual cache data\n"),
      hash = createHash("sha256").update(data).digest("hex");
    fs.writeFileSync(path.join(f.cache.root, "data"), data);
    const corrupt = path.join(f.output, "retained/blobs/sha256", hash);
    fs.mkdirSync(path.dirname(corrupt), { recursive: true });
    fs.writeFileSync(corrupt, "corrupt retained data\n");
    const observation = invalid(() => observeJsxCacheRoot(f.cache, f.store, "after")),
      entry = observation.witness.entries.find((e) => e.kind === "file");
    assert(entry?.data?.retentionError);
    assert.deepEqual(retained(f.output, entry.data), data);
    assert.equal(fs.readFileSync(corrupt, "utf8"), "corrupt retained data\n");
  } finally {
    f.remove();
  }
});
test("special entry metadata is retained without opening a FIFO/device/socket", (t) => {
  const f = fixture();
  try {
    const file = path.join(f.cache.root, "special");
    fs.writeFileSync(file, "placeholder");
    const raw = Buffer.from(file),
      lstat = fs.lstatSync,
      open = fs.openSync;
    let opens = 0;
    t.mock.method(fs, "lstatSync", (...args: unknown[]) => {
      const info = Reflect.apply(lstat, fs, args);
      if (Buffer.isBuffer(args[0]) && args[0].equals(raw))
        return {
          ...info,
          mode: (info.mode & ~0o170000n) | 0o010000n,
          isDirectory: () => false,
          isFile: () => false,
          isSymbolicLink: () => false,
        };
      return info;
    });
    t.mock.method(fs, "openSync", (...args: unknown[]) => {
      if (Buffer.isBuffer(args[0]) && args[0].equals(raw)) opens++;
      return Reflect.apply(open, fs, args);
    });
    const observation = invalid(() => observeJsxCacheRoot(f.cache, f.store, "after"));
    assert.equal(opens, 0);
    assert(observation.manifest);
    const manifest = JSON.parse(retained(f.output, observation.manifest).toString());
    assert.equal(manifest.entries.filter((e: { kind: string }) => e.kind === "special").length, 1);
  } finally {
    f.remove();
  }
});
test("readlink buffer identity crosses retention unchanged and is never decoded", (t) => {
  const f = fixture();
  try {
    fs.symlinkSync("target", path.join(f.cache.root, "symbolic"));
    const original = fs.readlinkSync;
    let actual: Buffer | undefined;
    t.mock.method(fs, "readlinkSync", (...args: unknown[]) => {
      assert.deepEqual(args[1], { encoding: "buffer" });
      const data = Reflect.apply(original, fs, args);
      assert(Buffer.isBuffer(data));
      actual = data;
      return data;
    });
    const store = new RecordingStore(f.output);
    invalid(() => observeJsxCacheRoot(f.cache, store, "after"));
    assert(actual);
    assert.equal(
      store.buffers.some((data) => data === actual),
      true,
    );
  } finally {
    f.remove();
  }
});
test("invalid observations propagate through the existing lifecycle and preserve its original root", () => {
  const f = fixture();
  let captured = "";
  try {
    assert.throws(
      () =>
        withRetainedObservationCache(f.cache.cwdPhysical, f.output, (cache) => {
          captured = cache.root;
          fs.symlinkSync("missing", path.join(cache.root, "link"));
          return observeJsxCacheRoot(cache, f.store, "after");
        }),
      InvalidJsxCacheWitness,
    );
    assert(fs.existsSync(captured));
    assert(fs.lstatSync(path.join(captured, "link")).isSymbolicLink());
    const records = fs
      .readdirSync(path.join(f.output, "cache-lifecycle"))
      .map((p) => JSON.parse(fs.readFileSync(path.join(f.output, "cache-lifecycle", p), "utf8")));
    assert.deepEqual(
      records.map((r) => r.state),
      ["preserved"],
    );
  } finally {
    if (captured) fs.rmSync(captured, { recursive: true, force: true });
    f.remove();
  }
});
