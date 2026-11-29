import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { at, type Packet } from "./native-beta-root-warning-fixture.ts";
import { nativeFrames } from "./native-beta-dto/native-frames.ts";
import { readNativeTrace, nativeOwnerTerminalState } from "./native-beta-dto/native-io.ts";
import type { observeRegisteredUnavailableSdkRootWarning } from "./native-beta-dto/historical-registered-unavailable-root-warning.ts";

const directory = new URL(
  "../../_fixtures/differential/typechecker/native-beta-diagnostic-dto-10731/stable-registered-unavailable-sdk-46202777829/",
  import.meta.url,
);
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const hex = (bytes: Uint8Array) =>
  Buffer.from(bytes)
    .toString("hex")
    .replace(/../gu, (byte) => `\\x${byte}`);

function frames(raw: Buffer) {
  const packets = nativeFrames(raw);
  let offset = 0;
  return packets.map((packet) => {
    const end = raw.indexOf("\r\n\r\n", offset);
    const next = end + 4 + Number(raw.subarray(offset, end).toString("ascii").slice(16));
    const frame = raw.subarray(offset, next);
    offset = next;
    return { packet, frame };
  });
}

/** Whole original RPC bytes; authored merged causal controls, never actual native replay. */
export async function unavailableSdkArgs(
  clockOffset = 0,
): Promise<Parameters<typeof observeRegisteredUnavailableSdkRootWarning>> {
  const identity = JSON.parse(fs.readFileSync(new URL("identity.json", directory), "utf8"));
  assert.equal(identity.qualified, false);
  assert.equal(identity.artifact.id, 15288313237);
  assert.equal(
    identity.artifact.sha256,
    "85eebe63af61bc5e27b6fc7f8462d7d946266c5fb7a9beb8815fffaede9cabb4",
  );
  const streams = identity.files.map((file: { path: string; bytes: number; sha256: string }) => {
    const bytes = fs.readFileSync(new URL(file.path, directory));
    assert.equal(bytes.length, file.bytes);
    assert.equal(hash(bytes), file.sha256);
    return frames(bytes);
  }) as Array<Array<{ packet: Packet; frame: Buffer }>>;
  assert.deepEqual(
    streams.map((rows) => rows.length),
    [7, 27, 2, 2],
  );
  const events: Array<{ tid: number; time: string; body: string }> = [];
  const add = (tid: number, time: number, body: string) =>
    events.push({ tid, time: at(time + clockOffset), body });
  const sdk = JSON.stringify(identity.context.sdkExecutable);
  add(42, 0, `execve(${sdk}, [${sdk}, "--lsp", "--stdio"], []) = 0`);
  add(42, 0, "clone(child_stack=NULL, flags=CLONE_THREAD) = 43");
  add(42, 0, "clone(child_stack=NULL, flags=CLONE_THREAD) = 44");
  streams[0]!.forEach(({ frame }, index) =>
    add(
      43,
      [1, 2, 15, 16, 17, 29, 32][index]!,
      `read(0, "${hex(frame)}", ${frame.length}) = ${frame.length}`,
    ),
  );
  streams[1]!.forEach(({ frame }, index) => {
    if (index === 21) {
      add(42, 39, `write(1, "${hex(frame)}", ${frame.length} <unfinished ...>`);
      add(42, 42, `<... write resumed>) = ${frame.length}`);
    } else
      add(
        42,
        index < 21 ? index + 10 : index === 22 ? 43 : index + 23,
        `write(1, "${hex(frame)}", ${frame.length}) = ${frame.length}`,
      );
  });
  add(43, 40, "read(0,  <unfinished ...>");
  add(43, 45, '<... read resumed>"", 4096) = 0');
  const warning = Buffer.from("1 paths ineligible for watching\n");
  add(42, 50, `write(2, "${hex(warning)}", 32 <unfinished ...>`);
  add(44, 60, "exit_group(0) = ?");
  add(42, 61, "<... write resumed>) = ?");
  for (const tid of [42, 43, 44]) add(tid, 70, "+++ exited with 0 +++");
  const raw = Buffer.from(
    events
      .sort((a, b) => a.time.localeCompare(b.time))
      .map((row) => `${row.tid} ${row.time} ${row.body}\n`)
      .join(""),
  );
  const root = fs.mkdtempSync(path.join(tmpdir(), "vize-authored-sdk-overlap-"));
  try {
    fs.writeFileSync(path.join(root, "syscalls.merged"), raw);
    const trace = await readNativeTrace(root, identity.context.sdkExecutable, {
      file: "syscalls.merged",
      bytes: raw.length,
      sha256: hash(raw),
    });
    return [
      streams[0]!.map((row) => row.packet),
      streams[1]!.map((row) => row.packet),
      identity.context,
      trace.records,
      trace.eofReads,
      nativeOwnerTerminalState(trace, 42),
      {
        client: streams[2]!.map((row) => row.packet),
        server: streams[3]!.map((row) => row.packet),
        precedingNonProtocolBytes: 5,
      },
    ];
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
