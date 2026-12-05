import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OWNER } from "./state.mjs";
import { executeAndMerge } from "./bootstrap-support.mjs";
const phase = process.argv[2];
assert(["install", "controls", "build", "capture", "collect"].includes(phase));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE),
  driver = path.join(workspace, "driver"),
  owner = path.join(driver, OWNER),
  out = path.join(workspace, "ordinary-markup-abi");
assert.equal(realpathSync(path.dirname(fileURLToPath(import.meta.url))), owner);
const execute = (label, exe, args, timeout) =>
  executeAndMerge(out, label, exe, args, {
    cwd: path.join(workspace, "head"),
    env: process.env,
    timeout,
  });
try {
  if (phase === "install") {
    execute("enable-i386-packages", "sudo", ["dpkg", "--add-architecture", "i386"], 120000);
    execute("apt-update", "sudo", ["apt-get", "update"], 600000);
    execute(
      "apt-install",
      "sudo",
      [
        "apt-get",
        "install",
        "-y",
        "gcc-multilib",
        "g++-multilib",
        "pkg-config",
        "binutils",
        "valgrind",
        "libc6-dbg:i386",
        "libc6-dbg:amd64",
        "libc6:i386",
      ],
      600000,
    );
  } else if (phase === "controls")
    execute(
      "contract-controls",
      process.execPath,
      [
        "--test",
        ...[
          "contract.test.mjs",
          "archive-contract.test.mjs",
          "capture-contract.test.mjs",
          "graph-contract.test.mjs",
          "workflow-contract.test.mjs",
          "multilib-contract.test.mjs",
          "public-api-contract.test.mjs",
        ].map((file) => path.join(owner, file)),
      ],
      120000,
    );
  else
    execute(
      `${phase}-controller`,
      process.execPath,
      [path.join(owner, "run.mjs"), phase],
      { build: 130 * 60000, capture: 15 * 60000, collect: 60 * 60000 }[phase],
    );
} catch {
  process.exitCode = 1;
}
