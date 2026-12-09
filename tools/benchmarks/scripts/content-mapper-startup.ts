import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

const [baseline, candidate] = process.argv.slice(2).map((file) => path.resolve(file));
assert.ok(baseline && candidate);
function outputDirectory(): string {
  const value = process.env.VIZE_MAPPER_STARTUP_OUTPUT;
  assert.ok(value);
  return value;
}
const output = outputDirectory();
fs.mkdirSync(output, { recursive: true });
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "vize-mapper-startup-"));
fs.writeFileSync(path.join(workspace, "package.json"), '{"private":true}\n');
const source =
  '<script setup lang="ts" generic="T extends string">\ndefineProps<{value:T}>();\n</script>\n<template><p>{{ value }}</p></template>\n';
const states = [
  source,
  source.replace("{{ value }}", "{{ missing }}"),
  "",
  "<template><div></template>",
  source,
];
const requests = [
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      positionEncodings: ["utf-8"],
      capabilities: { diagnosticDirectiveCodeSelectors: true },
    },
  },
  {
    jsonrpc: "2.0",
    id: 2,
    method: "openProject",
    params: {
      projectHandle: "startup",
      configFileName: "",
      options: null,
      compilerOptions: { strict: true, noEmit: true },
    },
  },
  ...states.map((content, index) => ({
    jsonrpc: "2.0",
    id: index + 3,
    method: "transform",
    params: { fileName: path.join(workspace, "Probe.vue"), content, projectHandle: "startup" },
  })),
  { jsonrpc: "2.0", id: 8, method: "closeProject", params: { projectHandle: "startup" } },
  {
    jsonrpc: "2.0",
    id: 9,
    method: "transform",
    params: {
      fileName: path.join(workspace, "Probe.vue"),
      content: source,
      projectHandle: "startup",
    },
  },
];
fs.writeFileSync(path.join(output, "requests.json"), JSON.stringify(requests, null, 2) + "\n");
function identity(file: string) {
  const bytes = fs.readFileSync(file);
  return { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
async function session(executable: string, args: string[], name: string) {
  const packets: Record<string, unknown>[] = [],
    stdout: Buffer[] = [],
    stderr: Buffer[] = [];
  let pending = Buffer.alloc(0),
    wake: (() => void) | undefined;
  let ended = false;
  const started = performance.now();
  const child = spawn(
    "/usr/bin/time",
    [process.platform === "darwin" ? "-l" : "-v", executable, ...args],
    { cwd: workspace, stdio: ["pipe", "pipe", "pipe"] },
  );
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      child.once("error", (error) => {
        ended = true;
        wake?.();
        reject(error);
      });
      child.once("close", (code, signal) => {
        ended = true;
        resolve({ code, signal });
        wake?.();
      });
    },
  );
  void exited.catch(() => {});
  const responseTimes: number[] = [];
  child.stdout.on("data", (chunk: Buffer) => {
    stdout.push(chunk);
    pending = Buffer.concat([pending, chunk]);
    for (;;) {
      const end = pending.indexOf("\r\n\r\n");
      if (end < 0) return;
      const match = /^Content-Length: (\d+)$/im.exec(pending.subarray(0, end).toString());
      assert.ok(match);
      const length = Number(match[1]);
      if (pending.length < end + 4 + length) return;
      packets.push(JSON.parse(pending.subarray(end + 4, end + 4 + length).toString()));
      responseTimes.push(performance.now() - started);
      pending = pending.subarray(end + 4 + length);
      wake?.();
    }
  });
  child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
  const deadline = setTimeout(() => child.kill("SIGKILL"), 30_000);
  try {
    for (const request of requests) {
      const body = Buffer.from(JSON.stringify(request));
      child.stdin.write(
        Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]),
      );
      while (packets.length < request.id) {
        assert.equal(ended, false, "mapper exited before its complete reply");
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = undefined;
      }
      assert.equal(packets[request.id - 1]?.id, request.id);
    }
    child.stdin.end();
    const status = await exited;
    assert.deepEqual(status, { code: 0, signal: null });
    assert.equal(pending.length, 0);
    assert.equal(packets.length, requests.length);
    const first = packets[0];
    assert.ok(first);
    assert.equal((first.result as { positionEncoding: string }).positionEncoding, "utf-8");
    for (const reply of packets.slice(0, 8)) assert.equal(reply.error, undefined);
    assert.ok(packets[8]?.error, "closed-project negative control must fail");
    const timing = Buffer.concat(stderr).toString();
    const rss =
      process.platform === "darwin"
        ? /^\s*(\d+)\s+maximum resident set size$/m.exec(timing)
        : /Maximum resident set size \(kbytes\): (\d+)/.exec(timing);
    assert.ok(rss, "time must report peak RSS");
    const cpu =
      process.platform === "darwin"
        ? /([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/.exec(timing)
        : undefined;
    if (process.platform === "darwin") assert.ok(cpu);
    return {
      packets,
      initializeMs: responseTimes[0],
      completeMs: performance.now() - started,
      peakRssBytes: Number(rss[1]) * (process.platform === "darwin" ? 1 : 1024),
      userSeconds: cpu
        ? Number(cpu[2])
        : Number(/User time \(seconds\): ([\d.]+)/.exec(timing)?.[1]),
      systemSeconds: cpu
        ? Number(cpu[3])
        : Number(/System time \(seconds\): ([\d.]+)/.exec(timing)?.[1]),
    };
  } finally {
    clearTimeout(deadline);
    if (child.exitCode === null) child.kill("SIGKILL");
    fs.writeFileSync(path.join(output, `${name}.stdout`), Buffer.concat(stdout));
    fs.writeFileSync(path.join(output, `${name}.stderr`), Buffer.concat(stderr));
    fs.writeFileSync(
      path.join(output, `${name}.packets.json`),
      JSON.stringify(packets, null, 2) + "\n",
    );
  }
}
const rows = [];
let reference: Record<string, unknown>[] | undefined;
try {
  for (let pair = 0; pair < 5; pair++) {
    for (const lane of pair % 2 === 0 ? ["baseline", "candidate"] : ["candidate", "baseline"]) {
      const input = lane === "baseline" ? baseline : candidate;
      const copy = path.join(workspace, `${lane}-${pair}`);
      fs.copyFileSync(input, copy);
      fs.chmodSync(copy, 0o755);
      for (const launch of ["fresh-file", "warm"]) {
        const result = await session(
          copy,
          lane === "baseline" ? ["content-mapper"] : [],
          `${pair}-${lane}-${launch}`,
        );
        if (reference === undefined) reference = result.packets;
        assert.deepEqual(
          result.packets,
          reference,
          `${lane}/${pair}/${launch}: complete protocol equality`,
        );
        const { packets: _, ...measurements } = result;
        rows.push({ pair, lane, launch, ...measurements });
      }
    }
  }
  const report = {
    source: process.env.GITHUB_SHA ?? null,
    platform: process.platform,
    architecture: process.arch,
    node: process.version,
    cpus: os.cpus().length,
    baseline: identity(baseline),
    candidate: identity(candidate),
    qualification:
      "Complete initialized project, five transform states, close and rejected closed-project transform match. Fresh-file copies do not clear OS assessment caches.",
    rows,
  };
  fs.writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({ baseline: report.baseline, candidate: report.candidate, rows }, null, 2),
  );
} finally {
  fs.rmSync(workspace, { recursive: true, force: true });
}
