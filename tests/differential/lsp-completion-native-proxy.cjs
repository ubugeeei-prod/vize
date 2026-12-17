#!/usr/bin/env node
// Test-only transparent observer. Persist producer bytes before forwarding them.
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");

const real = process.env.VIZE_COMPLETION_NATIVE_REAL;
const root = process.env.VIZE_COMPLETION_NATIVE_WIRE;
if (!real || !root) throw Error("explicit native producer and capture root required");
const directory = path.join(root, String(process.pid));
fs.mkdirSync(directory, { recursive: true });
const hash = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function sourceParent() {
  if (process.platform === "linux")
    return { pid: process.ppid, executable: fs.readlinkSync(`/proc/${process.ppid}/exe`) };
  if (process.platform === "darwin")
    return {
      pid: process.ppid,
      executable: execFileSync("/bin/ps", ["-ww", "-p", String(process.ppid), "-o", "comm="], {
        encoding: "utf8",
      }).trim(),
    };
  if (process.platform !== "win32") throw Error("unsupported observer platform");
  const parent = JSON.parse(
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        path.join(__dirname, "lsp-completion-native-parent.ps1"),
        String(process.ppid),
      ],
      { encoding: "utf8" },
    ),
  );
  // Windows has no exec: `vize.exe lsp` runs `vize-lsp.exe` as its child, so
  // the source CLI is the parent's parent.
  return {
    pid: parent.ProcessId,
    executable: parent.ExecutablePath,
    launcherPid: parent.ParentProcessId,
  };
}
const parent = sourceParent();
fs.writeFileSync(
  path.join(directory, "process.json"),
  JSON.stringify({
    parentPid: parent.pid,
    parentExe: parent.executable,
    parentSha256: hash(parent.executable),
    launcherPid: parent.launcherPid,
    pid: process.pid,
    real,
    args: process.argv.slice(2),
    sha256: hash(real),
  }),
);
const child = spawn(real, process.argv.slice(2), { stdio: ["pipe", "pipe", "pipe"] });
for (const [stream, name, forward] of [
  [process.stdin, "stdin.bin", child.stdin],
  [child.stdout, "stdout.bin", process.stdout],
  [child.stderr, "stderr.bin", process.stderr],
]) {
  const file = path.join(directory, name);
  fs.writeFileSync(file, Buffer.alloc(0));
  stream.on("data", (bytes) => {
    fs.appendFileSync(file, bytes);
    forward.write(bytes);
  });
  stream.on("end", () => {
    if (name === "stdin.bin") forward.end();
  });
}
child.stdin.on("error", () => {});
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("error", (error) => {
  fs.writeFileSync(path.join(directory, "error.json"), JSON.stringify({ message: error.message }));
  process.exitCode = 127;
});
child.on("close", (code, signal) => {
  fs.writeFileSync(path.join(directory, "exit.json"), JSON.stringify({ code, signal }));
  process.exitCode = code ?? 1;
  process.stdin.destroy();
});
