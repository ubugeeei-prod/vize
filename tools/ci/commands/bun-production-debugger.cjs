const { spawnSync } = require("node:child_process");
const { bun, gdb } = JSON.parse("@@PROGRAM_SETTINGS@@");
const args = process.argv.slice(2);
const version = args[0] === "--version";
const command = version ? bun : gdb;
const forwarded = version
  ? args
  : [
      "--batch",
      "--return-child-result",
      "-nx",
      "-ex",
      "set pagination off",
      "-ex",
      "run",
      "-ex",
      "thread apply all bt 30",
      "--args",
      bun,
      ...args,
    ];
const result = spawnSync(command, forwarded, { stdio: "inherit" });
if (result.error) console.error(result.error.message);
if (result.signal) process.kill(process.pid, result.signal);
else process.exitCode = result.status ?? 1;
