import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { ZipWriter } from "../../tools/support/compat/github/artifact-payload-zip.ts";
import { archivePath, authenticateZip, consumeRawTar, digest } from "./archive.ts";
import { independentPacket } from "./raw.ts";
import { packetReplayCases } from "../fixtures/formatter-packet-replay.ts";
import { formatterPacket as originalPacket } from "../fixtures/formatter-packet-9626.ts";

function member(name: string, body = Buffer.alloc(0), kind = "0"): Buffer {
  const b = Buffer.alloc(512);
  b.write(name);
  b.write("0000644\0", 100);
  b.write("0000000\0", 108);
  b.write("0000000\0", 116);
  b.write(body.length.toString(8).padStart(11, "0") + "\0", 124);
  b.fill(32, 148, 156);
  b.write(kind, 156);
  b.write("ustar\0", 257);
  b.write("00", 263);
  let sum = 0;
  for (const byte of b) sum += byte;
  b.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([b, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}
async function archive(tar: Buffer, check: (path: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "formatter-audit-archive-")),
    path = join(dir, "raw.zip");
  try {
    const zip = new ZipWriter(path, true);
    await zip.add("formatter-F4-raw.tgz", gzipSync(tar));
    zip.close();
    await check(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const limits = () => ({ deadlineMs: Date.now() + 10_000, maxMembers: 10, expandedBytes: 1024 });
test("official whole ZIP, every inert tar payload including empty records, and full EOF join before credit", async () => {
  await archive(
    Buffer.concat([
      member("formatter-F4/", Buffer.alloc(0), "5"),
      member("formatter-F4/a.json", Buffer.from("{}")),
      member("formatter-F4/empty"),
      Buffer.alloc(1024),
    ]),
    async (path) => {
      const bytes = readFileSync(path),
        entries = await authenticateZip(
          path,
          { id: 1, name: "fixture", bytes: bytes.length, sha256: digest(bytes) },
          Date.now() + 10_000,
        );
      const observed: string[] = [];
      const result = await consumeRawTar({
        zip: path,
        entry: entries[0]!,
        owner: "formatter-F4",
        limits: limits(),
        retain: (path) => path.endsWith(".json"),
        onMember(path, _image, data) {
          observed.push(path);
          assert.equal(data === null, !path.endsWith(".json"));
        },
      });
      assert.deepEqual(observed, ["formatter-F4/a.json", "formatter-F4/empty"]);
      assert.equal(result.files, 2);
      assert.equal(result.expandedBytes, 2);
      assert.deepEqual(result.memberDigests.get("formatter-F4/empty"), {
        bytes: 0,
        sha256: digest(""),
      });
      await assert.rejects(
        authenticateZip(
          path,
          { id: 1, name: "fixture", bytes: bytes.length, sha256: "0".repeat(64) },
          Date.now() + 10_000,
        ),
      );
    },
  );
});
test("artifact consumer refuses aliases, links, duplicate paths, resource caps and complete-EOF faults", async () => {
  for (const path of [
    "../escape",
    "/absolute",
    "formatter-F4/../escape",
    "formatter-F4//alias",
    "formatter-F4/./alias",
    "formatter-F4\\alias",
    "formatter-F4/\0tail",
  ])
    assert.throws(() => archivePath(path));
  for (const tar of [
    Buffer.concat([member("formatter-F4/a", Buffer.from("x"), "2"), Buffer.alloc(1024)]),
    Buffer.concat([member("formatter-F4/a"), member("formatter-F4/a"), Buffer.alloc(1024)]),
    Buffer.concat([member("formatter-F4/a"), Buffer.alloc(512)]),
    Buffer.concat([member("formatter-F4/a"), Buffer.alloc(1024), Buffer.alloc(512, 1)]),
    Buffer.concat([member("foreign/a"), Buffer.alloc(1024)]),
  ])
    await archive(tar, async (path) => {
      const b = readFileSync(path),
        entries = await authenticateZip(
          path,
          { id: 1, name: "fixture", bytes: b.length, sha256: digest(b) },
          Date.now() + 10_000,
        );
      await assert.rejects(
        consumeRawTar({
          zip: path,
          entry: entries[0]!,
          owner: "formatter-F4",
          limits: limits(),
          retain: () => false,
          onMember() {},
        }),
      );
    });
  await archive(
    Buffer.concat([member("formatter-F4/a", Buffer.from("ab")), Buffer.alloc(1024)]),
    async (path) => {
      const b = readFileSync(path),
        entries = await authenticateZip(
          path,
          { id: 1, name: "fixture", bytes: b.length, sha256: digest(b) },
          Date.now() + 10_000,
        );
      for (const cap of [
        { ...limits(), expandedBytes: 1 },
        { ...limits(), deadlineMs: Date.now() - 1 },
      ])
        await assert.rejects(
          consumeRawTar({
            zip: path,
            entry: entries[0]!,
            owner: "formatter-F4",
            limits: cap,
            retain: () => false,
            onMember() {},
          }),
        );
    },
  );
});
test("independent complete-packet decoder matches all authenticated originals without sorting whole diagnostic content", () => {
  const files = Array.from(
    { length: 1000 },
    (_, i) => `Component${String(i).padStart(4, "0")}.vue`,
  );
  for (const row of packetReplayCases) {
    const body = readFileSync(
      new URL(`../fixtures/formatter-packet-raw/${row.stderr.file}`, import.meta.url),
    );
    assert.equal(digest(body), row.stderr.sha256);
    assert.equal(body.length, row.stderr.bytes);
    assert.deepEqual(
      independentPacket(body, row.ordered, row.mode === "write"),
      originalPacket({
        stdout: Buffer.alloc(0),
        stderr: body,
        status: row.status,
        signal: row.signal,
        error: row.error,
        files,
        changed: files,
        ordered: row.ordered,
        mode: row.mode,
      }),
    );
    const text = body.toString("utf8");
    for (const invalid of [
      body.subarray(0, -1),
      Buffer.concat([Buffer.from([255]), body]),
      Buffer.from(text.replace("Component0000.vue\n", "Component0000.vue\n  multiline detail\n")),
      Buffer.from(text.replace("Component0001.vue", "Component0000.vue")),
      Buffer.from(text + "extra\n"),
    ])
      assert.throws(() => independentPacket(invalid, row.ordered, row.mode === "write"));
  }
});
