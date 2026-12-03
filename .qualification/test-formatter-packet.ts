import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatterPacket } from "./formatter-packet.ts";
import { formatterPacket as frozenPacket } from "./fixtures/formatter-packet-9626.ts";
import {
  packetReferenceSha256,
  packetReplayCases,
  packetReplayFiles,
} from "./fixtures/formatter-packet-replay.ts";

const files = ["a.vue", "b.vue", "c.vue"];
const packet = (records: string, ordered = false) =>
  formatterPacket({
    stdout: Buffer.alloc(0),
    stderr: Buffer.from(
      `Found 3 file(s)\n${records}\nChecked 3 file(s)\n  2 file(s) would be reformatted\n  1 file(s) already formatted\n`,
    ),
    status: 1,
    signal: null,
    error: null,
    files,
    changed: ["a.vue", "b.vue"],
    mode: "check",
    ordered,
  });
test("known atomic records may reorder, with complete summary and duplicate custody", () => {
  assert.equal(packet("Would reformat: b.vue\nWould reformat: a.vue\n").records.length, 2);
  assert.doesNotThrow(() => packet("Would reformat: a.vue\nWould reformat: b.vue\n", true));
});
test("ordered streams reject record permutation", () => {
  assert.throws(() => packet("Would reformat: b.vue\nWould reformat: a.vue\n", true), /ordered/);
});
for (const records of [
  "Would reformat: a.vue\nWould reformat: a.vue\n",
  "Would reformat: a.vue\n  multiline diagnostic\nWould reformat: b.vue\n",
  "Would reformat: a.vue\nError formatting b.vue: error\n",
  "Would reformat: a.vue\nWould reformat: outside.vue\n",
])
  test(`malformed/duplicate/foreign record rejected: ${JSON.stringify(records)}`, () => {
    assert.throws(() => packet(records));
  });

type PacketInput = Parameters<typeof formatterPacket>[0];
type ReplayCase = (typeof packetReplayCases)[number];
type Observation =
  | { accepted: true; value: ReturnType<typeof formatterPacket> }
  | { accepted: false; name: string; message: string };

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function replayInput(row: ReplayCase): PacketInput {
  const stream = (record: ReplayCase["stdout"] | ReplayCase["stderr"]) => {
    const bytes = readFileSync(
      new URL(`./fixtures/formatter-packet-raw/${record.file}`, import.meta.url),
    );
    assert.equal(bytes.length, record.bytes);
    assert.equal(sha(bytes), record.sha256);
    return bytes;
  };
  return {
    stdout: stream(row.stdout),
    stderr: stream(row.stderr),
    status: row.status,
    signal: row.signal,
    error: row.error,
    files: packetReplayFiles,
    changed: packetReplayFiles,
    mode: row.mode,
    ordered: row.ordered,
  };
}
function observe(parser: typeof formatterPacket, input: PacketInput): Observation {
  try {
    return { accepted: true, value: parser(input) };
  } catch (error: unknown) {
    assert(error instanceof Error);
    return { accepted: false, name: error.name, message: error.message };
  }
}
function identical(input: PacketInput, accepted: boolean): void {
  const reference = observe(frozenPacket, input);
  assert.equal(reference.accepted, accepted);
  assert.deepEqual(observe(formatterPacket, input), reference);
}
test("replay oracle is the exact frozen9626 packet validator", () => {
  assert.equal(
    sha(readFileSync(new URL("./fixtures/formatter-packet-9626.ts", import.meta.url))),
    packetReferenceSha256,
  );
  assert.equal(packetReplayCases.length, 32);
  assert.equal(packetReplayFiles.length, 1000);
});
for (const row of packetReplayCases) {
  test(`whole authenticated CLI packet replay ${row.id}`, () => {
    assert.equal(row.invocation.status, row.status);
    assert.equal(row.invocation.signal, row.signal);
    assert.equal(row.invocation.error, row.error);
    assert.equal(row.invocation.mode, row.mode);
    identical(replayInput(row), true);
  });
}
const base = packetReplayCases.find((row) => row.id === "F4/c2/1t/baseline-check");
assert(base);
const editText = (input: PacketInput, edit: (text: string) => string): PacketInput => ({
  ...input,
  stderr: Buffer.from(edit(Buffer.from(input.stderr).toString("utf8"))),
});
const negatives: readonly { name: string; mutate: (input: PacketInput) => PacketInput }[] = [
  { name: "nonzero changed verdict", mutate: (input) => ({ ...input, status: 2 }) },
  { name: "missing verdict", mutate: (input) => ({ ...input, status: null }) },
  { name: "signal", mutate: (input) => ({ ...input, signal: "SIGTERM" }) },
  { name: "transport error", mutate: (input) => ({ ...input, error: "capture failed" }) },
  { name: "nonempty stdout", mutate: (input) => ({ ...input, stdout: Buffer.from("unexpected") }) },
  {
    name: "invalid UTF8",
    mutate: (input) => ({
      ...input,
      stderr: Buffer.concat([Buffer.from([255]), Buffer.from(input.stderr)]),
    }),
  },
  {
    name: "changed discovery header",
    mutate: (input) => editText(input, (text) => text.replace("Found 1000", "Found 999")),
  },
  {
    name: "truncated summary",
    mutate: (input) => ({ ...input, stderr: input.stderr.slice(0, -1) }),
  },
  {
    name: "extra trailing output",
    mutate: (input) => editText(input, (text) => text + "extra diagnostic\n"),
  },
  {
    name: "duplicate record",
    mutate: (input) =>
      editText(input, (text) =>
        text.replace("Would reformat: Component0001.vue", "Would reformat: Component0000.vue"),
      ),
  },
  {
    name: "missing record",
    mutate: (input) =>
      editText(input, (text) => text.replace("Would reformat: Component0000.vue\n", "")),
  },
  {
    name: "foreign record",
    mutate: (input) => editText(input, (text) => text.replace("Component0000.vue", "outside.vue")),
  },
  {
    name: "multiline record",
    mutate: (input) =>
      editText(input, (text) =>
        text.replace("Component0000.vue\n", "Component0000.vue\n  second diagnostic line\n"),
      ),
  },
  {
    name: "unknown record",
    mutate: (input) =>
      editText(input, (text) => text.replace("Would reformat:", "Error formatting:")),
  },
  {
    name: "CRLF stream rewrite",
    mutate: (input) => editText(input, (text) => text.replaceAll("\n", "\r\n")),
  },
  {
    name: "duplicate frozen files",
    mutate: (input) => ({ ...input, files: ["Component0000.vue", ...input.files.slice(0, -1)] }),
  },
  {
    name: "duplicate changed files",
    mutate: (input) => ({
      ...input,
      changed: ["Component0000.vue", ...input.changed.slice(0, -1)],
    }),
  },
  {
    name: "foreign changed files",
    mutate: (input) => ({ ...input, changed: ["outside.vue", ...input.changed.slice(1)] }),
  },
  { name: "empty corpus", mutate: (input) => ({ ...input, files: [], changed: [] }) },
  { name: "empty changes", mutate: (input) => ({ ...input, changed: [] }) },
  {
    name: "newline filename boundary",
    mutate: (input) => ({
      ...input,
      files: ["first\nsecond.vue", ...input.files.slice(1)],
      changed: ["first\nsecond.vue", ...input.changed.slice(1)],
    }),
  },
  {
    name: "NUL filename boundary",
    mutate: (input) => ({
      ...input,
      files: ["first\0second.vue", ...input.files.slice(1)],
      changed: ["first\0second.vue", ...input.changed.slice(1)],
    }),
  },
];
for (const control of negatives) {
  test(`indexed packet rejects the same generated negative: ${control.name}`, () => {
    identical(control.mutate(replayInput(base)), false);
  });
}
function swapFirstRecords(input: PacketInput): PacketInput {
  return editText(input, (text) => {
    const lines = text.split("\n");
    const first = lines[1],
      second = lines[2];
    assert(first !== undefined && second !== undefined);
    lines[1] = second;
    lines[2] = first;
    return lines.join("\n");
  });
}
test("authentic one-thread record permutation remains rejected while max atomic ordering is allowed", () => {
  const swapped = swapFirstRecords(replayInput(base));
  identical(swapped, false);
  identical({ ...swapped, ordered: false }, true);
});
test("authenticated expected path order does not mutate or change whole packet results", () => {
  const input = replayInput(base);
  const reversed = [...packetReplayFiles].reverse();
  identical({ ...input, files: reversed, changed: reversed }, true);
  assert.deepEqual(reversed, [...packetReplayFiles].reverse());
});
