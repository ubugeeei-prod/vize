import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Commands, hash, physical, save, successful } from "../scss_local_functional/protocol.ts";

export type Tool = { path: string; copy: string; bytes: number; sha256: string };
export function authenticateTools(tools: Tool[]): void {
  for (const tool of tools)
    for (const file of [tool.path, tool.copy]) {
      const bytes = physical(file);
      assert.equal(bytes.length, tool.bytes);
      assert.equal(hash(bytes), tool.sha256);
    }
}
export async function retainEngines(
  commands: Commands,
  driver: string,
  env: NodeJS.ProcessEnv,
): Promise<Tool[]> {
  const listed = successful(
    await commands.run(
      "valgrind-package-files",
      "dpkg-query",
      ["-L", "valgrind"],
      driver,
      env,
      30_000,
    ),
  )
    .toString()
    .trim()
    .split("\n");
  const tools = [];
  for (const name of ["valgrind.bin", "callgrind-amd64-linux"]) {
    const paths = listed.filter((file) => path.basename(file) === name);
    assert.equal(paths.length, 1, "one actual package-owned " + name);
    const file = fs.realpathSync(paths[0]!);
    const bytes = physical(file),
      copy = path.join(commands.out, name + ".elf");
    assert.equal(bytes.subarray(0, 6).toString("hex"), "7f454c460201");
    assert.equal(bytes.readUInt16LE(18), 62);
    fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
    tools.push({ path: file, copy, bytes: bytes.length, sha256: hash(bytes) });
  }
  authenticateTools(tools);
  save(path.join(commands.out, "valgrind-engines.json"), tools);
  return tools;
}

type Exec = { pid: number; program: string; argv: string[]; raw: string };
export function successfulExecs(trace: string): Exec[] {
  return trace.split("\n").flatMap((raw) => {
    const match = /^(\d+)\s+execve\(("(?:[^"\\]|\\.)*"), (\[[\s\S]*\]), [\s\S]*\)\s+= 0$/.exec(raw);
    if (!match) return [];
    const program = JSON.parse(match[2]!) as unknown;
    const argv = JSON.parse(match[3]!) as unknown;
    assert.equal(typeof program, "string");
    assert(Array.isArray(argv) && argv.every((arg) => typeof arg === "string"));
    const pid = Number(match[1]);
    assert(Number.isSafeInteger(pid) && pid > 1);
    return [{ pid, program: program as string, argv: argv as string[], raw }];
  });
}
export function directExecution(trace: string, program: string, argv: string[]): Exec {
  const rows = successfulExecs(trace).filter((row) => row.program === program);
  assert.equal(rows.length, 1, "one successful actual image execve");
  assert.deepEqual(rows[0]!.argv, [program, ...argv]);
  return rows[0]!;
}
export function interpretedExecution(
  trace: string,
  engine: string,
  guest: string,
  argv: string[],
): Exec {
  const rows = successfulExecs(trace).filter((row) => row.program === engine);
  assert.equal(rows.length, 1, "one successful authenticated Callgrind engine execve");
  assert.deepEqual(rows[0]!.argv.slice(-(argv.length + 1)), [guest, ...argv]);
  return rows[0]!;
}
export function bindDump(text: string, execution: Exec, guest: string, argv: string[]): void {
  const header = (key: string) => {
    const rows = [...text.matchAll(new RegExp(`^${key}:\\s*(.*)$`, "gm"))];
    assert.equal(rows.length, 1, "one actual dump " + key);
    return rows[0]![1]!.trim();
  };
  assert.equal(header("pid"), String(execution.pid));
  assert.equal(header("cmd"), [guest, ...argv].join(" "));
}
