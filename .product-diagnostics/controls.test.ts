import assert from "node:assert/strict";
import { constants as bufferConstants } from "node:buffer";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { captureProcess } from "./capture-process.ts";
import {
  actualArtifact,
  cargoRows,
  compilerInputs,
  noCompilerOverrides,
  oneLaw,
  parseFx4,
  realPackets,
  sameText,
  sha,
  utf8,
} from "./contract.ts";
import { cleanEnv, requiredBackend, sourceProof } from "./common.ts";
import {
  protocolText,
  protocolTextLimitBytes,
  requireUtf8,
  scanChunks,
  scanFile,
} from "./stream-output.ts";
const directory = dirname(fileURLToPath(import.meta.url));
function retainProcessControl(
  label: string,
  result: Awaited<ReturnType<typeof captureProcess>>,
  stdout: string,
  stderr: string,
): void {
  const root = process.env.PRODUCT_CONTROL_EVIDENCE;
  if (!root) return;
  const out = join(root, label);
  mkdirSync(out, { recursive: true });
  copyFileSync(stdout, join(out, "stdout"));
  copyFileSync(stderr, join(out, "stderr"));
  writeFileSync(
    join(out, "process.json"),
    JSON.stringify(
      {
        ...result,
        stdoutSha256: sha(readFileSync(stdout)),
        stderrSha256: sha(readFileSync(stderr)),
      },
      null,
      2,
    ) + "\n",
  );
}
test("FX4 manifest rejects changed source tree count and ignored selection", () => {
  const source: unknown = JSON.parse(readFileSync(join(directory, "fx4.json"), "utf8"));
  parseFx4(source);
  for (const change of [
    { source: "a".repeat(40) },
    { tree: "a".repeat(40) },
    { total: 0 },
    { targets: [] },
    { runtime: { version: "wrong", sha256: "a".repeat(64) } },
  ])
    assert.throws(() => parseFx4({ ...(source as object), ...change }));
});
test("source custody refuses dirty working files wrong source and changed lock bytes", () => {
  const root = mkdtempSync(join(tmpdir(), "product-source-control-")),
    path = "Cargo.lock";
  try {
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { stdio: ["ignore", "pipe", "pipe"] })
        .toString()
        .trim();
    git("init", "-q");
    writeFileSync(join(root, path), "pinned\n");
    git("add", path);
    git(
      "-c",
      "user.name=Control",
      "-c",
      "user.email=control@example.invalid",
      "commit",
      "-qm",
      "test: fixture",
    );
    const source = {
      source: git("rev-parse", "HEAD"),
      tree: git("rev-parse", "HEAD^{tree}"),
      files: [{ path, sha256: sha("pinned\n") }],
    };
    sourceProof(root, source, root, false);
    assert.throws(() => sourceProof(root, { ...source, source: "a".repeat(40) }, root, false));
    assert.throws(() =>
      sourceProof(root, { ...source, files: [{ path, sha256: sha("changed\n") }] }, root, false),
    );
    writeFileSync(join(root, path), "changed\n");
    assert.throws(() => sourceProof(root, source, root, false));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("actual Cargo artifact cannot substitute fresh native test profile or target", () => {
  const artifact = {
    reason: "compiler-artifact",
    fresh: false,
    target: { name: "vize_maestro", kind: ["lib"] },
    profile: { test: true, debug_assertions: true, debuginfo: 0, opt_level: "0" },
    features: ["default", "native", "glyph", "retained-program"],
    executable: "/owned/test",
  };
  const check = (row: unknown) =>
    actualArtifact([row as Record<string, unknown>], "vize_maestro", true, "ci", [
      "default",
      "native",
    ]);
  check(artifact);
  for (const change of [
    { fresh: true },
    { target: { name: "wrong", kind: ["lib"] } },
    { profile: { ...artifact.profile, test: false } },
    { profile: { ...artifact.profile, debug_assertions: false } },
    { profile: { ...artifact.profile, debuginfo: 2 } },
    { features: ["default"] },
  ])
    assert.throws(() => check({ ...artifact, ...change }));
  cargoRows(JSON.stringify({ reason: "build-finished", success: true }) + "\n");
  for (const value of [
    "unknown\n",
    "[]\n",
    "null\n",
    '{"reason":"unknown"}\n',
    '{"reason":"build-finished","success":false}\n',
    "",
  ])
    assert.throws(() => cargoRows(value));
});
test("exact positive Rust law cannot be replaced by zero ignored or differently named tests", () => {
  const stdout =
    "test owner::law ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 4 filtered out; finished in 0.01s\n";
  oneLaw(stdout, "owner::law");
  for (const text of [
    stdout.replace("1 passed", "0 passed"),
    stdout.replace("0 ignored", "1 ignored"),
    stdout.replace("owner::law", "owner::other"),
    stdout + stdout,
  ])
    assert.throws(() => oneLaw(text, "owner::law"));
});
test("all nine immutable runtime packet markers retain independent line endings and versions", () => {
  const lines = ["\\n", "\\r", "\\r\\n"].flatMap((newline) =>
    [
      [0, 7],
      [1, 8],
      [2, 1],
    ].map(
      ([blank, version]) =>
        `whole real-tsgo packet newline="${newline}",blank_lines=${blank},version=${version}: [`,
    ),
  );
  realPackets(lines.join("\n"));
  for (const changed of [
    lines.slice(1),
    [...lines, lines[0]!],
    lines.map((line) => line.replace("version=8", "version=1")),
  ])
    assert.throws(() => realPackets(changed.join("\n")));
});
function elf(text: string, address = 4096n): Buffer {
  const bytes = Buffer.alloc(512);
  Buffer.from("7f454c460201", "hex").copy(bytes);
  bytes.writeUInt16LE(62, 18);
  bytes.writeBigUInt64LE(64n, 40);
  bytes.writeUInt16LE(64, 58);
  bytes.writeUInt16LE(3, 60);
  bytes.writeUInt16LE(1, 62);
  bytes.writeBigUInt64LE(256n, 64 + 64 + 24);
  bytes.writeBigUInt64LE(17n, 64 + 64 + 32);
  Buffer.from("\0.shstrtab\0.text\0").copy(bytes, 256);
  bytes.writeUInt32LE(11, 64 + 128);
  bytes.writeBigUInt64LE(address, 64 + 128 + 16);
  bytes.writeBigUInt64LE(320n, 64 + 128 + 24);
  bytes.writeBigUInt64LE(BigInt(text.length), 64 + 128 + 32);
  Buffer.from(text).copy(bytes, 320);
  return bytes;
}
test("symbol names require exact ordinary text bytes and virtual addresses", () => {
  sameText(elf("abcd"), elf("abcd"));
  assert.throws(() => sameText(elf("abcd"), elf("abce")));
  assert.throws(() => sameText(elf("abcd"), elf("abcd", 8192n)));
  assert.throws(() => sameText(Buffer.from("notELF"), elf("abcd")));
});
test("timed out child preserves its actual stdout and stderr bytes before refusal", async () => {
  const root = mkdtempSync(join(tmpdir(), "product-capture-control-")),
    stdout = join(root, "stdout"),
    stderr = join(root, "stderr");
  try {
    const result = await captureProcess(
      process.execPath,
      [join(directory, "process-fixture.ts"), "timeout"],
      { cwd: root, env: process.env, timeout: 500, stdout, stderr },
    );
    retainProcessControl("timeout", result, stdout, stderr);
    assert.notEqual(result.error, null);
    assert.equal(result.signal, "SIGKILL");
    assert.equal(readFileSync(stdout, "utf8"), "partial stdout\n");
    assert.equal(readFileSync(stderr, "utf8"), "partial stderr\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("native custody admits pinned required backend while eliminating fallback overrides", () => {
  const env = cleanEnv({
    VIZE_TEST_REQUIRE_TSGO: "1",
    VIZE_TEST_TSGO_PATH: "/pinned/tsgo",
    CORSA_PATH: "/pinned/tsgo",
    INSTA_UPDATE: "no",
  });
  assert.equal(env.VIZE_TEST_REQUIRE_TSGO, "1");
  assert.equal(env.VIZE_TEST_TSGO_PATH, env.CORSA_PATH);
  assert.equal(env.VIZE_TEST_DISABLE_TSGO, undefined);
  assert.equal(env.INSTA_UPDATE, "no");
  assert.equal(env.RUSTFLAGS, undefined);
  const root = mkdtempSync(join(tmpdir(), "product-backend-control-")),
    path = join(root, "runtime");
  try {
    assert.throws(() => requiredBackend(path, sha("pinned")));
    writeFileSync(path, "pinned");
    chmodSync(path, 0o755);
    assert.equal(requiredBackend(path, sha("pinned")), realpathSync(path));
    assert.throws(() => requiredBackend(path, sha("different")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("invalid UTF8 stdout and stderr refuse after raw bytes and status are retained", async () => {
  const root = mkdtempSync(join(tmpdir(), "product-utf8-control-")),
    stdout = join(root, "stdout"),
    stderr = join(root, "stderr");
  try {
    const result = await captureProcess(
      process.execPath,
      [join(directory, "process-fixture.ts"), "invalid-utf8"],
      { cwd: root, env: process.env, timeout: 2_000, stdout, stderr },
    );
    retainProcessControl("invalid-utf8", result, stdout, stderr);
    writeFileSync(join(root, "status.json"), JSON.stringify(result));
    assert.equal(result.status, 0);
    assert.equal(result.signal, null);
    assert.equal(result.error, null);
    assert.equal(result.directClosed, true);
    assert.equal(result.cleanup.confirmed, true);
    assert.equal(result.cleanup.residualAtClose, false);
    assert.deepEqual(readFileSync(stdout), Buffer.from([0xc3, 0x28]));
    assert.deepEqual(readFileSync(stderr), Buffer.from([0xff]));
    assert.throws(() => utf8(readFileSync(stdout)));
    assert.throws(() => utf8(readFileSync(stderr)));
    assert.equal(utf8(Buffer.from("雪🌸\ufeff")), "雪🌸\ufeff");
    assert.equal(utf8(Buffer.from("\ufeffexact")), "\ufeffexact");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("compiler source target flags linker and profile overrides cannot alter ordinary recipes", () => {
  noCompilerOverrides(compilerInputs({}));
  for (const name of [
    "RUSTC",
    "RUSTC_BOOTSTRAP",
    "RUSTFLAGS",
    "CARGO_BUILD_RUSTC",
    "CARGO_BUILD_RUSTFLAGS",
    "CARGO_BUILD_TARGET",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
    "CARGO_TARGET_OTHER_RUSTFLAGS",
    "CARGO_PROFILE_RELEASE_LTO",
  ])
    assert.throws(() => noCompilerOverrides(compilerInputs({ [name]: "unexpected" })));
  assert.throws(() => noCompilerOverrides(compilerInputs({ RUSTFLAGS: "" })));
});

test("an exit0 parent with a live inherited-FD grandchild refuses while a clean child passes", async () => {
  const root = mkdtempSync(join(tmpdir(), "product-descendant-control-"));
  try {
    for (const mode of ["success", "exit0-grandchild"] as const) {
      const stdout = join(root, `${mode}.stdout`),
        stderr = join(root, `${mode}.stderr`),
        marker = join(root, `${mode}.pid`);
      const result = await captureProcess(
        process.execPath,
        [join(directory, "process-fixture.ts"), mode, marker],
        { cwd: root, env: process.env, timeout: 2_000, stdout, stderr },
      );
      retainProcessControl(mode, result, stdout, stderr);
      assert.equal(result.status, 0);
      assert.equal(result.directClosed, true);
      if (mode === "success") {
        assert.equal(result.error, null);
        assert.equal(result.cleanup.confirmed, true);
        assert.equal(result.cleanup.residualAtClose, false);
      } else {
        assert(Number(readFileSync(marker, "utf8")) > 0);
        assert.notEqual(result.error, null);
        assert.equal(result.cleanup.residualAtClose, true);
        assert.equal(result.cleanup.killAttempted, true);
        const final = readFileSync(stdout);
        await new Promise((done) => setTimeout(done, 50));
        assert.deepEqual(readFileSync(stdout), final);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("timed out owned grandchildren retain cleanup uncertainty and cannot qualify as success", async () => {
  const root = mkdtempSync(join(tmpdir(), "product-descendant-timeout-")),
    stdout = join(root, "stdout"),
    stderr = join(root, "stderr"),
    marker = join(root, "pid");
  try {
    const result = await captureProcess(
      process.execPath,
      [join(directory, "process-fixture.ts"), "timeout-grandchild", marker],
      { cwd: root, env: process.env, timeout: 2_000, stdout, stderr },
    );
    retainProcessControl("timeout-grandchild", result, stdout, stderr);
    assert(Number(readFileSync(marker, "utf8")) > 0);
    assert.notEqual(result.error, null);
    assert.equal(result.cleanup.killAttempted, true);
    assert(result.executionTimeoutMs + result.cleanupReserveMs <= result.timeoutMs);
    assert(result.status !== 0 || result.error !== null);
    assert(readFileSync(stdout, "utf8").includes("grandchild stdout"));
    assert(readFileSync(stderr, "utf8").includes("grandchild stderr"));
    const final = readFileSync(stdout);
    await new Promise((done) => setTimeout(done, 50));
    assert.deepEqual(readFileSync(stdout), final);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("opaque streaming exceeds the real V8 string limit with bounded chunks and complete byte count", async () => {
  const chunk = Buffer.alloc(64 * 1024, 0x61),
    count = Math.floor(bufferConstants.MAX_STRING_LENGTH / chunk.length) + 1;
  async function* chunks() {
    for (let index = 0; index < count; index++) yield chunk;
  }
  const result = await scanChunks(chunks(), Date.now() + 30_000);
  requireUtf8(result);
  assert.equal(result.bytes, count * chunk.length);
  assert(result.bytes > bufferConstants.MAX_STRING_LENGTH);
  assert.match(result.sha256, /^[a-f0-9]{64}$/u);
});
test("incremental fatal UTF8 preserves split supplementary codepoints and complete content hash", async () => {
  const bytes = Buffer.from("\ufeff雪🌸\r\ncomplete");
  async function* chunks() {
    for (let index = 0; index < bytes.length; index++) yield bytes.subarray(index, index + 1);
  }
  const result = await scanChunks(chunks(), Date.now() + 5_000);
  requireUtf8(result);
  assert.equal(result.bytes, bytes.length);
  assert.equal(result.sha256, sha(bytes));
});
test("malformed opaque streams retain all bytes before refusal and protocol text stays bounded", async () => {
  for (const pieces of [
    [Buffer.from("prefix"), Buffer.from([0xff]), Buffer.from("tail")],
    [Buffer.from("prefix"), Buffer.from([0xe2])],
  ]) {
    async function* chunks() {
      yield* pieces;
    }
    const result = await scanChunks(chunks(), Date.now() + 5_000);
    assert.equal(result.bytes, Buffer.concat(pieces).length);
    assert.equal(result.sha256, sha(Buffer.concat(pieces)));
    assert.throws(() => requireUtf8(result));
  }
  const root = mkdtempSync(join(tmpdir(), "product-stream-text-")),
    path = join(root, "protocol");
  try {
    const bytes = Buffer.from('{"whole":"雪🌸"}\n');
    writeFileSync(path, bytes);
    const image = await scanFile(path, Date.now() + 5_000);
    assert.equal(protocolText(image), bytes.toString("utf8"));
    assert.throws(() => protocolText({ ...image, bytes: protocolTextLimitBytes + 1 }));
    assert.throws(() => protocolText({ ...image, sha256: "0".repeat(64) }));
    assert.deepEqual(readFileSync(path), bytes);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
