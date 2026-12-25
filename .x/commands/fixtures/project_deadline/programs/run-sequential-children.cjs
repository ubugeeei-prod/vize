const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ready = process.argv[2];
if (!ready) throw new Error("second-child readiness path required");
let firstPid;
for (const [phase, delay] of [
  ["first", 200],
  ["second", 600],
]) {
  fs.writeSync(1, phase + " start\n");
  const child = spawnSync(
    process.execPath,
    [
      path.join(__dirname, "delay.cjs"),
      String(delay),
      ...(phase === "second" ? [ready, String(firstPid)] : []),
    ],
    { stdio: "inherit" },
  );
  if (child.error) throw child.error;
  if (child.status !== 0 || child.signal !== null) {
    throw new Error(`${phase} child did not complete`);
  }
  firstPid = child.pid;
  fs.writeSync(1, phase + " done\n");
}
