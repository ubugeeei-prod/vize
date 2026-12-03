import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { captureCommand } from "../../tools/ci/commands/creusot-metadata-capture.ts";
import {
  ARCHIVE_NAME,
  exportTransport,
  importTransport,
  parseTransport,
  type BinaryCommand,
  type Transport,
} from "../../tools/ci/commands/creusot-toolchain-transport.ts";

const temp = realpathSync(mkdtempSync(join(tmpdir(), "vize-creusot-transport-")));
after(() => rmSync(temp, { recursive: true, force: true }));
const paths = [
  "/nix/store/00000000000000000000000000000000-inert-first",
  "/nix/store/11111111111111111111111111111111-inert-last",
];
const payload = Buffer.from([0, 255, 42, 17, 0, 128]);
const sha = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
function fixture() {
  const root = mkdtempSync(join(temp, "fixture-"));
  const artifact = join(root, "artifact"),
    metadata = join(artifact, "metadata");
  mkdirSync(metadata, { recursive: true });
  return { root, artifact, metadata };
}
function exporter(bytes = payload): BinaryCommand {
  return (args, directory, options) => {
    assert.deepEqual(args, ["nix-store", "--export", ...paths]);
    assert(options?.outputPath && !options.inputPath);
    return captureCommand(
      [
        process.execPath,
        fileURLToPath(new URL("./programs/transport-export-bytes.cjs", import.meta.url)),
        bytes.toString("base64"),
      ],
      directory,
      options,
    );
  };
}
function importer(calls: string[][], bytes = payload, imported = paths): BinaryCommand {
  return (args, directory, options) => {
    calls.push([...args]);
    assert.deepEqual(args, ["nix-store", "--import"]);
    assert(options?.inputPath && !options.outputPath);
    assert.deepEqual(readFileSync(options.inputPath), bytes);
    return captureCommand(
      [
        process.execPath,
        fileURLToPath(new URL("./programs/transport-import-paths.cjs", import.meta.url)),
        imported.join("\n") + "\n",
      ],
      directory,
      options,
    );
  };
}
async function sealed() {
  const f = fixture();
  return { ...f, transport: await exportTransport(paths, f.artifact, f.metadata, exporter()) };
}
void test("required closure transport preserves binary bytes through export, compression and import", async () => {
  const f = await sealed(),
    calls: string[][] = [];
  const archive = readFileSync(join(f.artifact, ARCHIVE_NAME));
  assert.equal(f.transport.archiveSha256, sha(archive));
  assert.equal(f.transport.archiveBytes, archive.length);
  assert.equal(f.transport.narSha256, sha(payload));
  assert.equal(f.transport.narBytes, payload.length);
  await importTransport(f.transport, paths, f.artifact, f.metadata, importer(calls));
  assert.equal(calls.length, 1);
});
for (const [name, mutate] of [
  ["missing descriptor", () => undefined],
  ["old transport", (v: Transport) => ({ ...v, format: "cache" })],
  ["external filename", (v: Transport) => ({ ...v, file: "../foreign.nar.gz" })],
  ["unknown field", (v: Transport) => ({ ...v, extra: true })],
  ["unknown digest", (v: Transport) => ({ ...v, narSha256: 7 })],
  ["zero bytes", (v: Transport) => ({ ...v, archiveBytes: 0 })],
  ["unsafe count", (v: Transport) => ({ ...v, narBytes: Number.MAX_SAFE_INTEGER + 1 })],
] as const)
  void test(`transport schema rejects ${name}`, async () => {
    const f = await sealed();
    assert.throws(() => parseTransport(mutate(f.transport)));
  });
for (const [name, mutate] of [
  ["compressed size", (v: Transport) => ({ ...v, archiveBytes: v.archiveBytes + 1 })],
  ["compressed digest", (v: Transport) => ({ ...v, archiveSha256: "0".repeat(64) })],
  ["export size", (v: Transport) => ({ ...v, narBytes: v.narBytes + 1 })],
  ["expansion over sealed size", (v: Transport) => ({ ...v, narBytes: v.narBytes - 1 })],
  ["export digest", (v: Transport) => ({ ...v, narSha256: "0".repeat(64) })],
] as const)
  void test(`changed ${name} rejects before store mutation`, async () => {
    const f = await sealed(),
      calls: string[][] = [];
    await assert.rejects(
      importTransport(mutate(f.transport), paths, f.artifact, f.metadata, importer(calls)),
    );
    assert.equal(calls.length, 0);
  });
for (const name of ["missing", "symlink", "truncated", "changed", "invalid gzip"])
  void test(`${name} archive rejects before store mutation`, async () => {
    const f = await sealed(),
      archive = join(f.artifact, ARCHIVE_NAME),
      calls: string[][] = [];
    const bytes = readFileSync(archive);
    if (name === "missing") rmSync(archive);
    if (name === "symlink") {
      rmSync(archive);
      const foreign = join(f.root, "foreign");
      writeFileSync(foreign, bytes);
      symlinkSync(foreign, archive);
    }
    if (name === "truncated") writeFileSync(archive, bytes.subarray(0, -1));
    if (name === "changed") {
      bytes[0] = bytes[0]! ^ 1;
      writeFileSync(archive, bytes);
    }
    if (name === "invalid gzip") {
      writeFileSync(archive, payload);
      f.transport.archiveSha256 = sha(payload);
      f.transport.archiveBytes = payload.length;
    }
    await assert.rejects(
      importTransport(f.transport, paths, f.artifact, f.metadata, importer(calls)),
    );
    assert.equal(calls.length, 0);
  });
for (const [name, imported] of [
  ["missing last path", paths.slice(0, -1)],
  ["duplicate path", [...paths, paths[0]!]],
  ["foreign path", [...paths, "/nix/store/22222222222222222222222222222222-foreign"]],
] as const)
  void test(`store import rejects ${name}`, async () => {
    const f = await sealed();
    await assert.rejects(
      importTransport(
        f.transport,
        paths,
        f.artifact,
        f.metadata,
        importer([], payload, [...imported]),
      ),
    );
  });
void test("an already warm cache cannot substitute for missing required transport bytes", async () => {
  const f = await sealed();
  rmSync(join(f.artifact, ARCHIVE_NAME));
  let imported = false;
  await assert.rejects(
    importTransport(f.transport, paths, f.artifact, f.metadata, () => {
      imported = true;
      throw new Error("must not run");
    }),
  );
  assert.equal(imported, false);
});
void test("export refuses an incomplete/noncanonical path request and refuses archive replacement", async () => {
  const f = fixture();
  for (const value of [[], [...paths].reverse(), [...paths, paths[0]!], ["/tmp/foreign"]])
    await assert.rejects(exportTransport(value, f.artifact, f.metadata, exporter()));
  await exportTransport(paths, f.artifact, f.metadata, exporter());
  await assert.rejects(exportTransport(paths, f.artifact, f.metadata, exporter()));
});
void test("failed export/import keeps raw binary output and termination metadata", async () => {
  const f = fixture();
  const fail: BinaryCommand = (_args, directory, options) =>
    captureCommand(
      [
        process.execPath,
        fileURLToPath(new URL("./programs/transport-failure-bytes.cjs", import.meta.url)),
      ],
      directory,
      options,
    );
  await assert.rejects(exportTransport(paths, f.artifact, f.metadata, fail));
  const sealed = await exportTransport(paths, f.artifact, f.metadata, exporter());
  await assert.rejects(importTransport(sealed, paths, f.artifact, f.metadata, fail));
  const failures = readdirSync(f.metadata)
    .filter((name) => name.endsWith(".status.json"))
    .map((name) => {
      const value: unknown = JSON.parse(readFileSync(join(f.metadata, name), "utf8"));
      assert(value !== null && typeof value === "object" && !Array.isArray(value));
      return Object.fromEntries(Object.entries(value));
    })
    .filter((row) => row.exitCode === 3);
  assert.equal(failures.length, 2);
  for (const row of failures) {
    assert(typeof row.stdout === "string" && typeof row.stderr === "string");
    assert.deepEqual(readFileSync(row.stdout), Buffer.from([0, 255]));
    assert.equal(readFileSync(row.stderr, "utf8"), "binary-failure");
  }
});
void test("gzip expansion bound applies to actual bytes rather than compressed file length", async () => {
  const f = fixture(),
    bytes = Buffer.alloc(1024 * 1024, 0),
    archive = gzipSync(bytes);
  writeFileSync(join(f.artifact, ARCHIVE_NAME), archive);
  let imported = false;
  await assert.rejects(
    importTransport(
      {
        format: "nix-store-export-gzip",
        file: ARCHIVE_NAME,
        archiveSha256: sha(archive),
        archiveBytes: archive.length,
        narSha256: sha(bytes),
        narBytes: bytes.length - 1,
      },
      paths,
      f.artifact,
      f.metadata,
      () => {
        imported = true;
        throw new Error("must not run");
      },
    ),
    { message: "transport expansion exceeds sealed NAR size" },
  );
  assert.equal(imported, false);
});
