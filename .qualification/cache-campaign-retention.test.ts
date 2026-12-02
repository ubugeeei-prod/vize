import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cacheWitness } from "./cache-campaign-cache.ts";
import { archiveFileList, auditRetainedCampaign } from "./cache-campaign-archive.ts";
import {
  RetentionStore,
  retainBinary,
  verifyBlob,
  verifyNormalBinaries,
  verifyWitnessRetention,
} from "./cache-campaign-retention.ts";
import { sha } from "./cache-campaign-schema.ts";
import { withFixture } from "./cache-campaign-fixtures.ts";

test("actual witness bytes remain independently rehashable after fresh cache cleanup", () => {
  withFixture(({ campaign }) => {
    const row = campaign.invoke(
      "check-1",
      "fresh",
      "candidate",
      0,
      "timing",
      0,
      campaign.root("check-1", "fresh", "candidate", 0, "timing", 0),
    );
    assert(row.after && row.afterManifest);
    assert(!existsSync(row.cacheRoot));
    verifyWitnessRetention(campaign.output, row.after);
    for (const entry of [...row.after.receipts, ...row.after.buildInfo]) {
      assert(entry.blob);
      const data = readFileSync(join(campaign.output, entry.blob));
      assert.equal(data.byteLength, entry.bytes);
      assert.equal(sha(data), entry.sha256);
    }
    const manifest = readFileSync(join(campaign.output, row.afterManifest.path));
    assert.equal(sha(manifest), row.afterManifest.sha256);
    assert.deepEqual(
      (JSON.parse(manifest.toString("utf8")) as { witness: unknown }).witness,
      row.after,
    );
    const files = archiveFileList(campaign.output);
    assert(files.includes(row.afterManifest.path));
    assert(files.some((path) => path.startsWith("retained/blobs/sha256/")));
  });
});

test("retained blobs and build-info witnesses refuse symlink escapes instead of hiding archive omissions", () => {
  const root = mkdtempSync(join(tmpdir(), "retention-path-controls-"));
  try {
    const outside = new RetentionStore(join(root, "outside"));
    const reference = outside.put(Buffer.from("retained outside bytes\n"));
    const output = join(root, "output");
    mkdirSync(output);
    symlinkSync(join(outside.output, "retained"), join(output, "retained"));
    assert.throws(() => verifyBlob(output, reference), /symlink/u);
    assert.throws(() => new RetentionStore(output).put(Buffer.from("new data\n")), /symlink/u);
    const cache = join(root, "cache");
    mkdirSync(cache);
    symlinkSync(join(outside.output, reference.blob), join(cache, "linked.tsbuildinfo"));
    const witness = cacheWitness(cache, new RetentionStore(join(root, "safe-output")));
    assert(witness.invalid?.some((message) => message.includes("symlinks cannot qualify")));
    assert.throws(() => verifyWitnessRetention(root, witness), /invalid witness/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("retention refuses missing or wrong blobs and preserves the observed bytes on a corrupt slot", () => {
  withFixture(({ campaign }) => {
    const row = campaign.invoke(
      "check-1",
      "fresh",
      "candidate",
      0,
      "timing",
      0,
      campaign.root("check-1", "fresh", "candidate", 0, "timing", 0),
    );
    assert(row.after);
    const entry = row.after.buildInfo[0]!;
    assert(entry.blob);
    const path = join(campaign.output, entry.blob),
      data = readFileSync(path);
    rmSync(path);
    assert.throws(() => verifyWitnessRetention(campaign.output, row.after!));
    writeFileSync(path, Buffer.alloc(data.length));
    assert.throws(() => verifyWitnessRetention(campaign.output, row.after!), /bytes changed/u);
    const refused = campaign.retention.put(data);
    assert(refused.retentionError);
    assert.equal(sha(readFileSync(join(campaign.output, refused.blob))), entry.sha256);
    assert.throws(() => verifyBlob(campaign.output, refused), /refused/u);
    assert.equal(auditRetainedCampaign(campaign.output, campaign.plan).status, "HOLD");
  });
});

test("malformed receipts and every other witness file are archived before refusal and cleanup", () => {
  withFixture(({ campaign }) => {
    assert.throws(
      () =>
        campaign.invoke(
          "check-1",
          "fresh",
          "candidate",
          0,
          "timing",
          0,
          campaign.root("check-1", "fresh", "candidate", 0, "timing", 0),
        ),
      /invalid after witness/u,
    );
    const row = campaign.raw[0]!;
    assert(row.after?.invalid && row.afterManifest);
    assert(existsSync(row.cacheRoot), "uncertain witness bytes keep the original root available");
    const receipt = row.after.receipts[0]!,
      info = row.after.buildInfo[0]!;
    assert(receipt.blob && info.blob);
    assert.equal(readFileSync(join(campaign.output, receipt.blob), "utf8"), "invalid receipt JSON");
    assert.equal(sha(readFileSync(join(campaign.output, info.blob))), info.sha256);
    assert.throws(() => verifyWitnessRetention(campaign.output, row.after!), /invalid witness/u);
  }, "invalid-receipt");
});

test("one snapshot buffer supplies hashes and deduplicated blobs despite later source mutation", () => {
  const root = mkdtempSync(join(tmpdir(), "snapshot-controls-"));
  try {
    const cache = join(root, "cache"),
      output = join(root, "output");
    mkdirSync(cache);
    const bytes = Buffer.from("same original bytes\n");
    writeFileSync(join(cache, "one.tsbuildinfo"), bytes);
    writeFileSync(join(cache, "two.tsbuildinfo"), bytes);
    const store = new RetentionStore(output),
      snapshot = cacheWitness(cache, store);
    assert.equal(snapshot.buildInfo.length, 2);
    assert.equal(snapshot.buildInfo[0]!.blob, snapshot.buildInfo[1]!.blob);
    writeFileSync(join(cache, "one.tsbuildinfo"), "different later source bytes\n");
    rmSync(cache, { recursive: true });
    verifyWitnessRetention(output, snapshot);
    assert.deepEqual(readFileSync(join(output, snapshot.buildInfo[0]!.blob!)), bytes);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("normal ELF and pinned Corsa byte images survive source cleanup and cannot be replaced by loader stubs", () => {
  const root = mkdtempSync(join(tmpdir(), "elf-retention-controls-"));
  try {
    const store = new RetentionStore(join(root, "output"));
    const images = (["base", "head", "corsa"] as const).map((label, index) => {
      const bytes = Buffer.alloc(80);
      bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
      bytes.writeUInt16LE(2, 16);
      bytes.writeUInt16LE(62, 18);
      bytes.writeUInt32LE(1, 20);
      bytes.writeUInt16LE(64, 52);
      bytes[79] = index;
      const path = join(root, label);
      writeFileSync(path, bytes);
      const image = retainBinary(store, path, label);
      rmSync(path);
      return image;
    });
    const corsa = images.find((image) => image.label === "corsa")!;
    verifyNormalBinaries(store.output, images, corsa.sha256);
    const path = join(root, "typed-loader");
    writeFileSync(path, "#!/node\nimport('typed-fixture.ts');\n");
    const loader = retainBinary(store, path, "head");
    assert.throws(
      () => verifyNormalBinaries(store.output, [images[0]!, loader, corsa], corsa.sha256),
      /ELF/u,
    );
    assert.throws(
      () => verifyNormalBinaries(store.output, images, "0".repeat(64)),
      /Corsa pin changed/u,
    );
    chmodSync(join(store.output, images[1]!.blob), 0o644);
    writeFileSync(join(store.output, images[1]!.blob), "wrong bytes");
    assert.throws(() => verifyNormalBinaries(store.output, images, corsa.sha256));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
