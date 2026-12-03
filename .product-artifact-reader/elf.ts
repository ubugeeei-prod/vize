/** Inspect authenticated data files; executable product/backend bytes are never run. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { captureProcess } from "../.product-diagnostics/capture-process.ts";
import { scanFile, requireUtf8 } from "../.product-diagnostics/stream-output.ts";
import type { ZipEntry } from "../tools/support/compat/github/artifact-payload-zip.ts";
import { stageElf, type Member } from "./archive.ts";
import {
  Budget,
  deadline,
  decode,
  fileImage,
  limits,
  MiB,
  remaining,
  remove,
  save,
  writeFd,
} from "./state.ts";
import type { ArtifactPolicy } from "./policy.ts";

export interface TextSection {
  address: number;
  offset: number;
  bytes: number;
  sections: number;
  programs: number;
}
function safeInteger(value: bigint): number {
  assert(value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER));
  return Number(value);
}
export function textLayout(path: string): TextSection {
  const fd = openSync(path, "r"),
    size = lstatSync(path).size;
  function read(at: number, length: number) {
    assert(
      Number.isSafeInteger(at) && at >= 0 && length >= 0 && at + length <= size && length <= MiB,
    );
    const b = Buffer.alloc(length);
    assert.equal(readSync(fd, b, 0, length, at), length);
    return b;
  }
  try {
    const header = read(0, 64);
    assert.equal(header.subarray(0, 7).toString("hex"), "7f454c46020101");
    assert([2, 3].includes(header.readUInt16LE(16)));
    assert.equal(header.readUInt16LE(18), 62);
    assert.equal(header.readUInt32LE(20), 1);
    assert.equal(header.readUInt16LE(52), 64);
    const phoff = safeInteger(header.readBigUInt64LE(32)),
      phsize = header.readUInt16LE(54),
      programs = header.readUInt16LE(56);
    assert.equal(phsize, 56);
    assert(programs > 0 && programs <= 128);
    const programTable = read(phoff, phsize * programs),
      loads: Array<{
        offset: number;
        address: number;
        fileBytes: number;
        memoryBytes: number;
        flags: number;
      }> = [];
    for (let i = 0; i < programs; i++) {
      const p = programTable.subarray(i * phsize, (i + 1) * phsize),
        fileOffset = safeInteger(p.readBigUInt64LE(8)),
        fileBytes = safeInteger(p.readBigUInt64LE(32));
      assert(fileOffset + fileBytes <= size);
      if (p.readUInt32LE(0) === 1) {
        const memoryBytes = safeInteger(p.readBigUInt64LE(40));
        assert(fileBytes <= memoryBytes);
        loads.push({
          offset: fileOffset,
          address: safeInteger(p.readBigUInt64LE(16)),
          fileBytes,
          memoryBytes,
          flags: p.readUInt32LE(4),
        });
      }
    }
    const offset = safeInteger(header.readBigUInt64LE(40)),
      shsize = header.readUInt16LE(58),
      sections = header.readUInt16LE(60),
      namesIndex = header.readUInt16LE(62);
    assert.equal(shsize, 64);
    assert(sections > 0 && sections <= 4096 && namesIndex < sections);
    const table = read(offset, shsize * sections),
      namesHeader = table.subarray(namesIndex * shsize, (namesIndex + 1) * shsize),
      names = read(
        safeInteger(namesHeader.readBigUInt64LE(24)),
        safeInteger(namesHeader.readBigUInt64LE(32)),
      );
    const matches: TextSection[] = [];
    for (let i = 0; i < sections; i++) {
      const section = table.subarray(i * shsize, (i + 1) * shsize),
        at = section.readUInt32LE(0);
      assert(at < names.length);
      const end = names.indexOf(0, at);
      assert(end >= at && end - at <= 128, "bounded readelf section names");
      const raw = names.subarray(at, end);
      assert(raw.every((byte) => byte >= 32 && byte < 127));
      if (raw.toString("ascii") !== ".text") continue;
      assert.equal(section.readUInt32LE(4), 1);
      assert.equal(section.readBigUInt64LE(8) & 6n, 6n);
      const start = safeInteger(section.readBigUInt64LE(24)),
        bytes = safeInteger(section.readBigUInt64LE(32));
      assert(bytes > 0 && start + bytes <= size);
      const address = safeInteger(section.readBigUInt64LE(16));
      assert(
        loads.some(
          (p) =>
            (p.flags & 1) !== 0 &&
            address >= p.address &&
            address + bytes <= p.address + p.fileBytes &&
            p.offset + address - p.address === start,
        ),
        "text must map actual executable load bytes",
      );
      matches.push({ address, offset: start, bytes, sections, programs });
    }
    assert.equal(matches.length, 1);
    return matches[0]!;
  } finally {
    closeSync(fd);
  }
}
interface TextImage extends TextSection {
  sha256: string;
  comparisonEqual: boolean | null;
}
export function inspectText(
  path: string,
  layout: TextSection,
  budget: Budget,
  retain?: string,
  compare?: string,
): TextImage {
  if (retain || compare) assert(layout.bytes <= limits.text, "bounded comparison text");
  const fd = openSync(path, "r"),
    copy = retain ? openSync(retain, "wx", 0o400) : null,
    previous = compare ? openSync(compare, "r") : null,
    digest = createHash("sha256");
  let equal = previous === null ? null : lstatSync(compare!).size === layout.bytes;
  try {
    for (let offset = 0; offset < layout.bytes;) {
      remaining();
      const bytes = Buffer.alloc(Math.min(64 * 1024, layout.bytes - offset));
      assert.equal(readSync(fd, bytes, 0, bytes.length, layout.offset + offset), bytes.length);
      digest.update(bytes);
      if (copy !== null) {
        budget.charge("text", bytes.length);
        writeFd(copy, bytes);
      }
      if (previous !== null) {
        const old = Buffer.alloc(bytes.length),
          count = readSync(previous, old, 0, old.length, offset);
        if (count !== old.length || !old.equals(bytes)) equal = false;
      }
      offset += bytes.length;
    }
    if (copy !== null) fsyncSync(copy);
    return { ...layout, sha256: digest.digest("hex"), comparisonEqual: equal };
  } finally {
    closeSync(fd);
    if (copy !== null) closeSync(copy);
    if (previous !== null) closeSync(previous);
  }
}
async function readelf(args: string[], label: string, out: string, budget: Budget) {
  remaining();
  const tool = realpathSync("/usr/bin/readelf"),
    prlimit = realpathSync("/usr/bin/prlimit"),
    prefix = join(out, label),
    stdout = prefix + ".stdout",
    stderr = prefix + ".stderr",
    reserve = 16 * MiB;
  budget.charge("protocol", reserve);
  let actual = 0;
  try {
    const result = await captureProcess(prlimit, ["--fsize=8388608:8388608", "--", tool, ...args], {
      cwd: out,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C", LC_ALL: "C" },
      stdout,
      stderr,
      timeout: Math.min(30_000, remaining() - 5_000),
    });
    save(prefix + ".exit.json", { tool, prlimit, args, ...result }, budget);
    const images = {
      stdout: await scanFile(stdout, deadline() - 5_000),
      stderr: await scanFile(stderr, deadline() - 5_000),
    };
    save(prefix + ".process.json", { tool, prlimit, args, ...result, ...images }, budget);
    assert.equal(result.status, 0);
    assert.equal(result.signal, null);
    assert.equal(result.error, null);
    assert.equal(result.directClosed, true);
    assert.equal(result.cleanup.confirmed, true);
    assert.equal(result.cleanup.residualAtClose, false);
    assert.equal(result.cleanup.error, null);
    requireUtf8(images.stdout);
    requireUtf8(images.stderr);
    assert.equal(images.stderr.bytes, 0);
    return images;
  } finally {
    actual =
      (existsSync(stdout) ? lstatSync(stdout).size : 0) +
      (existsSync(stderr) ? lstatSync(stderr).size : 0);
    assert(actual <= reserve, "OS-limited binutils raw cap");
    budget.release("protocol", reserve - actual);
  }
}
export async function inspectElfs(
  zip: string,
  entry: ZipEntry,
  members: Member[],
  policy: ArtifactPolicy,
  out: string,
  budget: Budget,
) {
  assert(members.length === (policy.outcome === "success" ? 4 : 3));
  mkdirSync(out, { recursive: true });
  const tool = realpathSync("/usr/bin/readelf"),
    toolImage = await fileImage(tool),
    version = await readelf(["--version"], "readelf-version", out, budget);
  assert(version.stdout.bytes < MiB);
  const toolVersion = decode(readFileSync(join(out, "readelf-version.stdout")));
  assert(toolVersion.startsWith("GNU readelf "));
  const comparison = join(out, "ordinary-comparison.text"),
    records = [];
  let ordinary: TextImage | undefined;
  for (const [index, member] of members.entries()) {
    const staged = join(out, "one-elf"),
      label = `elf-${index}`;
    await stageElf(zip, entry, member, staged, budget);
    const layout = textLayout(staged);
    await readelf(
      ["--wide", "--file-header", "--section-headers", "--program-headers", staged],
      label,
      out,
      budget,
    );
    const keep = policy.outcome === "failure" && index === 0,
      isAux = policy.outcome === "failure" && index === 2;
    const text = inspectText(
      staged,
      layout,
      budget,
      keep ? comparison : undefined,
      isAux ? comparison : undefined,
    );
    if (keep) {
      ordinary = text;
      assert.equal(text.address, policy.ordinaryVA);
    }
    if (isAux) {
      assert(ordinary);
      assert.equal(text.address, policy.auxiliaryVA);
      assert.notEqual(text.address, ordinary.address, "historical address refusal must remain");
    }
    assert.deepEqual(await fileImage(staged), { bytes: member.bytes, sha256: member.sha256 });
    const record = {
      member: member.name,
      elf: { bytes: member.bytes, sha256: member.sha256 },
      text,
      annotationAdmitted: false,
    };
    save(join(out, label + ".inspection.json"), record, budget);
    records.push(record);
    remove(staged, budget, "elf");
  }
  return {
    tool: { ...toolImage, path: tool, version: toolVersion },
    records,
    annotationAdmitted: false,
    scope:
      "complete historical ELF bytes/headers/text inspected as data; no product/backend/compiler execution, auxiliary symbol annotation or performance clearance",
  };
}
