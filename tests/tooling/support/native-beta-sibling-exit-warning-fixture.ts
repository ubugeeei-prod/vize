import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflightFixture } from "./native-beta-inflight-warning-fixture.ts";
import { at, type Packet } from "./native-beta-root-warning-fixture.ts";
import { nativeOwnerTerminalState, readNativeTrace } from "./native-beta-dto/native-io.ts";
import type { observeRegisteredUnavailableRootWarning } from "./native-beta-dto/historical-registered-unavailable-root-warning.ts";

type Relation =
  | "before-request"
  | "sibling-teardown"
  | "post-own-exit"
  | "post-process-exit"
  | "post-initiator-exit";
const hex = (bytes: Buffer) => bytes.toString("hex").replace(/../gu, (byte) => `\\x${byte}`);
function frame(packet: Packet): Buffer {
  const body = Buffer.from(JSON.stringify(packet));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
}

/** Authored causal controls, never a claim to replay the full saved native capture. */
export async function siblingWarningArgs(
  relation: Relation = "sibling-teardown",
  clockOffset = 0,
  beforeOwner?: (
    trace: Awaited<ReturnType<typeof readNativeTrace>>,
  ) => Awaited<ReturnType<typeof readNativeTrace>>,
  terminalInput?: "failed-write" | "zero-capacity-read" | "teardown",
): Promise<Parameters<typeof observeRegisteredUnavailableRootWarning>> {
  const fixture = inflightFixture();
  fixture.server.push({
    at: at(12),
    packet: {
      jsonrpc: "2.0",
      method: "window/logMessage",
      params: {
        type: 3,
        message: "Added new watch: root files for /tmp/.tmpUnit01/tsconfig.json watcher 6.0",
      },
    },
  });
  const lines: string[] = [];
  const add = (tid: number, time: number, body: string) =>
    lines.push(`${tid} ${at(time + clockOffset)} ${body}\n`);
  const sdk = JSON.stringify(fixture.context.sdkExecutable);
  add(41, 0, `execve(${sdk}, [${sdk}, "--lsp", "--stdio"], []) = 0`);
  for (const tid of [42, 43, 44])
    add(41, 0, `clone(child_stack=NULL, flags=CLONE_THREAD) = ${tid}`);
  // These are authored stream positions; no timestamp sorting changes the input order.
  for (let step = 1; step <= 12; step++) {
    for (const row of fixture.client.filter((row) => row.at === at(step))) {
      const bytes = frame(row.packet);
      add(43, step, `read(0, "${hex(bytes)}", ${bytes.length}) = ${bytes.length}`);
    }
    for (const row of fixture.server.filter((row) => row.at === at(step))) {
      const bytes = frame(row.packet);
      add(42, step, `write(1, "${hex(bytes)}", ${bytes.length}) = ${bytes.length}`);
    }
    if (step === 11) add(43, 11, 'read(0, "", 4096) = 0');
  }
  add(44, 15, 'write(2, "\\x0a", 1 <unfinished ...>');
  add(44, 16, "<... write resumed>) = 1");
  if (terminalInput === "failed-write")
    add(44, 17, 'write(2, "\\x62\\x6c\\x6f\\x63\\x6b\\x65\\x64\\x0a", 8) = -1 EPIPE (Broken pipe)');
  if (terminalInput === "zero-capacity-read") add(44, 17, 'read(0, "", 0) = 0');
  const warning = Buffer.from("1 paths ineligible for watching\n");
  const start = (time: number) => add(44, time, `write(2, "${hex(warning)}", 32 <unfinished ...>`);
  if (relation === "before-request") start(17);
  add(42, 18, "exit_group(0 <unfinished ...>");
  if (relation === "sibling-teardown" || relation === "before-request") {
    if (relation === "sibling-teardown") start(19);
    add(44, 20, "<... write resumed>) = ?");
    if (terminalInput === "teardown") add(41, 20, "???( <unfinished ...>");
    add(44, 21, "+++ exited with 0 +++");
    add(42, 22, "<... exit_group resumed>) = ?");
    add(42, 23, "+++ exited with 0 +++");
    add(43, 24, "+++ exited with 0 +++");
    add(41, 25, "+++ exited with 0 +++");
  } else if (relation === "post-own-exit") {
    add(44, 21, "+++ exited with 0 +++");
    start(22);
    add(44, 23, "<... write resumed>) = ?");
    add(42, 24, "<... exit_group resumed>) = ?");
    add(42, 25, "+++ exited with 0 +++");
    add(43, 26, "+++ exited with 0 +++");
    add(41, 27, "+++ exited with 0 +++");
  } else if (relation === "post-initiator-exit") {
    add(42, 20, "<... exit_group resumed>) = ?");
    add(42, 21, "+++ exited with 0 +++");
    start(22);
    add(44, 23, "<... write resumed>) = ?");
    add(44, 24, "+++ exited with 0 +++");
    add(43, 25, "+++ exited with 0 +++");
    add(41, 26, "+++ exited with 0 +++");
  } else {
    add(42, 20, "<... exit_group resumed>) = ?");
    for (const [index, tid] of [44, 42, 43, 41].entries())
      add(tid, 21 + index, "+++ exited with 0 +++");
    start(25);
    add(44, 26, "<... write resumed>) = ?");
  }
  const raw = Buffer.from(lines.join(""));
  const root = mkdtempSync(join(tmpdir(), "vize-authored-sibling-exit-"));
  try {
    writeFileSync(join(root, "syscalls.merged"), raw, { flag: "wx" });
    const trace = await readNativeTrace(root, fixture.context.sdkExecutable, {
      file: "syscalls.merged",
      bytes: raw.length,
      sha256: createHash("sha256").update(raw).digest("hex"),
    });
    return [
      fixture.client.map((row) => row.packet),
      fixture.server.map((row) => row.packet),
      fixture.context,
      trace.records,
      trace.eofReads,
      nativeOwnerTerminalState(beforeOwner ? beforeOwner(trace) : trace, 41),
      fixture.api,
    ];
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
