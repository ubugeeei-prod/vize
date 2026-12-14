const { spawnSync } = require("node:child_process");
const { bun, gdb, commands } = JSON.parse("@@PROGRAM_SETTINGS@@");
const args = process.argv.slice(2);
const version = args[0] === "--version";
const result = spawnSync(
  version ? bun : gdb,
  version
    ? args
    : ["--batch", "--return-child-result", "-nx", "-x", commands, "--args", bun, ...args],
  { stdio: "inherit" },
);
if (result.error) console.error(result.error.message);
if (result.signal) process.kill(process.pid, result.signal);
else process.exitCode = result.status ?? 1;
