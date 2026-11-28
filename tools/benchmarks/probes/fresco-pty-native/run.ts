import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { observe } from "./observe.ts";
import { command, json, sha } from "./support.ts";
import { labels, scenarios, order, check, compare, type Label, type Checked } from "./protocol.ts";

type Image = { path: string; sha256: string; source: string };
type Images = {
  producer: string;
  source_digests: Record<string, string>;
  observer: Image;
  images: Record<Label, Image>;
  guest_environment: Record<string, string>;
};
const root = process.env.PTY_PROBE_ROOT;
assert.ok(root);
const out = path.join(root, "fresco-pty-evidence");
const manifest = path.join(out, "images.json");
const images = JSON.parse(fs.readFileSync(manifest, "utf8")) as Images;
assert.equal(images.producer, process.env.GITHUB_SHA);
assert.equal(command("git", ["rev-parse", "HEAD"], { cwd: root }).trim(), images.producer);
assert.equal(
  command("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: root }).trim(),
  "",
);
assert.equal(sha(import.meta.filename), images.source_digests["run.ts"]);
assert.equal(
  sha(path.join(import.meta.dirname, "protocol.ts")),
  images.source_digests["protocol.ts"],
);
for (const file of ["observe.ts", "fixture.ts", "policy.ts"])
  assert.equal(sha(path.join(import.meta.dirname, file)), images.source_digests[file]);
assert.equal(sha(images.observer.path), images.observer.sha256);
assert.equal(images.observer.source, process.env.PTY_PROBE_BASE_SHA);
for (const label of labels) {
  assert.equal(
    images.images[label].source,
    process.env[label.startsWith("base") ? "PTY_PROBE_BASE_SHA" : "PTY_PROBE_HEAD_SHA"],
  );
  assert.equal(sha(images.images[label].path), images.images[label].sha256);
}
for (const side of ["base", "head"] as const)
  assert.equal(images.images[side].sha256, images.images[`${side}-twin`].sha256);
assert.equal(images.guest_environment.VIZE_INSTRUCTION_COUNTS, undefined);
const native = path.join(out, "native");
assert.ok(!fs.existsSync(native));
fs.mkdirSync(native);
fs.copyFileSync(manifest, path.join(native, "images.json"));
const invocation = path.join(native, "guest-probe");
const records: unknown[] = [];
const comparisons: Record<string, ReturnType<typeof compare>> = {};
const hashes: Record<string, string> = {};
let current:
  | {
      directory: string;
      launch: unknown;
      observer_stdout?: string;
      observer_stderr?: string;
      observer_result?: unknown;
    }
  | undefined;
try {
  for (const scenario of scenarios) {
    const directory = path.join(native, scenario);
    fs.mkdirSync(directory);
    const schedule = [
      ...labels.flatMap((label) => Array.from({ length: 4 }, () => ({ label, warmup: true }))),
      ...order.map((label) => ({ label, warmup: false })),
    ];
    const timed: Array<{ label: Label; metrics: Checked["metrics"] }> = [];
    for (const [index, row] of schedule.entries()) {
      const image = images.images[row.label];
      assert.equal(sha(image.path), image.sha256);
      fs.copyFileSync(image.path, invocation);
      fs.chmodSync(invocation, 0o755);
      assert.equal(sha(invocation), image.sha256);
      const launch = {
        binary: invocation,
        binary_sha256: image.sha256,
        source_sha: image.source,
        producer: images.producer,
        label: row.label,
        index,
        warmup: row.warmup,
        scenario,
        environment: images.guest_environment,
      };
      const config = path.join(
        directory,
        `${index.toString().padStart(2, "0")}-${row.label}-launch.json`,
      );
      json(config, launch);
      const observation = path.join(directory, `${index.toString().padStart(2, "0")}-${row.label}`);
      current = { directory: observation, launch };
      const wall = process.hrtime.bigint();
      const cpu = process.cpuUsage();
      const child = await observe(images.observer.path, config, observation);
      const controllerWallNs = Number(process.hrtime.bigint() - wall);
      const controllerCpu = process.cpuUsage(cpu);
      current.observer_stdout = child.stdout ?? "";
      current.observer_stderr = child.stderr ?? "";
      current.observer_result = child;
      fs.writeFileSync(`${observation}-observer-stdout.txt`, child.stdout ?? "");
      fs.writeFileSync(`${observation}-observer-stderr.txt`, child.stderr ?? "");
      assert.equal(child.error, null);
      assert.equal(child.outer_cancelled, false);
      assert.equal(child.containment_kill, false);
      assert.equal(child.signal, null);
      assert.equal(child.status, 0, child.stderr);
      const raw: unknown = JSON.parse(child.stdout.trim());
      assert.deepEqual(
        raw,
        JSON.parse(fs.readFileSync(path.join(observation, "observation.json"), "utf8")),
      );
      const transcript = fs.readFileSync(path.join(observation, "pty-transcript.bin"));
      const stderr = fs.readFileSync(path.join(observation, "stderr.txt"));
      const checked = check(raw, launch, scenario, stderr.toString("utf8"), transcript);
      checked.metrics.controller_wall_ns = controllerWallNs;
      checked.metrics.controller_cpu_user_us = controllerCpu.user;
      checked.metrics.controller_cpu_system_us = controllerCpu.system;
      assert.equal(sha(path.join(observation, "pty-transcript.bin")), checked.raw.pty_sha256);
      assert.equal(sha(path.join(observation, "stderr.txt")), checked.raw.stderr_sha256);
      hashes[scenario] ??= sha(path.join(observation, "pty-transcript.bin"));
      assert.equal(
        checked.raw.pty_sha256,
        hashes[scenario],
        "complete presentation transcript differs across images/controls",
      );
      records.push({
        ...row,
        index,
        scenario,
        image,
        observer_image_sha256: images.observer.sha256,
        raw: checked.raw,
        phases: checked.phases,
        metrics: checked.metrics,
        controller_wall_ns: controllerWallNs,
        controller_cpu_user_us: controllerCpu.user,
        controller_cpu_system_us: controllerCpu.system,
      });
      if (!row.warmup) timed.push({ label: row.label, metrics: checked.metrics });
      json(path.join(native, "records.json"), records);
    }
    comparisons[scenario] = compare(timed);
  }
  const hold = Object.values(comparisons).some((scenario) =>
    Object.values(scenario).some(
      (metric) => metric.reproducible_regression || metric.control_instability,
    ),
  );
  json(path.join(native, "report.json"), {
    images,
    records,
    comparisons,
    state: hold ? "HOLD" : "review-required",
    policy:
      "all32, all8AB/AA/BBpairs; HOLD positive median and >=7/8positiveAB; independently HOLD reproducible AA instability; retained live-storage deltas require explicit review",
    scope:
      "actual native Fresco public API; no CLI/NAPI claim; child/tree cold maximum RSS, live heap and heap peak are separate; first-install/default short-path sensitivity remains visible; all original gates still required",
  });
  if (hold) process.exitCode = 1;
} catch (error) {
  const currentRaw =
    current && fs.existsSync(path.join(current.directory, "observation.json"))
      ? (JSON.parse(
          fs.readFileSync(path.join(current.directory, "observation.json"), "utf8"),
        ) as unknown)
      : undefined;
  json(path.join(native, "failure.json"), {
    images,
    records,
    comparisons,
    current,
    current_raw: currentRaw,
    error: error instanceof Error ? error.message : String(error),
  });
  throw error;
}
