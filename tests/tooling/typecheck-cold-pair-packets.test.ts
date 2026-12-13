import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { retainDiagnosticPacket } from "../../tools/benchmarks/scripts/typecheck-cold-pair-packets.ts";
import { summarizeCell } from "../../tools/benchmarks/scripts/typecheck-cold-pair-report.ts";
import { runOnce } from "../../tools/benchmarks/scripts/typecheck-cold-pair.ts";

const stdout = Buffer.from('{"diagnostic":"型 🚀"}\n');
const stderr = Buffer.concat([Buffer.from("警告 🚀\n"), Buffer.from([0, 255])]);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("repeated warm tags retain separate portable, byte-exact producer packets", (t) => {
  const out = mkdtempSync(join(tmpdir(), "vize-cold-packets-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const producer = {
    build: "head",
    command: ["/space dir/vize", "check", "配置.json"],
    cwd: "/project",
    cacheTag: "warm-project-head",
    phase: "warm" as const,
    exitCode: 1,
    stderrSource: "process" as const,
  };
  const packets = [
    retainDiagnosticPacket(out, producer, stdout, stderr),
    retainDiagnosticPacket(out, producer, Buffer.from("changed\n"), Buffer.alloc(0)),
  ];
  assert.notEqual(packets[0]!.manifest, packets[1]!.manifest);
  assert.equal(readdirSync(join(out, "packets")).length, 2);
  for (const [i, packet] of packets.entries()) {
    const manifest = JSON.parse(readFileSync(join(out, packet.manifest), "utf8"));
    assert.deepEqual(manifest.command, producer.command);
    assert.equal(manifest.cacheTag, producer.cacheTag);
    assert.equal(manifest.phase, "warm");
    assert.equal(manifest.exitCode, 1);
    assert.equal(manifest.driver.version, process.version);
    for (const [name, expected] of [
      ["stdout", i === 0 ? stdout : Buffer.from("changed\n")],
      ["stderr", i === 0 ? stderr : Buffer.alloc(0)],
    ] as const) {
      const stream = packet[name];
      assert.match(stream.path, /^packets\/run-[^/]+\/(?:stdout|stderr)\.bin$/u);
      const bytes = readFileSync(join(out, stream.path));
      assert.deepEqual(bytes, expected);
      assert.equal(stream.bytes, expected.length);
      assert.equal(stream.sha256, sha(expected));
      assert.deepEqual(manifest[name], stream);
    }
  }
});

test(
  "the measured producer retains seed and every warm invocation after scratch overwrite",
  {
    skip:
      process.platform === "win32"
        ? "Unix executable fixture; packet storage is tested above"
        : false,
  },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "vize-cold-producer-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const bin = join(root, "producer");
    const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
    const fixture = new URL("./fixtures/typecheck-cold-pair-packets/producer.cjs", import.meta.url);
    const launcher = readFileSync(
      new URL("./fixtures/typecheck-cold-pair-packets/launcher.template", import.meta.url),
      "utf8",
    )
      .replaceAll("@@NODE@@", quote(process.execPath))
      .replaceAll("@@PRODUCER@@", quote(fileURLToPath(fixture)))
      .replaceAll("@@STDOUT@@", quote(stdout.toString("base64")))
      .replaceAll("@@STDERR@@", quote(stderr.toString("base64")));
    writeFileSync(bin, launcher);
    chmodSync(bin, 0o755);
    const out = join(root, "out");
    const samples = [];
    for (const reset of [true, false, false]) {
      samples.push(
        await runOnce(
          { id: "head", bin },
          { name: "project", dir: root, tsconfig: join(root, "配置.json") },
          { path: "/checker", root: "/checker-root" },
          1,
          root,
          join(root, "cache"),
          out,
          { tag: "warm-project-head", reset, retain: true },
        ),
      );
    }
    assert.equal(readdirSync(join(out, "packets")).length, 3);
    assert.equal(new Set(samples.map((s) => s.packet?.manifest)).size, 3);
    for (const [i, sample] of samples.entries()) {
      assert.equal(sample.exitCode, 1);
      assert.equal(sample.outputSha, sha(stdout));
      assert.equal(sample.outputBytes, stdout.length);
      assert.ok(sample.wallMs > 0);
      assert.ok(sample.packet);
      assert.deepEqual(readFileSync(join(out, sample.packet.stdout.path)), stdout);
      const errors = readFileSync(join(out, sample.packet.stderr.path));
      assert.deepEqual(errors.subarray(0, stderr.length), stderr);
      const manifest = JSON.parse(readFileSync(join(out, sample.packet.manifest), "utf8"));
      assert.equal(manifest.phase, i === 0 ? "seed" : "warm");
      assert.deepEqual(manifest.command.slice(0, 4), [bin, "check", "--format", "json"]);
      assert.equal(
        manifest.stderrSource,
        process.platform === "linux" ? "process" : "process-and-bsd-time",
      );
    }
    assert.equal(
      summarizeCell({
        label: "fixture",
        project: "warm",
        builds: ["head"],
        samples: new Map([["head", samples.slice(1)]]),
        allowOutputChange: false,
      }).failure,
      undefined,
    );
  },
);
