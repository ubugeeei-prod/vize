import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { vueTscRuntimeFlags } from "../../../../tests/tooling/support/vue-tsc-oracle.ts";

// The captured CustomFunction packets and their hashes come from the original
// independent Python replay. No Vize executable or native checker runs here.
const root = fileURLToPath(new URL("../../../..", import.meta.url));
const source = path.join(root, "tests/_fixtures/tooling/vue-tsc-shutdown");
const output = path.join(root, "target/vue-tsc-exit-probe");
fs.mkdirSync(output, { recursive: true });
const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const require = createRequire(path.join(root, "tests/package.json"));
const cli = path.join(path.dirname(require.resolve("vue-tsc/package.json")), "bin/vue-tsc.js");
const mode = process.env.PROBE_MODE ?? "oracle";
assert.ok(mode === "oracle" || mode === "main-thread-code" || mode === "single-threaded");
assert.equal(process.versions.node, "24.14.0");
assert.equal(require("vue-tsc/package.json").version, "3.3.14");
assert.equal(require("typescript/package.json").version, "6.0.3");
const flags =
  mode === "oracle"
    ? vueTscRuntimeFlags(process.versions.node)
    : mode === "single-threaded"
      ? ["--single-threaded"]
      : ["--no-maglev-build-code-on-background"];

const inputs: Record<string, unknown> = {};
const samples: {
  attempt: number;
  stage: string;
  row: string;
  pid: number | undefined;
  argv: string[];
  status: number | null;
  signal: string | null;
  timeout: boolean;
  elapsedSeconds: number;
  stdout: string;
  stderr: string;
  pass: boolean;
}[] = [];
const iterations = Number(process.env.PROBE_ITERATIONS ?? 270);
assert.ok(Number.isInteger(iterations) && iterations > 0);
for (let attempt = 0; attempt < iterations; attempt++) {
  const row = ["CustomFunction", "CustomUnknown", "VueGlobalKey"][Math.floor(attempt / 3) % 3];
  assert.ok(row);
  const caseSource = path.join(source, row);
  const input = JSON.parse(fs.readFileSync(path.join(caseSource, "source.json"), "utf8")) as {
    input: Record<string, string>;
  };
  inputs[row] = input;
  const stage = ["valid", "invalid", "repaired"][attempt % 3];
  assert.ok(stage);
  const work = fs.mkdtempSync(path.join(output, "input-"));
  try {
    for (const name of ["Probe.vue", "proofs.ts", "tsconfig.json"]) {
      const data = fs.readFileSync(path.join(caseSource, stage, name + ".txt"));
      assert.equal(
        createHash("sha256").update(data).digest("hex"),
        input.input[`${stage}/${name}`],
      );
      fs.writeFileSync(path.join(work, name), data);
    }
    fs.symlinkSync(path.join(root, "tests/node_modules"), path.join(work, "node_modules"), "dir");
    const argv = [...flags, cli, "--noEmit", "--pretty", "false"];
    const started = performance.now();
    const child = spawn(process.execPath, argv, { cwd: work, stdio: ["ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    let timedOut = false;
    // Collect evidence before the unchanged 60-second process deadline. The
    // debugger runs separately so attaching does not block the deadline timer.
    const evidence = setTimeout(() => {
      if (!child.pid) return;
      const trace = fs.openSync(path.join(output, `backtrace-${attempt}-${child.pid}.txt`), "w");
      const debuggerProcess = spawn(
        "sudo",
        [
          "timeout",
          "10s",
          "gdb",
          "--batch",
          "--nx",
          "-ex",
          "set pagination off",
          "-ex",
          "set debuginfod enabled off",
          "-ex",
          "thread apply all bt",
          "-p",
          String(child.pid),
        ],
        { stdio: ["ignore", trace, trace] },
      );
      debuggerProcess.on("error", (error) => fs.writeSync(trace, String(error)));
      debuggerProcess.on("close", () => fs.closeSync(trace));
    }, 5_000);
    const deadline = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, 60_000);
    const result = await new Promise<{ status: number | null; signal: string | null }>(
      (resolve, reject) => {
        child.on("error", reject);
        child.on("close", (status, signal) => resolve({ status, signal }));
      },
    ).finally(() => {
      clearTimeout(evidence);
      clearTimeout(deadline);
    });
    const actualStdout = Buffer.concat(stdout).toString("utf8");
    const actualStderr = Buffer.concat(stderr).toString("utf8");
    const expected = fs.readFileSync(path.join(caseSource, stage, "expected-stdout.txt"), "utf8");
    const packet = {
      attempt,
      stage,
      row,
      pid: child.pid,
      argv,
      ...result,
      timeout: timedOut,
      elapsedSeconds: (performance.now() - started) / 1000,
      stdout: actualStdout,
      stderr: actualStderr,
      pass:
        !timedOut &&
        result.status === (stage === "invalid" ? 2 : 0) &&
        actualStdout === expected &&
        actualStderr === "",
    };
    samples.push(packet);
    fs.writeFileSync(
      path.join(output, "report.json"),
      JSON.stringify(
        {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          revision,
          flags,
          provider: cli,
          inputs,
          samples,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      JSON.stringify({
        attempt,
        stage,
        ...result,
        timeout: timedOut,
        elapsedSeconds: packet.elapsedSeconds,
        pass: packet.pass,
      }),
    );
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
assert.ok(
  samples.every((sample) => sample.pass),
  "every diagnostic packet and process exit must match",
);
