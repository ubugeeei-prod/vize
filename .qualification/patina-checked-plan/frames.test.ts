import assert from "node:assert/strict";
import test from "node:test";
import { inspectFrame, workspaceSymbol } from "./frames.ts";

const header = "image: file format elf64-x86-64\nDisassembly of section .text:\n";
test("single actual symbol retains raw stack operations without inventing frame bytes", () => {
  const raw = `${header}00000010 <${workspaceSymbol}>:\n  10: push %rbp\n  11: sub $0x100,%rsp\n  18: mov %rdi,%rax\n  20: add $0x100,%rsp\n  27: pop %rbp\n  28: ret\n`;
  const frame = inspectFrame(raw);
  assert.equal(frame.state, "observed");
  assert.equal(frame.frameBytes, null);
  assert.equal(frame.instructionCount, 6);
  assert.equal(frame.stackInstructions?.length, 4);
});
test("absent/inlined symbols remain unknown, never zero-sized frames", () => {
  assert.deepEqual(inspectFrame(header), {
    state: "unknown",
    reason: "symbol absent or inlined",
    frameBytes: null,
  });
});
test("foreign, duplicate, empty, oversized and wrong-architecture dumps refuse", () => {
  for (const raw of [
    `${header}10 <other>:\n 10: ret\n`,
    `${header}10 <${workspaceSymbol}>:\n 10: ret\n20 <${workspaceSymbol}>:\n20: ret\n`,
    `${header}10 <${workspaceSymbol}>:\n`,
    header + " ".repeat(512 * 1024),
    header.replace("elf64-x86-64", "elf32-i386"),
  ])
    assert.throws(() => inspectFrame(raw));
});
