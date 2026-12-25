import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const version = process.env.SDK_VERSION;
assert.ok(version === "7.0.2" || version === "7.1.1-rc");
const root = path.join(process.env.RUNNER_TEMP!, "native-project-handles");
fs.mkdirSync(root, { recursive: true });
function run(command: string, args: string[], env = process.env) {
  const result = spawnSync(command, args, { cwd: root, env, encoding: "utf8" });
  fs.appendFileSync(
    path.join(root, "commands.log"),
    `${command} ${args.join(" ")}\n${result.stdout ?? ""}${result.stderr ?? ""}\n`,
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${command} failed: ${result.stderr?.slice(-3000)}`);
}
run("npm", [
  "install",
  "--prefix",
  root,
  "--ignore-scripts",
  "--no-audit",
  "--no-fund",
  `typescript@${version}`,
]);
const runtime = path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc");
assert.ok(fs.existsSync(runtime));
const source = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" });
assert.equal(source.status, 0);
fs.writeFileSync(
  path.join(root, "provider.json"),
  JSON.stringify(
    {
      version,
      runtime,
      source: source.stdout.trim(),
      sha256: createHash("sha256").update(fs.readFileSync(runtime)).digest("hex"),
    },
    null,
    2,
  ),
);
const test = spawnSync(
  "cargo",
  [
    "test",
    "-p",
    "vize_typechecker_client",
    "--lib",
    "official_sdk_reports_error_repair_and_scoped_neighbor_with_the_same_owned_snapshot",
    "--",
    "--ignored",
    "--nocapture",
  ],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      VIZE_PROJECT_HANDLE_SDK: runtime,
      VIZE_PROJECT_HANDLE_VERSION: version,
      VIZE_PROJECT_HANDLE_CAPTURE: path.join(root, "result.json"),
    },
    encoding: "utf8",
  },
);
fs.writeFileSync(path.join(root, "test.stdout.log"), test.stdout ?? "");
fs.writeFileSync(path.join(root, "test.stderr.log"), test.stderr ?? "");
assert.ifError(test.error);
assert.equal(test.status, 0, test.stderr?.slice(-5000));
assert.ok(fs.existsSync(path.join(root, "result.json")), "the real SDK observer must execute");
