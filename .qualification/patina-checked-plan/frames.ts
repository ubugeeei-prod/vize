import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hash, save, text } from "./evidence.ts";

export const workspaceSymbol =
  "vize_maestro::ide::code_action::versioned_lint_edits::workspace_edit";

/** Static diagnostic only: retain assembly for an explicit frame audit, never infer frame zero. */
export function inspectFrame(raw: string) {
  assert(Buffer.byteLength(raw) <= 512 * 1024, "bounded single-symbol disassembly required");
  assert.match(raw, /file format elf64-x86-64/u);
  const labels = [...raw.matchAll(/^([a-f0-9]+) <([^\n]+)>:$/gmu)];
  assert(
    labels.every((label) => label[2] === workspaceSymbol),
    "foreign disassembled symbol",
  );
  assert(labels.length <= 1, "ambiguous duplicate symbol");
  if (!labels.length)
    return { state: "unknown", reason: "symbol absent or inlined", frameBytes: null };
  const instructions = raw.split("\n").filter((line) => /^\s*[a-f0-9]+:\s+\S/u.test(line));
  assert(instructions.length, "symbol without instructions");
  return {
    state: "observed",
    symbol: workspaceSymbol,
    address: labels[0]![1],
    instructionCount: instructions.length,
    entryInstructions: instructions.slice(0, 32),
    stackInstructions: instructions.filter((line) => /%(?:rsp|rbp)\b/u.test(line)),
    frameBytes: null,
    interpretation:
      "raw prologue/stack operations require an explicit audit; no automatic peak claim",
  };
}

export async function retainFrame(
  role: "base" | "candidate",
  binary: { executable: string; sha256: string },
  evidence: string,
  call: (label: string, argv: string[]) => Promise<{ stdout: string; stderr: string }>,
) {
  assert.equal(hash(binary.executable), binary.sha256);
  const tool = { path: fs.realpathSync("/usr/bin/objdump"), sha256: hash("/usr/bin/objdump") };
  const argv = [
    "/usr/bin/objdump",
    "--demangle",
    "--no-show-raw-insn",
    `--disassemble=${workspaceSymbol}`,
    binary.executable,
  ];
  const captured = await call(`${role}-workspace-frame`, argv);
  assert.equal(hash(binary.executable), binary.sha256);
  assert.equal(hash("/usr/bin/objdump"), tool.sha256);
  assert(fs.statSync(captured.stdout).size <= 512 * 1024);
  save(path.join(evidence, `${role}-workspace-frame.json`), {
    scope: "same-build static symbol metadata outside every measurement window",
    executable: binary.executable,
    elfSha256: binary.sha256,
    tool,
    argv,
    raw: { file: path.basename(captured.stdout), sha256: hash(captured.stdout) },
    ...inspectFrame(text(captured.stdout)),
  });
}
