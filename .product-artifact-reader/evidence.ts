import assert from "node:assert/strict";
import { createReadStream, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { evidenceTarStream } from "../tools/benchmarks/scripts/cold-evidence-tar.ts";
import { decode, hash, json, object, remaining, safe, workStream } from "./state.ts";
import type { Members } from "./archive.ts";
import type { ArtifactPolicy } from "./policy.ts";
export class Evidence {
  readonly out: string;
  readonly members: Members;
  private observedDeadline: number | undefined;
  constructor(out: string, members: Members) {
    this.out = out;
    this.members = members;
  }
  row(name: string) {
    const row = this.members.get(name);
    assert(row && row.kind === "file", `missing member ${name}`);
    return row;
  }
  bytes(name: string): Buffer {
    const row = this.row(name),
      bytes = readFileSync(join(this.out, "members", name));
    assert.equal(bytes.length, row.bytes);
    assert.equal(hash(bytes), row.sha256);
    return bytes;
  }
  text(name: string): string {
    return decode(this.bytes(name));
  }
  json(name: string): Record<string, unknown> {
    const value: unknown = JSON.parse(this.text(name));
    object(value);
    return value;
  }
  image(value: unknown) {
    object(value);
    assert(
      typeof value.path === "string" &&
        typeof value.sha256 === "string" &&
        typeof value.bytes === "number",
    );
    const name = "evidence/elf/" + basename(value.path),
      row = this.row(name);
    assert(row.elf);
    assert.equal(row.bytes, value.bytes);
    assert.equal(row.sha256, value.sha256);
    return row;
  }
  process(label: string) {
    const prefix = `evidence/${label}`,
      record = this.json(prefix + ".process.json"),
      exit = this.json(prefix + ".exit.json");
    for (const [key, value] of Object.entries(exit))
      if (key !== "stdout" && key !== "stderr")
        assert.deepEqual(record[key], value, `exit/process ${label}.${key}`);
    for (const key of ["stdout", "stderr"]) {
      object(record[key]);
      assert.equal(basename(String(record[key].path)), label + "." + key);
      const row = this.row(prefix + "." + key);
      assert.equal(record[key].bytes, row.bytes);
      assert.equal(record[key].sha256, row.sha256);
      assert.equal(record[key].utf8Valid, true);
      assert.equal(record[key].utf8Error, null);
    }
    assert.equal(record.status, 0);
    assert.equal(record.signal, null);
    assert.equal(record.error, null);
    assert.equal(record.directClosed, true);
    object(record.cleanup);
    assert.equal(record.cleanup.confirmed, true);
    assert.equal(record.cleanup.residualAtClose, false);
    assert.equal(record.cleanup.killAttempted, false);
    assert.equal(record.cleanup.error, null);
    assert(typeof record.executable === "string" && typeof record.cwd === "string");
    assert(Array.isArray(record.args));
    object(record.environment);
    const cap = label.endsWith("-build")
      ? 18 * 60_000
      : label.includes("-law-") || label.endsWith("-assembly")
        ? 90_000
        : label.endsWith("-list")
          ? 30_000
          : label.endsWith("-sections") || label.endsWith("-symbols")
            ? 60_000
            : 10_000;
    assert(
      Number.isSafeInteger(record.timeoutMs) &&
        Number(record.timeoutMs) > 0 &&
        Number(record.timeoutMs) <= cap,
    );
    assert.equal(record.cleanupReserveMs, Math.min(2000, Math.floor(Number(record.timeoutMs) / 4)));
    assert.equal(
      record.executionTimeoutMs,
      Number(record.timeoutMs) - Number(record.cleanupReserveMs),
    );
    assert(Number.isSafeInteger(record.deadline) && Number(record.deadline) > 0);
    this.observedDeadline ??= Number(record.deadline);
    assert.equal(record.deadline, this.observedDeadline);
    return record;
  }
  processNames(): string[] {
    return [...this.members.keys()]
      .filter((name) => /^evidence\/[^/]+\.process\.json$/u.test(name))
      .map((name) => name.slice("evidence/".length, -".process.json".length))
      .sort();
  }
  source(prefix: string, source: unknown) {
    object(source);
    assert(Array.isArray(source.files));
    for (const row of source.files) {
      object(row);
      assert(typeof row.path === "string" && typeof row.sha256 === "string");
      assert.equal(hash(this.bytes(prefix + safe(row.path))), row.sha256);
    }
    return source.files.length;
  }
}
const controls = [
  "FX4 manifest rejects changed source tree count and ignored selection",
  "source custody refuses dirty working files wrong source and changed lock bytes",
  "actual Cargo artifact cannot substitute fresh native test profile or target",
  "exact positive Rust law cannot be replaced by zero ignored or differently named tests",
  "all nine immutable runtime packet markers retain independent line endings and versions",
  "symbol names require exact ordinary text bytes and virtual addresses",
  "timed out child preserves its actual stdout and stderr bytes before refusal",
  "native custody admits pinned required backend while eliminating fallback overrides",
  "invalid UTF8 stdout and stderr refuse after raw bytes and status are retained",
  "compiler source target flags linker and profile overrides cannot alter ordinary recipes",
  "an exit0 parent with a live inherited-FD grandchild refuses while a clean child passes",
  "timed out owned grandchildren retain cleanup uncertainty and cannot qualify as success",
  "opaque streaming exceeds the real V8 string limit with bounded chunks and complete byte count",
  "incremental fatal UTF8 preserves split supplementary codepoints and complete content hash",
  "malformed opaque streams retain all bytes before refusal and protocol text stays bounded",
];
export async function controller(evidence: Evidence, policy: ArtifactPolicy): Promise<number> {
  assert.equal(evidence.text("control-evidence/controller-source.txt").trim(), policy.controller);
  const manifest = json(
    fileURLToPath(new URL("./expected-controller-images.json", import.meta.url)),
  );
  const rows = manifest[policy.controller];
  assert(Array.isArray(rows));
  const expected = new Map<string, { bytes: number; sha256: string }>();
  for (const row of rows) {
    object(row);
    assert(
      typeof row.path === "string" &&
        typeof row.bytes === "number" &&
        typeof row.sha256 === "string",
    );
    expected.set(row.path, { bytes: row.bytes, sha256: row.sha256 });
  }
  const seen = new Set<string>();
  for await (const member of evidenceTarStream(
    workStream(createReadStream(join(evidence.out, "members/control-evidence/controller.tgz"))),
    (m) => m.kind === "file",
    8 * 1024 * 1024,
    {
      completeEnd: true,
      onChunk() {
        remaining();
      },
    },
  )) {
    if (member.kind === "directory") continue;
    assert.equal(member.kind, "file");
    const name = safe(member.name),
      row = expected.get(name);
    assert(row && !seen.has(name), "controller file identity");
    assert(member.data);
    assert.equal(member.data.length, row.bytes);
    assert.equal(hash(member.data), row.sha256);
    seen.add(name);
  }
  remaining();
  assert.equal(seen.size, expected.size);
  const tap = evidence.text("control-evidence/controls.tap"),
    lines = tap.split(/\r?\n/u);
  for (const [index, name] of controls.entries())
    assert.equal(lines.filter((line) => line === `ok ${index + 1} - ${name}`).length, 1);
  for (const key of ["tests", "pass"])
    assert.equal(lines.filter((line) => line === `# ${key} 15`).length, 1);
  for (const key of ["fail", "cancelled", "skipped", "todo"])
    assert.equal(lines.filter((line) => line === `# ${key} 0`).length, 1);
  assert.equal(lines.filter((line) => line === "1..15").length, 1);
  return seen.size;
}
