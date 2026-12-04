import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LspWire } from "../../../../tests/differential/lsp-wire.ts";
import { readTree } from "../lsp-vs-volar-metrics.ts";
import {
  BASE,
  HEAD,
  ROUNDS,
  SAMPLES,
  WARMUP,
  expected,
  inputs,
  percentile,
  plans,
  sha256,
  verifyWire,
  verifyImages,
  verifyStableImages,
  type Input,
} from "./contract.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const scratch = process.env.RUNNER_TEMP;
assert(scratch && process.platform === "linux");
const workflowSha = process.env.GITHUB_WORKFLOW_SHA;
assert(workflowSha && /^[a-f0-9]{40}$/.test(workflowSha));
assert.equal(
  execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  workflowSha,
);
const custody = process.env.VIZE_LSP_WARM_CUSTODY === "1";
const output = process.env.VIZE_LSP_WARM_EVIDENCE ?? path.join(root, "lsp-virtual-warm-evidence");
assert(!fs.existsSync(output), "a prior observer output cannot authorize this run");
fs.mkdirSync(output, { recursive: true });
const modules = path.join(scratch, "virtual-warm-tools/node_modules");
const backend = path.join(modules, "@typescript/typescript-linux-x64/lib/tsc");
const backendPackage = JSON.parse(
  fs.readFileSync(path.join(modules, "@typescript/typescript-linux-x64/package.json"), "utf8"),
);
assert.equal(backendPackage.version, "7.0.2");
const backendSha256 = sha256(fs.readFileSync(backend));
if (custody) assert.equal(backendSha256, process.env.VIZE_LSP_WARM_NATIVE_SHA256);
const vueRoot = path.join(modules, "vue");
const vuePackage = JSON.parse(fs.readFileSync(path.join(vueRoot, "package.json"), "utf8"));
assert.equal(vuePackage.version, "3.6.0-beta.10");
const vue = {
  version: vuePackage.version,
  files: ["package.json", "dist/vue.d.ts", "dist/vue.d.mts"].map((file) => ({
    file,
    sha256: sha256(fs.readFileSync(path.join(vueRoot, file))),
  })),
};
const cases = inputs(root);
const receipts = Object.fromEntries(
  ["head", "base"].map((label) => {
    const binary = path.join(scratch, `virtual-warm-${label}`);
    const receipt = JSON.parse(fs.readFileSync(binary + ".json", "utf8"));
    assert.equal(receipt.source, label === "head" ? HEAD : BASE);
    assert.equal(receipt.binary, binary);
    assert.equal(receipt.binarySha256, sha256(fs.readFileSync(binary)));
    fs.copyFileSync(binary + ".json", path.join(output, `${label}-build.json`));
    return [label, receipt];
  }),
);
assert.equal(receipts.head.lockSha256, receipts.base.lockSha256);

function loaded(pid: number) {
  const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
  const startTicks = stat
    .slice(stat.lastIndexOf(")") + 2)
    .trim()
    .split(/\s+/)[19];
  assert(startTicks && /^[0-9]+$/.test(startTicks) && BigInt(startTicks) > 0n);
  const image = `/proc/${pid}/exe`;
  return {
    pid,
    startTicks,
    image: fs.readlinkSync(image),
    sha256: sha256(fs.readFileSync(image)),
    argvBase64: fs.readFileSync(`/proc/${pid}/cmdline`).toString("base64"),
  };
}
function processState(pid: number, binarySha256: string) {
  const memory = readTree([pid], true, true);
  assert(memory.pssBytes !== null && memory.pssBytes > 0);
  const images = memory.pids.map(loaded);
  const state = { memory, images };
  fs.writeFileSync(
    path.join(output, `process-${pid}-${observations.length}.json`),
    JSON.stringify(state, null, 2) + "\n",
  );
  // This fixture has one tsconfig/workspace owner. The existing same-source
  // scale observer also retains exactly CLI + one native host for this profile.
  verifyImages(images, pid, binarySha256, backendSha256);
  return state;
}

const observations: Array<Record<string, unknown>> = [];
const rows: Array<{ round: number; input: string; label: string; samples: number[] }> = [];
async function session(input: Input, label: "head" | "base", round: number, leg: number) {
  const receipt = receipts[label];
  const workspace = path.join(scratch!, `virtual-warm-input-${input.name}`);
  fs.mkdirSync(workspace, { recursive: true });
  const moduleLink = path.join(workspace, "node_modules");
  if (!fs.existsSync(moduleLink)) fs.symlinkSync(modules, moduleLink, "dir");
  assert.equal(fs.realpathSync(moduleLink), fs.realpathSync(modules));
  const config = JSON.stringify({
    compilerOptions: {
      strict: true,
      target: "ESNext",
      module: "ESNext",
      moduleResolution: "bundler",
      noEmit: true,
    },
    include: ["./**/*"],
  });
  fs.writeFileSync(path.join(workspace, "tsconfig.json"), config);
  fs.writeFileSync(path.join(workspace, "Child.vue"), "<template><slot /></template>\n");
  for (const owner of ["Warm", "Foreign"])
    fs.writeFileSync(path.join(workspace, `${owner}.${input.extension}`), input.source);
  const uri = pathToFileURL(workspace).href;
  const wire = new LspWire(receipt.binary, ["lsp", "--stdio"], root, {
    ...process.env,
    CORSA_PATH: backend,
  });
  const pid = wire.child.pid;
  assert(pid);
  const samples: number[] = [];
  let before: ReturnType<typeof processState> | undefined;
  let after: ReturnType<typeof processState> | undefined;
  let failure: unknown;
  let complete = false;
  try {
    const initialized = await wire.request("initialize", {
      processId: process.pid,
      rootUri: uri,
      capabilities: {},
      initializationOptions: { editor: true, lint: false, typecheck: true },
      workspaceFolders: [{ uri, name: "warm-source-revision" }],
    });
    assert.equal(initialized.error, undefined);
    assert(
      initialized.result &&
        typeof initialized.result === "object" &&
        "capabilities" in initialized.result,
    );
    wire.notify("initialized", {});
    for (const owner of ["Foreign", "Warm"])
      wire.notify("textDocument/didOpen", {
        textDocument: {
          uri: `${uri}/${owner}.${input.extension}`,
          languageId: input.languageId,
          version: 1,
          text: input.source.toString("utf8"),
        },
      });
    await wire.waitFor(
      (message) =>
        message.method === "textDocument/publishDiagnostics" &&
        message.params?.uri === `${uri}/Warm.${input.extension}` &&
        message.params?.version === 1,
    );
    const schedule = plans(input);
    for (let index = 0; index < WARMUP + SAMPLES; index++) {
      if (index === WARMUP) before = processState(pid, receipt.binarySha256);
      const plan = schedule[index % schedule.length]!;
      const started = performance.now();
      const reply = await wire.request("textDocument/references", {
        textDocument: { uri: `${uri}/${plan.owner}.${input.extension}` },
        position: plan.position,
        context: { includeDeclaration: plan.includeDeclaration },
      });
      const elapsed = performance.now() - started;
      assert.deepEqual(reply, {
        jsonrpc: "2.0",
        id: index + 2,
        result: expected(input, plan, uri),
      });
      if (index >= WARMUP) samples.push(elapsed);
    }
    after = processState(pid, receipt.binarySha256);
    verifyStableImages(before!.images, after.images);
    assert.equal(sha256(fs.readFileSync(receipt.binary)), receipt.binarySha256);
    for (const owner of ["Warm", "Foreign"])
      assert.equal(
        fs.readFileSync(path.join(workspace, `${owner}.${input.extension}`), "utf8"),
        input.source.toString("utf8"),
      );
    await wire.finish();
    complete = true;
    verifyWire(Buffer.concat(wire.clientChunks), Buffer.concat(wire.serverChunks), input, uri);
    assert.equal(samples.length, SAMPLES);
    rows.push({ round, input: input.name, label, samples });
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    let cleanupError: unknown;
    try {
      if (!complete) await wire.stop();
    } catch (error) {
      cleanupError = error;
    }
    const name = `${input.name}-${round}-${leg}-${label}`;
    const directory = path.join(output, name);
    fs.mkdirSync(directory);
    for (const [stream, chunks] of [
      ["client", wire.clientChunks],
      ["server", wire.serverChunks],
      ["stderr", wire.stderrChunks],
    ] as const)
      fs.writeFileSync(path.join(directory, stream + ".bin"), Buffer.concat(chunks));
    observations.push({
      name,
      round,
      leg,
      input: input.name,
      label,
      before,
      after,
      sourceSha256: sha256(input.source),
      config,
      workspace,
      process: { pid, exitStatus: wire.exitStatus, signal: wire.signal, error: wire.processError },
      failure: failure instanceof Error ? failure.stack : failure,
      cleanupError: cleanupError instanceof Error ? cleanupError.stack : cleanupError,
      streams: Object.fromEntries(
        [
          ["client", wire.clientChunks],
          ["server", wire.serverChunks],
          ["stderr", wire.stderrChunks],
        ].map(([stream, chunks]) => {
          const bytes = Buffer.concat(chunks as Buffer[]);
          return [stream as string, { bytes: bytes.length, sha256: sha256(bytes) }];
        }),
      ),
    });
    fs.writeFileSync(
      path.join(output, "observations.json"),
      JSON.stringify(
        {
          schema: "vize.lsp.virtual-warm.observer",
          version: 1,
          scope: "unchanged warm public references; ci-opt; no native acceptance credit",
          workflowSha,
          vue,
          receipts,
          backend: { path: backend, version: backendPackage.version, sha256: backendSha256 },
          sampling:
            "one process-tree/PSS reading before and after the timed loop; no periodic sampler",
          inputs: cases.map((entry) => ({ ...entry, source: entry.source.toString("utf8") })),
          observations,
          rows,
        },
        null,
        2,
      ) + "\n",
    );
    if (failure === undefined && cleanupError !== undefined) throw cleanupError;
  }
}
for (let round = 1; round <= ROUNDS; round++) {
  for (const input of cases) {
    const order =
      round % 2
        ? (["base", "head", "head", "base"] as const)
        : (["head", "base", "base", "head"] as const);
    for (const [leg, label] of order.entries()) await session(input, label, round, leg);
  }
}
const summaries = cases.map((input) => ({
  input: input.name,
  rows: ["base", "head"].map((label) => {
    const samples = rows
      .filter((row) => row.input === input.name && row.label === label)
      .flatMap((row) => row.samples);
    assert.equal(samples.length, ROUNDS * 2 * SAMPLES);
    return {
      label,
      n: samples.length,
      p50Ms: percentile(samples, 50),
      p99Ms: percentile(samples, 99),
    };
  }),
}));
const byRequest = cases.map((input) => ({
  input: input.name,
  plans: plans(input).map((plan, index) => ({
    plan,
    blocks: Array.from({ length: ROUNDS }, (_, offset) => ({
      round: offset + 1,
      rows: ["base", "head"].map((label) => {
        const samples = rows
          .filter(
            (row) => row.input === input.name && row.label === label && row.round === offset + 1,
          )
          .flatMap((row) => row.samples.filter((_, sampleIndex) => sampleIndex % 8 === index));
        assert.equal(samples.length, (2 * SAMPLES) / 8);
        return {
          label,
          n: samples.length,
          p50Ms: percentile(samples, 50),
          p99Ms: percentile(samples, 99),
        };
      }),
    })),
  })),
}));
fs.writeFileSync(
  path.join(output, custody ? "summary.unqualified.json" : "summary.json"),
  JSON.stringify(
    { rounds: ROUNDS, warmup: WARMUP, samples: SAMPLES, summaries, byRequest },
    null,
    2,
  ) + "\n",
);
console.log(JSON.stringify(summaries));
