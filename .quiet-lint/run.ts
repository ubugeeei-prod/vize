/** One controlled lint1T campaign; all product/cache/env helpers are inherited. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildControlledImages,
  validateControlledImages,
  object,
} from "../tools/benchmarks/scripts/pr-performance-controlled-builds.ts";
import type { ControlledPins } from "../tools/benchmarks/scripts/pr-performance-controlled-builds.ts";
import {
  corpusInventory,
  observationEnvironment,
  runObservation,
  sha256,
  writeJson,
  invocationSucceeded,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { makeTasks } from "../tools/benchmarks/scripts/compare-pr-lanes.ts";
import { ratio, decide } from "./statistics.ts";
import type { Ratio } from "./statistics.ts";
export type Role = "base" | "control" | "head";
export const PLAN_SHA256 = "ea3486c41ecd050f8315c7ff1377a6f12d11efbd4d73e9027bfa4e4ecfb6cde2";
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const planBytes = readFileSync(new URL("./plan.json", import.meta.url));
assert.equal(hash(planBytes), PLAN_SHA256, "closed prospective plan changed");
export const plan = JSON.parse(planBytes.toString("utf8")) as {
  corpusSha256: string;
  base: string;
  head: string;
  baseTree: string;
  headTree: string;
  epoch: string;
  date: string;
  time: string;
  warmups: Role[][];
  blocks: Role[][];
  rss: Role[][];
  normalizedStdoutSha256: string;
  status: number;
  timeoutMs: number;
  calls: { total: number };
};
export const pins: ControlledPins = {
  base: plan.base,
  head: plan.head,
  baseTree: plan.baseTree,
  headTree: plan.headTree,
  epoch: plan.epoch,
  date: plan.date,
  time: plan.time,
};
export function normalizeLintOutput(text: string): string {
  const matches = [
    ...text.matchAll(/^Linted 1004 files in [0-9]+(?:\.[0-9]+)?(?:ns|µs|ms|s)\n/gmu),
  ];
  assert.equal(matches.length, 1, "exactly one authored summary duration");
  assert.ok(text.endsWith(matches[0]![0]), "summary must be final");
  return text.replace(matches[0]![0], "Linted 1004 files in <duration>\n");
}
export function requireSameSourceImages(a: Buffer, b: Buffer): void {
  assert.ok(a.length > 0 && b.length > 0);
  assert.ok(a.equals(b), "A1/A2 whole-image mismatch; no product calls admitted");
}
function required(name: string): string {
  const value = process.env[name];
  assert.ok(value, name);
  return value;
}
function workDeadline(): number {
  const n = Number(required("QUIET_LINT_WORK_DEADLINE_MS"));
  assert.ok(Number.isSafeInteger(n) && n > Date.now(), "shared observer work endpoint");
  return n;
}
export function measureControlledLint() {
  const deadline = workDeadline(),
    out = resolve(required("GITHUB_WORKSPACE"), "performance-observation/controlled-lint");
  mkdirSync(out, { recursive: false });
  copyFileSync(new URL("./plan.json", import.meta.url), join(out, "plan.json"));
  copyFileSync(
    new URL("./output-authority.json", import.meta.url),
    join(out, "output-authority.json"),
  );
  const rows: Record<string, unknown>[] = [],
    failures: string[] = [];
  let decision: ReturnType<typeof decide> | null = null;
  let imageGate: unknown = null;
  let corpus: ReturnType<typeof corpusInventory> | null = null;
  const persist = () => {
    writeJson(join(out, "report.json"), {
      schema: 1,
      source: { A1: pins.base, A2: pins.base, B: pins.head },
      planSha256: PLAN_SHA256,
      imageGate,
      corpus,
      rows,
      failures,
      decision,
      qualified: failures.length === 0 && decision?.status === "PASS",
      historicalEvidencePooled: false,
      allThreeImageQualification: false,
      terminalCommandExitRequired: true,
    });
    writeFileSync(
      join(out, "summary.md"),
      "## Controlled lint A/A + A/B\n\n" +
        "Source pair " +
        pins.base +
        " -> " +
        pins.head +
        ".\n\n" +
        "Rows retained: " +
        rows.length +
        " / 114. Failures: " +
        failures.length +
        ".\n\n" +
        "Decision: " +
        JSON.stringify(decision) +
        "\n\nConservative >=95% marginal median intervals; independent-pair model required, no joint-coverage claim. A1 shared within each block; no offsets or historical pooling. B image differences are not an all-three image equivalence. Old +13.99% and411 remain retained.\n",
    );
  };
  try {
    const images = validateControlledImages(pins),
      byRole = { base: images[0]!, control: images[1]!, head: images[2]! };
    imageGate = {
      sameSourceAA: byRole.base.bytes.equals(byRole.control.bytes),
      ABwholeEqual: byRole.base.bytes.equals(byRole.head.bytes),
      scope:
        "A/A whole equality only; B is a genuine source change, not an all-three image equivalence claim",
      images: images.map(({ bytes, image, ...row }) => ({
        ...row,
        binaryBytes: bytes.length,
        binarySha256: image.sha256,
      })),
    };
    persist();
    requireSameSourceImages(byRole.base.bytes, byRole.control.bytes);
    const input = resolve(required("OBSERVATION_INPUT"));
    corpus = corpusInventory(input);
    assert.equal(corpus.sfcFiles.length, 1000);
    assert.equal(corpus.files.length, 1005);
    assert.equal(corpus.sha256, plan.corpusSha256, "full prior corpus inventory differs");
    const tasks = makeTasks(input, "lint");
    assert.equal(tasks.length, 1);
    assert.deepEqual(tasks[0]!.args, ["lint", ".", "--quiet"]);
    assert.equal(tasks[0]!.id, "lint");
    const env = observationEnvironment(1),
      roots = new Set<string>(),
      ids = new Set<string>();
    const invoke = (role: Role, phase: string, index: number, memory = false) => {
      assert.ok(
        deadline - Date.now() > plan.timeoutMs + 5000,
        "insufficient fixed work budget; no launch",
      );
      const id = phase + "-" + index + "-" + role;
      assert.ok(!ids.has(id));
      ids.add(id);
      const binary = String(byRole[role].receipt.binary);
      const r = runObservation({
        executable: binary,
        args: tasks[0]!.args,
        cwd: input,
        env,
        rawDir: join(out, "raw", id),
        timeoutMs: plan.timeoutMs,
        memory,
      });
      rows.push({ role, phase, index, ...r.receipt });
      persist();
      assert.ok(invocationSucceeded(r, true));
      assert.equal(r.receipt.status, plan.status);
      assert.equal(r.stderr, "");
      assert.equal(
        hash(normalizeLintOutput(r.stdout)),
        plan.normalizedStdoutSha256,
        "complete stdout differs from prior authenticated output",
      );
      const cache = object(r.receipt.cache);
      assert.equal(cache.emptyBefore, true);
      assert.ok(typeof cache.root === "string" && !roots.has(cache.root));
      roots.add(cache.root);
      assert.ok(Date.now() < deadline, "work endpoint crossed");
      return r.receipt;
    };
    for (const [i, order] of plan.warmups.entries())
      for (const role of order) invoke(role, "warmup", i);
    const aa: Ratio[] = [],
      ab: Ratio[] = [],
      rss: Ratio[] = [];
    for (const [i, order] of plan.blocks.entries()) {
      const elapsed = {} as Record<Role, number>;
      for (const role of order) {
        const r = invoke(role, "wall", i);
        assert.ok(r.wallMs !== null && Number.isFinite(r.wallMs) && r.wallMs > 0);
        elapsed[role] = Math.round(r.wallMs * 1_000_000);
      }
      aa.push(ratio(elapsed.control, elapsed.base));
      ab.push(ratio(elapsed.head, elapsed.base));
    }
    for (const [i, order] of plan.rss.entries()) {
      const memory = {} as Record<Role, number>;
      for (const role of order) {
        const r = invoke(role, "rss", i, true);
        assert.ok(
          r.maxRssBytes !== null && Number.isSafeInteger(r.maxRssBytes) && r.maxRssBytes > 0,
        );
        memory[role] = r.maxRssBytes;
      }
      rss.push(ratio(memory.head, memory.base));
    }
    assert.equal(rows.length, plan.calls.total);
    assert.equal(roots.size, plan.calls.total);
    assert.equal(corpusInventory(input).sha256, corpus.sha256);
    for (const image of images)
      assert.equal(sha256(String(image.receipt.binary)), image.receipt.binarySha256);
    assert.ok(Date.now() < deadline, "work endpoint crossed before decision");
    decision = decide(aa, ab, rss);
    if (decision.status !== "PASS") failures.push("preregistered-lint-decision-HOLD");
  } catch (error: unknown) {
    failures.push(String(error));
  } finally {
    persist();
  }
  assert.ok(Date.now() < deadline, "work endpoint crossed after report; terminal exit required");
  assert.deepEqual(failures, [], "controlled lint campaign HOLD; no retries or sample extension");
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv[2] === "build") buildControlledImages(pins, workDeadline());
    else if (process.argv[2] === "validate") {
      const images = validateControlledImages(pins);
      writeJson(
        resolve(
          required("GITHUB_WORKSPACE"),
          "performance-observation/build/quiet-lint-image-gate.json",
        ),
        {
          sameSourceAA: images[0]!.bytes.equals(images[1]!.bytes),
          ABwholeEqual: images[0]!.bytes.equals(images[2]!.bytes),
          allThreeImageQualification: false,
          binaries: images.map(({ bytes, image, ...row }) => ({
            ...row,
            binaryBytes: bytes.length,
            binarySha256: image.sha256,
          })),
        },
      );
      requireSameSourceImages(images[0]!.bytes, images[1]!.bytes);
    } else {
      assert.equal(process.argv[2], "measure");
      measureControlledLint();
    }
  } catch (error: unknown) {
    console.error(String(error));
    process.exitCode = 1;
  }
}
