/** Small inert protocol fixtures. Nothing here compiles or runs an archived program. */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { Evidence } from "./evidence.ts";
import { hash } from "./state.ts";
import type { Members } from "./archive.ts";
export function elfFixture(code = 144): Buffer {
  const b = Buffer.alloc(704);
  b.write("7f454c46020101", "hex");
  b.writeUInt16LE(2, 16);
  b.writeUInt16LE(62, 18);
  b.writeUInt32LE(1, 20);
  b.writeBigUInt64LE(64n, 32);
  b.writeBigUInt64LE(512n, 40);
  b.writeUInt16LE(64, 52);
  b.writeUInt16LE(56, 54);
  b.writeUInt16LE(1, 56);
  b.writeUInt16LE(64, 58);
  b.writeUInt16LE(3, 60);
  b.writeUInt16LE(1, 62);
  b.writeUInt32LE(1, 64);
  b.writeUInt32LE(5, 68);
  b.writeBigUInt64LE(4096n, 80);
  b.writeBigUInt64LE(4096n, 88);
  b.writeBigUInt64LE(BigInt(b.length), 96);
  b.writeBigUInt64LE(BigInt(b.length), 104);
  b.writeBigUInt64LE(4096n, 112);
  b.set([code, 144, 195], 128);
  b.write("\0.shstrtab\0.text\0", 160);
  const names = 576;
  text(names, 1, 3, 0n, 0n, 160n, 17n);
  text(640, 11, 1, 6n, 4224n, 128n, 3n);
  return b;
  function text(
    at: number,
    name: number,
    type: number,
    flags: bigint,
    address: bigint,
    offset: bigint,
    size: bigint,
  ) {
    b.writeUInt32LE(name, at);
    b.writeUInt32LE(type, at + 4);
    b.writeBigUInt64LE(flags, at + 8);
    b.writeBigUInt64LE(address, at + 16);
    b.writeBigUInt64LE(offset, at + 24);
    b.writeBigUInt64LE(size, at + 32);
  }
}
/** Inert >32MiB section with valid relocated metadata; never executable here. */
export function wideElfFixture(textBytes: number): Buffer {
  if (!Number.isSafeInteger(textBytes) || textBytes < 3 || textBytes > 128 * 1024 * 1024)
    throw new Error("bounded inert section fixture");
  const small = elfFixture(),
    names = 128 + textBytes,
    sections = Math.ceil((names + 17) / 64) * 64,
    body = Buffer.alloc(sections + 192);
  small.copy(body, 0, 0, 128);
  body.fill(0xa5, 128, 128 + textBytes);
  small.copy(body, names, 160, 177);
  small.copy(body, sections, 512, 704);
  body.writeBigUInt64LE(BigInt(sections), 40);
  body.writeBigUInt64LE(BigInt(body.length), 96);
  body.writeBigUInt64LE(BigInt(body.length), 104);
  body.writeBigUInt64LE(BigInt(names), sections + 64 + 24);
  body.writeBigUInt64LE(BigInt(textBytes), sections + 128 + 32);
  return body;
}
export function tarMember(name: string, body: Buffer, type = "0"): Buffer {
  const b = Buffer.alloc(512);
  b.write(name);
  b.write("0000644\0", 100);
  b.write("0000000\0", 108);
  b.write("0000000\0", 116);
  b.write(body.length.toString(8).padStart(11, "0") + "\0", 124);
  b.write("00000000000\0", 136);
  b.fill(32, 148, 156);
  b.write(type, 156);
  b.write("ustar\0", 257);
  b.write("00", 263);
  let sum = 0;
  for (const byte of b) sum += byte;
  b.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([b, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}
export function tarFixture(rows: Array<{ name: string; body: Buffer; type?: string }>): Buffer {
  return gzipSync(
    Buffer.concat([...rows.map((r) => tarMember(r.name, r.body, r.type)), Buffer.alloc(1024)]),
  );
}
export function custodyFixture(out: string) {
  const members: Members = new Map();
  function put(name: string, input: Buffer | string | unknown) {
    const body = Buffer.isBuffer(input)
      ? input
      : typeof input === "string"
        ? Buffer.from(input)
        : Buffer.from(JSON.stringify(input, null, 2) + "\n");
    const path = join(out, "members", name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    members.set(name, {
      name,
      kind: "file",
      bytes: body.length,
      sha256: hash(body),
      utf8Error: null,
      elf: body.subarray(0, 6).toString("hex") === "7f454c460201",
    });
    return body;
  }
  const source = "// inert source fixture\n";
  put("evidence/source/fixture.rs", source);
  const original = "/producer/source/node_modules/compiler/lib/tsc",
    runtime = elfFixture(140),
    runtimeHash = hash(runtime);
  put("evidence/elf/corsa-7.0.2", runtime);
  const targets = [
    {
      package: "vize_maestro",
      target: "vize_maestro",
      selector: ["--lib"],
      requiredFeatures: ["default", "native", "glyph", "retained-program"],
      laws: [{ name: "fixture::maestro", source: "fixture.rs", ignored: true, realPackets: true }],
    },
    {
      package: "vize_l0",
      target: "vize_l0",
      selector: ["--lib"],
      requiredFeatures: ["default"],
      laws: [{ name: "fixture::l0", source: "fixture.rs", ignored: false }],
    },
    {
      package: "vize_patina",
      target: "integration",
      selector: ["--test", "integration"],
      requiredFeatures: [],
      laws: [{ name: "fixture::patina", source: "fixture.rs", ignored: false }],
    },
  ];
  const manifest = {
      schema: 1,
      source: "inert-fixture",
      tree: "inert-fixture",
      rust: "1.100.0",
      profile: "ci",
      runtime: { version: "Version 7.0.2", sha256: runtimeHash },
      targets,
      total: 3,
      files: [{ path: "fixture.rs", sha256: hash(source) }],
    },
    manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  put("evidence/manifest.json", manifestBytes);
  const env = {
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_BUILD_JOBS: "2",
    CARGO_TARGET_DIR: "/producer/source/target",
    INSTA_UPDATE: "no",
    VIZE_TEST_REQUIRE_TSGO: "1",
    VIZE_TEST_DISABLE_TSGO: null,
    CORSA_PATH: original,
    VIZE_TEST_TSGO_PATH: original,
  };
  function process(label: string, executable: string, args: string[], stdout: string, stderr = "") {
    const stdoutBytes = put(`evidence/${label}.stdout`, stdout),
      stderrBytes = put(`evidence/${label}.stderr`, stderr),
      timeoutMs = label.endsWith("-build")
        ? 1080000
        : label.endsWith("-list")
          ? 30000
          : label.includes("-law-")
            ? 90000
            : 10000;
    const base = {
      executable,
      args,
      cwd: "/producer/source",
      environment: env,
      deadline: 2000000000000,
      status: 0,
      signal: null,
      error: null,
      directClosed: true,
      timeoutMs,
      cleanupReserveMs: 2000,
      executionTimeoutMs: timeoutMs - 2000,
      cleanup: { confirmed: true, residualAtClose: false, killAttempted: false, error: null },
    };
    put(`evidence/${label}.exit.json`, {
      ...base,
      stdout: { path: `/producer/evidence/${label}.stdout` },
      stderr: { path: `/producer/evidence/${label}.stderr` },
    });
    put(`evidence/${label}.process.json`, {
      ...base,
      stdout: {
        path: `/producer/evidence/${label}.stdout`,
        bytes: stdoutBytes.length,
        sha256: hash(stdoutBytes),
        utf8Valid: true,
        utf8Error: null,
      },
      stderr: {
        path: `/producer/evidence/${label}.stderr`,
        bytes: stderrBytes.length,
        sha256: hash(stderrBytes),
        utf8Valid: true,
        utf8Error: null,
      },
    });
  }
  process("backend-version", original, ["--version"], "Version 7.0.2\n");
  process(
    "rust-version",
    "rustc",
    ["--version", "--verbose"],
    "rustc 1.100.0 (inert wire fixture)\n",
  );
  const records = [];
  for (const [i, target] of targets.entries()) {
    const label = `target-${i}`,
      name = target.laws[0]!.name,
      path = `/producer/evidence/elf/${target.package}-${target.target}`,
      body = elfFixture(141 + i);
    put(`evidence/elf/${target.package}-${target.target}`, body);
    const artifact = {
      reason: "compiler-artifact",
      target: { name: target.target, kind: [target.target === "integration" ? "test" : "lib"] },
      executable: `/producer/source/target/ci/deps/${target.target}`,
      fresh: false,
      profile: { test: true, debug_assertions: true, debuginfo: 0, opt_level: "0" },
      features: target.requiredFeatures,
    };
    process(
      label + "-build",
      "cargo",
      [
        "test",
        "--locked",
        "--profile",
        "ci",
        "-p",
        target.package,
        ...target.selector,
        "--no-run",
        "--message-format=json-render-diagnostics",
      ],
      JSON.stringify(artifact) +
        "\n" +
        JSON.stringify({ reason: "build-finished", success: true }) +
        "\n",
    );
    process(label + "-list", path, ["--list"], name + ": test\n");
    const law = target.laws[0]!;
    const stderr =
      i === 0
        ? ["\\n", "\\r", "\\r\\n"]
            .flatMap((newline) =>
              [
                [0, 7],
                [1, 8],
                [2, 1],
              ].map(
                ([blank, version]) =>
                  `whole real-tsgo packet newline="${newline}",blank_lines=${blank},version=${version}: [\n]\n`,
              ),
            )
            .join("")
        : "";
    process(
      label + "-law-00",
      path,
      [name, "--exact", ...(law.ignored ? ["--ignored"] : []), "--nocapture", "--test-threads=1"],
      `running 1 test\ntest ${name} ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n`,
      stderr,
    );
    records.push({
      package: target.package,
      artifact,
      elf: {
        original: artifact.executable,
        retained: { path, bytes: body.length, sha256: hash(body) },
      },
      laws: [
        {
          name,
          ignoredExplicitlySelected: law.ignored,
          realPositivePackets: i === 0 ? 9 : null,
          realNegativePackets: i === 0 ? { count: 18 } : null,
        },
      ],
    });
  }
  const receipt = {
    status: "PASS",
    source: manifest.source,
    tree: manifest.tree,
    manifestSha256: hash(manifestBytes),
    runtime: {
      original,
      retained: {
        path: "/producer/evidence/elf/corsa-7.0.2",
        bytes: runtime.length,
        sha256: runtimeHash,
      },
    },
    targets: records,
    lawCount: 3,
  };
  put("evidence/receipt.json", receipt);
  return {
    evidence: new Evidence(out, members),
    manifestBytes,
    members,
    put,
    process,
    targets,
    receipt,
  };
}
