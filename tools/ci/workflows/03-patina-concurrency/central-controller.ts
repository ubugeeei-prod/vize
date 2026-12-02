import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeBlocks, type Condition, type Trial } from "./analysis.ts";
import { freezeBuild, prepareBuild } from "./custody.ts";

import {
  assertAdversarial,
  assertBlocks,
  assertCentral,
  assertCorpus,
  assertMeter,
  assertNativeIdentity,
  assertReceipt,
  assertResources,
  assertSafeQualification,
  array,
  call,
  json,
  integer,
  record,
  sha,
  string,
} from "./validation.ts";

const home = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const protocolValue = json(path.join(home, "central-protocol.json"));
assertCentral(protocolValue);
const protocol = protocolValue;
const blocksValue = json(path.join(home, "protocol.json"));
assertBlocks(blocksValue);
const blocks = blocksValue;
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const fileHash = (file: string) => hash(fs.readFileSync(file));
const text = (command: string, args: string[]) =>
  execFileSync(command, args, { encoding: "utf8" }).trim();
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });

if (process.argv[2] === "--plan") {
  console.log(
    JSON.stringify(
      {
        protocol,
        blocks,
        commands: {
          full: [
            process.execPath,
            ".github/actions/test-js-packages-with-history/native-fault-evidence.ts",
            "--ui-conformance",
          ],
          control: [
            process.execPath,
            ".github/actions/test-js-packages-with-history/native-fault-evidence.ts",
            "--",
            process.execPath,
            path.join(home, "corpus.ts"),
            "--corpus",
            "<condition>",
            "<retained-packets>",
          ],
        },
        dispatched: false,
      },
      null,
      2,
    ),
  );
} else {
  assert.equal(process.argv[2], "--run-reviewed-protocol");
  assert.equal(
    protocol.reviewedForDispatch,
    true,
    "central hold/exception review must be explicit before dispatch",
  );
  assert.ok(
    protocol.source.finalBase && protocol.source.finalCandidate,
    "final four-context-safe source is not frozen yet",
  );
  assert.equal(process.platform, "linux");
  assert.equal(availableParallelism(), 16);
  assert.equal(text("git", ["rev-parse", "HEAD"]), protocol.source.finalCandidate);
  assert.equal(text("git", ["rev-parse", "HEAD^{tree}"]), protocol.source.variantTree);
  assert.deepEqual(
    text("git", ["diff", "--name-only", protocol.source.finalBase, "HEAD"]).split("\n"),
    [protocol.source.onlyVariantPath],
  );
  assert.equal(fileHash("Cargo.lock"), protocol.source.expectedRootCargoLockSha256);
  assert.equal(fileHash(protocol.source.onlyVariantPath), protocol.source.candidateSha256);
  const qualificationFile = path.join(home, "safe-base-qualification.json");
  assert.equal(fileHash(qualificationFile), protocol.safeBaseQualification.qualificationSha256);
  const qualification = json(qualificationFile);
  assertSafeQualification(qualification, protocol.source.finalBase);
  for (const entry of array(record(qualification).contexts)) {
    const context = record(entry);
    assert.equal(fileHash(string(context.lock)), context.lockSha256);
  }
  for (const [key, value] of Object.entries(protocol.environment))
    assert.equal(process.env[key] ?? null, value, key);
  const frozenEnv = { ...process.env };
  const bootId = fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8");
  const observer = path.join(
    root,
    ".github/actions/test-js-packages-with-history/native-fault-evidence.ts",
  );
  for (const [file, sha] of Object.entries(protocol.canonicalObserver))
    assert.equal(fileHash(path.join(path.dirname(observer), file)), sha, file);
  const output = process.argv[3]!;
  const manifest = record(json(path.join(home, "tool-manifest.json")));
  assert.equal(manifest.schema, "vize.patina.tools.v1");
  const toolRows = array(manifest.files);
  assert.ok(toolRows.length > 20);
  const toolPaths = new Set<string>();
  const toolDigests: { file: string; sha256: string }[] = [];
  for (const entry of toolRows) {
    const tool = record(entry);
    const file = string(tool.file);
    assert.ok(!path.isAbsolute(file) && !file.split(path.sep).includes(".."));
    assert.ok(!toolPaths.has(file));
    toolPaths.add(file);
    const digest = sha(tool.sha256);
    const actual = path.resolve(home, "../../../..", file);
    assert.equal(fs.statSync(actual).size, integer(tool.bytes));
    assert.equal(fileHash(actual), digest);
    if (file.startsWith("npm/native/scripts/"))
      assert.equal(
        fileHash(path.join(root, file)),
        digest,
        "owning native-build validator source must match the measured checkout",
      );
    toolDigests.push({ file: actual, sha256: digest });
  }
  sha(manifest.orchestrationSource, 40);
  sha(manifest.orchestrationTree, 40);
  sha(manifest.orchestrationDiff);
  assert.equal(
    manifest.orchestrationDiff,
    hash(Buffer.alloc(0)),
    "orchestration checkout must be clean before staging",
  );
  const toolManifestSha256 = fileHash(path.join(home, "tool-manifest.json"));
  function assertTools() {
    assert.equal(fileHash(path.join(home, "tool-manifest.json")), toolManifestSha256);
    for (const tool of toolDigests) assert.equal(fileHash(tool.file), tool.sha256);
  }
  prepareBuild(root, output);
  for (const file of [
    "central-protocol.json",
    "protocol.json",
    "safe-base-qualification.json",
    "tool-manifest.json",
  ])
    fs.copyFileSync(path.join(home, file), path.join(output, file), fs.constants.COPYFILE_EXCL);
  write(path.join(output, "controller.json"), {
    source: protocol.source.finalCandidate,
    base: protocol.source.finalBase,
    bootId,
    cpus: availableParallelism(),
    node: process.version,
    tools: fs
      .readdirSync(home)
      .filter((file) => /\.(?:ts|json)$/u.test(file))
      .map((file) => ({ file, sha256: fileHash(path.join(home, file)) })),
    observerHelpers: protocol.canonicalObserver,
    toolManifestSha256,
  });
  const native = path.join(root, "npm/native");
  const evidenceName = `js-native-fault-evidence-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-${process.env.GITHUB_JOB}`;
  const evidence = path.join(process.env.RUNNER_TEMP!, evidenceName);
  const cores = path.join(
    process.env.RUNNER_TEMP!,
    evidenceName.replace("js-native-fault-evidence-", "js-native-fault-cores-"),
  );

  async function canonical(name: string, args: string[]) {
    assertTools();
    assert.deepEqual({ ...process.env }, frozenEnv, "only the documented worker budget may change");
    assert.equal(fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8"), bootId);
    assert.equal(availableParallelism(), 16);
    assert.ok(
      !fs.existsSync(evidence) && !fs.existsSync(cores),
      "retain each complete prior envelope before another starts",
    );
    const destination = path.join(output, name);
    fs.mkdirSync(destination);
    write(path.join(destination, "invocation.json"), {
      executable: process.execPath,
      argv: [observer, ...args],
      sourceHead: text("git", ["rev-parse", "HEAD"]),
      helperSha256: fileHash(protocol.source.onlyVariantPath),
      sourceDiffSha256: hash(execFileSync("git", ["diff", "--binary", "HEAD"])),
    });
    // Inherit the actual Actions streams: do not replace canonical stdout/stderr
    // relay/backpressure with a faster file sink. GitHub retains the full job log.
    const child = spawn(process.execPath, [observer, ...args], { stdio: "inherit" });
    assert.ok(child.pid);
    const meter = spawn(
      process.execPath,
      [
        path.join(home, "observer-meter.ts"),
        String(child.pid),
        evidence,
        path.join(destination, "observer.jsonl"),
      ],
      { stdio: "inherit" },
    );
    const metered = once(meter, "exit");
    const resourceSampler = spawn(
      process.execPath,
      [
        path.join(home, "resources.ts"),
        String(child.pid),
        path.join(destination, "resources.json"),
      ],
      { stdio: "inherit" },
    );
    const resourced = once(resourceSampler, "exit");
    const [status, signal] = await once(child, "exit");
    const [meterStatus, meterSignal] = await metered;
    const [resourceStatus, resourceSignal] = await resourced;
    if (fs.existsSync(evidence))
      fs.renameSync(evidence, path.join(destination, "canonical-evidence"));
    if (fs.existsSync(cores)) fs.renameSync(cores, path.join(destination, "canonical-cores"));
    write(path.join(destination, "process-outcome.json"), {
      status,
      signal,
      meterStatus,
      meterSignal,
      resourceStatus,
      resourceSignal,
    });
    assert.equal(meterStatus, 0, "observer metering must not silently disappear");
    assert.equal(meterSignal, null);
    assert.equal(resourceStatus, 0);
    assert.equal(resourceSignal, null);
    assert.equal(signal, null, "preserve the original signal outcome");
    const meterSummary = json(path.join(destination, "observer.jsonl.summary.json"));
    assertMeter(meterSummary, child.pid);
    const receipt = json(path.join(destination, "canonical-evidence/outcome.json"));
    assertReceipt(receipt);
    assert.equal(receipt.commandReturnCode, status);
    assertTools();
    const resources = json(path.join(destination, "resources.json"));
    assertResources(resources);
    return { status, receipt, destination };
  }

  async function light(name: string, args: string[]) {
    assertTools();
    assert.deepEqual({ ...process.env }, frozenEnv);
    assert.equal(fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8"), bootId);
    assert.equal(availableParallelism(), 16);
    const destination = path.join(output, name);
    fs.mkdirSync(destination);
    const stdout = fs.openSync(path.join(destination, "stdout"), "wx");
    const stderr = fs.openSync(path.join(destination, "stderr"), "wx");
    write(path.join(destination, "invocation.json"), {
      executable: process.execPath,
      argv: args,
      sourceHead: text("git", ["rev-parse", "HEAD"]),
      helperSha256: fileHash(protocol.source.onlyVariantPath),
      sourceDiffSha256: hash(execFileSync("git", ["diff", "--binary", "HEAD"])),
      observer: "light 50ms tree sampler; no canonical observer",
    });
    const started = performance.now();
    const child = spawn(process.execPath, args, { stdio: ["ignore", stdout, stderr] });
    assert.ok(child.pid);
    const sampler = spawn(
      process.execPath,
      [
        path.join(home, "resources.ts"),
        String(child.pid),
        path.join(destination, "resources.json"),
      ],
      { stdio: "inherit" },
    );
    const sampled = once(sampler, "exit");
    const [status, signal] = await once(child, "exit");
    const milliseconds = performance.now() - started;
    const [resourceStatus, resourceSignal] = await sampled;
    fs.closeSync(stdout);
    fs.closeSync(stderr);
    write(path.join(destination, "process-outcome.json"), {
      status,
      signal,
      milliseconds,
      resourceStatus,
      resourceSignal,
    });
    assert.equal(resourceStatus, 0);
    assert.equal(resourceSignal, null);
    assert.equal(signal, null);
    assertTools();
    return { status, destination, milliseconds };
  }

  const full = await canonical("candidate-full-envelope", ["--ui-conformance"]);
  if (full.status !== 0) {
    write(path.join(output, "held.json"), {
      stage: "candidate-full-envelope",
      status: full.status,
      controlsNotRun: true,
      historicalFailureUnchanged: true,
      rerun: false,
    });
    process.exitCode = full.status ?? 1;
  } else {
    const frozen = freezeBuild(root, output, protocol.source.onlyVariantPath);
    const candidate = fs.readFileSync(protocol.source.onlyVariantPath);
    const original = execFileSync("git", [
      "show",
      `${protocol.source.finalBase}:${protocol.source.onlyVariantPath}`,
    ]);
    assert.equal(hash(original), blocks.helperSha256.original);
    assert.equal(hash(candidate), blocks.helperSha256.candidate);
    const runtime = path.join(
      root,
      "node_modules/@typescript",
      `typescript-${process.platform}-${process.arch}`,
      "lib/tsc",
    );
    assert.equal(fileHash(runtime), protocol.runtime.typescriptSha256);
    const requireNative = createRequire(path.join(native, "package.json"));
    const binding = record(requireNative("./index.js"));
    const identityModule = record(requireNative("./native-binding-identity.js"));
    const identity = call(identityModule, "getBindingIdentity", [binding]);
    assertNativeIdentity(identity);
    assert.equal(identity.token, sha(call(binding, "getNativeBuildToken", []), 32));
    write(path.join(output, "selected-image.json"), {
      source: frozen.source,
      image: frozen.binary,
      identity,
      runtime: { path: runtime, sha256: fileHash(runtime), version: text(runtime, ["--version"]) },
      historicalImageIsDistinct: true,
    });
    const adversarial: unknown[] = [];
    try {
      for (const condition of ["A1", "B"] as const) {
        const selected = condition === "B" ? candidate : original;
        fs.writeFileSync(protocol.source.onlyVariantPath, selected);
        frozen.assertFrozen(selected);
        const packetFile = path.join(output, `adversarial-${condition}.packets.json`);
        const result = await canonical(`adversarial-${condition}`, [
          "--",
          process.execPath,
          path.join(home, "corpus.ts"),
          "--single-probe",
          condition,
          path.join(home, "adversarial.ts"),
          path.join(output, "adversarial-project"),
          packetFile,
        ]);
        frozen.assertFrozen(selected);
        assert.equal(result.status, 0, "retain the original semantic-probe failure");
        const value = json(packetFile);
        assertAdversarial(value);
        adversarial.push(value);
      }
    } finally {
      fs.writeFileSync(protocol.source.onlyVariantPath, candidate);
    }
    assert.deepEqual(
      adversarial[1],
      adversarial[0],
      "all fourteen original mutation/config/runtime packets",
    );
    const analyses: ReturnType<typeof analyzeBlocks>[] = [];
    const packets: import("./validation.ts").Corpus[] = [];
    try {
      for (const cohort of ["light", "canonical"] as const) {
        const trials: Trial[] = [];
        for (const [index, order] of blocks.blocks.entries()) {
          for (const condition of order) {
            const selected = condition === "B" ? candidate : original;
            fs.writeFileSync(protocol.source.onlyVariantPath, selected);
            frozen.assertFrozen(selected);
            assert.equal(fileHash(runtime), protocol.runtime.typescriptSha256);
            const name = `${cohort}-block-${index + 1}-${condition}`;
            console.log(`Starting fixed ${name}; no replacement or retry`);
            const packetFile = path.join(output, `${name}.packets.json`);
            const args = [path.join(home, "corpus.ts"), "--corpus", condition, packetFile];
            const result =
              cohort === "canonical"
                ? await canonical(name, ["--", process.execPath, ...args])
                : await light(name, args);
            frozen.assertFrozen(selected);
            assert.equal(fileHash(runtime), protocol.runtime.typescriptSha256);
            assert.equal(result.status, 0, `${name}: no replacement or retry`);
            const value = json(packetFile);
            assertCorpus(value);
            assert.equal(value.condition, condition);
            assert.equal(value.rows.length, blocks.corpus.sfcFiles);
            assert.equal(value.helperSha256, hash(selected));
            assert.equal(value.cpus, availableParallelism());
            assert.equal(value.shards, Math.min(8, availableParallelism()));
            for (const worker of value.workers) {
              assert.equal(worker.status, 0);
              assert.equal(worker.result.nativeToken, identity.token);
              assert.equal(worker.result.helperSha256, hash(selected));
              assert.equal(
                worker.goBudget,
                condition === "B"
                  ? String(Math.max(1, Math.floor(value.cpus / value.shards)))
                  : null,
              );
            }
            const resources = json(path.join(result.destination, "resources.json"));
            assertResources(resources);
            trials.push({
              block: index + 1,
              condition,
              milliseconds:
                "receipt" in result
                  ? 1000 * (result.receipt.commandFinishedAt - result.receipt.commandStartedAt)
                  : result.milliseconds,
              peakRssKiB: resources.peaks.tree_rss_kib,
            });
            packets.push(value);
            write(path.join(result.destination, "trial.json"), {
              ...trials.at(-1),
              observationWalltimeSeconds:
                "receipt" in result ? result.receipt.observationWalltimeSeconds : null,
              observerFileHash: "receipt" in result ? result.receipt.observerFileHash : null,
            });
          }
        }
        write(path.join(output, `${cohort}-trials.json`), trials);
        assert.equal(trials.length, blocks.fixedPasses);
        const analysis = analyzeBlocks(trials);
        analyses.push(analysis);
        write(path.join(output, `${cohort}-analysis.json`), {
          ...analysis,
          promotionAllowed: false,
          rootReviewRequired: true,
        });
      }
    } finally {
      fs.writeFileSync(protocol.source.onlyVariantPath, candidate);
    }
    assert.equal(
      packets.reduce((sum, value) => sum + value.rows.length, 0),
      2 * blocks.expectedNativePackets,
    );
    const anchor = packets[0]!.rows.map((row) => row.packet);
    for (const value of packets) {
      assert.deepEqual(
        value.rows.map((row) => row.packet),
        anchor,
        "every complete packet field must match",
      );
      assert.ok(
        !value.rows.some((row) =>
          row.packet.diagnostics.some((diagnostic) => diagnostic.rule === "type/corsa-runtime"),
        ),
        "all scheduled runtime failures stay failures",
      );
    }
    frozen.assertFrozen(candidate);
    write(path.join(output, "analysis.json"), {
      cohorts: analyses,
      historicalRawHoldRetained: true,
      performanceHold: analyses.some((analysis) => analysis.performanceHold),
      promotionAllowed: false,
      rootReviewRequired: true,
    });
    assert.equal(analyses.length, 2);
    process.exitCode = analyses.some((analysis) => analysis.performanceHold) ? 1 : 0;
  }
}
