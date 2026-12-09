import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startupSession } from "./content-mapper-startup-session.ts";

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
        const result = await startupSession(
          copy,
          lane === "baseline" ? ["content-mapper"] : [],
          `${pair}-${lane}-${launch}`,
          { workspace, output, requests },
        );
        const first = result.packets[0];
        assert.ok(first);
        assert.equal((first.result as { positionEncoding: string }).positionEncoding, "utf-8");
        for (const reply of result.packets.slice(0, 8)) assert.equal(reply.error, undefined);
        assert.ok(result.packets[8]?.error, "closed-project negative control must fail");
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
