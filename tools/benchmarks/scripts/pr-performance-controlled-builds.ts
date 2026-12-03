/** Three prospective normal builds; clock/path controls are NEW producer inputs. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  buildPrPerformanceBinary,
  verifyPrPerformanceBuildReceipt,
} from "./pr-performance-build.ts";
import { bytesHash, elfImage } from "./pr-performance-image-elf.ts";

export const CONTROL_BASE = "ec062b5343ba8ce917b3c621124f6516ae05a0cb";
export const CONTROL_HEAD = "e88637f704a2d23572437db166c4cbb4a6690016";
export const CONTROL_EPOCH = "1796311800";
export const CONTROL_ROLES = ["base", "control", "head"] as const;
export interface ControlledPins {
  base: string;
  head: string;
  baseTree: string;
  headTree: string;
  epoch: string;
  date: string;
  time: string;
}
export const CONTROL_INPUTS: ControlledPins = {
  base: CONTROL_BASE,
  head: CONTROL_HEAD,
  baseTree: "a7e0b7a399d5a09a0af354ac6f5a958b99b2f391",
  headTree: "d66bb9690495f31dbef36c2cd8e0924f659de7ac",
  epoch: CONTROL_EPOCH,
  date: "Dec  3 2026",
  time: "15:30:00",
};
const revision = (role: string, pins: ControlledPins) => (role === "head" ? pins.head : pins.base);
export const object = (v: unknown): Record<string, unknown> => {
  assert.ok(v && typeof v === "object" && !Array.isArray(v));
  return v as Record<string, unknown>;
};
const array = (v: unknown): unknown[] => {
  assert.ok(Array.isArray(v));
  return v;
};
const required = (name: string) => {
  const value = process.env[name];
  assert.ok(value);
  return value;
};
const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const save = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

function entry(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}
function directory(path: string) {
  const stat = lstatSync(path, { bigint: true });
  assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
  return { dev: String(stat.dev), ino: String(stat.ino), real: realpathSync(path) };
}
export function retainTargetEpoch(path: string, retained: string) {
  assert.equal(dirname(path), dirname(retained));
  assert.equal(entry(retained), false);
  const before = directory(path);
  renameSync(path, retained);
  const after = directory(retained);
  assert.equal(after.dev, before.dev);
  assert.equal(after.ino, before.ino);
  assert.equal(entry(path), false);
  return { lexicalPath: path, retainedPath: retained, before, after };
}
export function controlledPins(
  base: string | undefined,
  head: string | undefined,
  pins: ControlledPins = CONTROL_INPUTS,
) {
  assert.equal(base, pins.base, "controlled source pins before any producer");
  assert.equal(head, pins.head, "controlled source pins before any producer");
}
function paths() {
  return {
    workspace: resolve(required("GITHUB_WORKSPACE")),
    source: resolve(required("GITHUB_WORKSPACE"), "base"),
    target: resolve(required("RUNNER_TEMP"), "pr-performance-controlled-target"),
    build: resolve(required("GITHUB_WORKSPACE"), "performance-observation/build"),
  };
}
export function buildControlledImages(
  pins: ControlledPins = CONTROL_INPUTS,
  deadlineEpochMs?: number,
) {
  controlledPins(process.env.BASE_SHA, process.env.HEAD_SHA, pins);
  const p = paths();
  mkdirSync(p.build, { recursive: true });
  assert.equal(
    entry(join(p.build, "three-build-plan.json")),
    false,
    "refuse to overwrite an earlier control",
  );
  assert.equal(entry(p.target), false);
  for (const role of CONTROL_ROLES) assert.equal(entry(p.target + "-retained-" + role), false);
  const plan = {
    schema: 1,
    sources: { A1: pins.base, A2: pins.base, B: pins.head },
    producerInputs: {
      sourceLexicalPath: p.source,
      targetLexicalPath: p.target,
      newSourceDateEpoch: pins.epoch,
      originalSourceDateEpoch: process.env.SOURCE_DATE_EPOCH ?? null,
      documentation: "https://gcc.gnu.org/onlinedocs/gcc/Environment-Variables.html",
      noPathRemap: true,
    },
    newTimingDraws: 0,
    rows: [] as unknown[],
    failures: [] as string[],
    commands: [] as unknown[],
    outcome: "started",
  };
  const persist = () => save(join(p.build, "three-build-plan.json"), plan);
  const git = (root: string, args: string[]) => {
    const index = plan.commands.length;
    const result = spawnSync("git", ["-C", root, ...args], {
      timeout: 30_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    writeFileSync(join(p.build, `git-${index}.stdout`), result.stdout ?? Buffer.alloc(0));
    writeFileSync(join(p.build, `git-${index}.stderr`), result.stderr ?? Buffer.alloc(0));
    plan.commands.push({
      root,
      args,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
    });
    persist();
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0);
    return result.stdout.toString().trim();
  };
  persist();
  try {
    assert.equal(git(p.source, ["rev-parse", "HEAD"]), pins.base);
    assert.equal(git(join(p.workspace, "head"), ["rev-parse", "HEAD"]), pins.head);
    assert.equal(git(p.source, ["show", "-s", "--format=%ct", pins.base]), pins.epoch);
    assert.equal(git(p.source, ["status", "--porcelain", "--untracked-files=all"]), "");
    git(p.source, ["fetch", "--no-tags", join(p.workspace, "head/.git"), pins.head]);
    process.env.SOURCE_DATE_EPOCH = pins.epoch;
    for (const role of CONTROL_ROLES) {
      git(p.source, ["checkout", "--detach", revision(role, pins)]);
      assert.equal(git(p.source, ["rev-parse", "HEAD"]), revision(role, pins));
      assert.equal(git(p.source, ["status", "--porcelain", "--untracked-files=all"]), "");
      assert.equal(realpathSync(p.source), p.source);
      assert.equal(entry(p.target), false);
      const row: Record<string, unknown> = {
        role,
        sourceSha: revision(role, pins),
        sourceRealPath: realpathSync(p.source),
        freshTargetBefore: true,
        startedAt: new Date().toISOString(),
      };
      plan.rows.push(row);
      persist();
      const roleFailures: string[] = [];
      try {
        row.receipt = buildPrPerformanceBinary({
          sourceRoot: p.source,
          targetDir: p.target,
          binary: join(p.build, role + ".json.binary/vize"),
          receipt: join(p.build, role + ".json"),
          role,
          ...(deadlineEpochMs === undefined ? {} : { deadlineEpochMs: deadlineEpochMs - 60_000 }),
        });
      } catch (error: unknown) {
        row.buildFailure = String(error);
        roleFailures.push("build: " + String(error));
      } finally {
        try {
          if (entry(p.target))
            row.epoch = retainTargetEpoch(p.target, p.target + "-retained-" + role);
        } catch (error: unknown) {
          row.retentionFailure = String(error);
          roleFailures.push("target retention: " + String(error));
        }
        row.finishedAt = new Date().toISOString();
        persist();
      }
      assert.deepEqual(
        roleFailures,
        [],
        "role failed; original build and retention errors are retained separately",
      );
    }
    plan.outcome = "three normal artifacts retained; validation pending";
  } catch (error: unknown) {
    plan.failures.push(String(error));
    plan.outcome = "failed";
  } finally {
    try {
      git(p.source, ["checkout", "--detach", pins.base]);
      assert.equal(git(p.source, ["status", "--porcelain", "--untracked-files=all"]), "");
    } catch (error: unknown) {
      plan.failures.push("source restoration: " + String(error));
      plan.outcome = "failed";
    }
    persist();
  }
  assert.deepEqual(
    plan.failures,
    [],
    "control producer failed; complete raw evidence remains retained",
  );
}

export function bakedAllocatorStamp(payload: Buffer, pins: ControlledPins = CONTROL_INPUTS) {
  const date = Buffer.from(pins.date + "\0"),
    time = Buffer.from(pins.time + "\0");
  const offsets = (needle: Buffer) => {
    const found: number[] = [];
    for (let at = payload.indexOf(needle); at >= 0; at = payload.indexOf(needle, at + 1))
      found.push(at);
    return found;
  };
  const dateOffsets = offsets(date),
    timeOffsets = offsets(time);
  assert.equal(dateOffsets.length, 1, "expected unique epoch-derived allocator date");
  assert.equal(timeOffsets.length, 1, "expected unique epoch-derived allocator time");
  return {
    epoch: pins.epoch,
    date: pins.date,
    time: pins.time,
    dateOffsets,
    timeOffsets,
    scope:
      "static baked literals bound to the exact locked allocator source and actual normal Cargo artifacts; no runtime invocation",
  };
}

export function validateControlledImages(pins: ControlledPins = CONTROL_INPUTS) {
  const p = paths(),
    plan = object(json(join(p.build, "three-build-plan.json")));
  assert.equal(object(plan.producerInputs).newSourceDateEpoch, pins.epoch);
  assert.deepEqual(plan.failures, []);
  const rows = array(plan.rows).map(object);
  assert.equal(rows.length, 3);
  const epochs = new Set<string>();
  let signature: unknown;
  return CONTROL_ROLES.map((role, index) => {
    const row = rows[index]!;
    assert.equal(row.role, role);
    assert.equal(row.sourceSha, revision(role, pins));
    assert.equal(row.freshTargetBefore, true);
    const epoch = object(row.epoch),
      before = object(epoch.before),
      after = object(epoch.after);
    assert.equal(epoch.lexicalPath, p.target);
    assert.equal(epoch.retainedPath, p.target + "-retained-" + role);
    assert.equal(before.real, p.target);
    assert.equal(after.real, epoch.retainedPath);
    assert.equal(before.dev, after.dev);
    assert.equal(before.ino, after.ino);
    assert.equal(row.sourceRealPath, p.source);
    const key = String(before.dev) + ":" + String(before.ino);
    assert.equal(epochs.has(key), false);
    epochs.add(key);
    const live = directory(String(epoch.retainedPath));
    assert.equal(live.dev, before.dev);
    assert.equal(live.ino, before.ino);
    const receipt = object(
      verifyPrPerformanceBuildReceipt(join(p.build, role + ".json"), {
        role,
        sourceSha: revision(role, pins),
      }),
    );
    assert.equal(receipt.treeSha, role === "head" ? pins.headTree : pins.baseTree);
    assert.equal(receipt.sourceRoot, p.source);
    assert.equal(receipt.targetDir, p.target);
    assert.equal(object(receipt.compilerEnvironment).SOURCE_DATE_EPOCH, pins.epoch);
    const artifact = object(receipt.cargoArtifact);
    assert.equal(artifact.executable, join(p.target, "ci-opt/vize"));
    assert.equal(artifact.packageId, "path+file://" + p.source + "/crates/vize#0.474.0");
    assert.deepEqual(artifact.features, ["default", "glyph", "maestro"]);
    const current = {
      cargo: receipt.cargo,
      rustc: receipt.rustc,
      environment: receipt.compilerEnvironment,
      profile: receipt.profile,
      manifests: receipt.manifests,
      features: artifact.features,
    };
    if (index === 0) signature = current;
    else
      assert.ok(
        isDeepStrictEqual(signature, current),
        "normal compiler recipe/profile/environment must match",
      );
    const binary = join(p.build, role + ".json.binary/vize");
    assert.equal(receipt.binary, binary);
    assert.equal(object(receipt.retainedBinary).path, binary);
    const bytes = readFileSync(binary);
    assert.equal(bytesHash(bytes), receipt.binarySha256);
    assert.equal(bytes.length, receipt.binaryBytes);
    const retained = readFileSync(join(String(epoch.retainedPath), "ci-opt/vize"));
    assert.equal(bytesHash(retained), receipt.binarySha256);
    const cargo = readFileSync(join(p.build, role + ".json.stdout.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => object(jsonLine(line)));
    const maestro = cargo.filter(
      (r) => r.reason === "compiler-artifact" && object(r.target).name === "vize_maestro",
    );
    assert.equal(maestro.length, 1);
    assert.equal(
      maestro[0]!.package_id,
      "path+file://" + p.source + "/crates/vize_maestro#0.474.0",
    );
    assert.deepEqual(maestro[0]!.features, ["default", "glyph", "native", "retained-program"]);
    assert.equal(object(maestro[0]!.profile).test, false);
    assert.equal(maestro[0]!.fresh, false);
    const allocator = cargo.filter(
      (r) => r.reason === "compiler-artifact" && object(r.target).name === "libmimalloc_sys",
    );
    assert.equal(allocator.length, 1);
    assert.deepEqual(allocator[0]!.features, []);
    assert.equal(
      allocator[0]!.package_id,
      "registry+https://github.com/rust-lang/crates.io-index#libmimalloc-sys@0.1.49",
    );
    assert.equal(object(allocator[0]!.profile).test, false);
    assert.equal(allocator[0]!.fresh, false);
    const image = elfImage(bytes),
      rodata = image.sections.find((s) => s.name === ".rodata");
    assert.ok(rodata);
    const stamp = bakedAllocatorStamp(
      bytes.subarray(rodata.offset, rodata.offset + rodata.size),
      pins,
    );
    return {
      role,
      receipt,
      epoch,
      maestro: maestro[0],
      allocator: allocator[0],
      stamp,
      bytes,
      image,
    };
  });
}
const jsonLine = (text: string): unknown => JSON.parse(text);
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv[2] === "build") buildControlledImages();
    else {
      assert.equal(process.argv[2], "validate");
      const result = validateControlledImages();
      save(
        join(paths().build, "three-build-validation.json"),
        result.map(({ bytes, image, ...row }) => ({
          ...row,
          binaryBytes: bytes.length,
          binarySha256: image.sha256,
        })),
      );
    }
  } catch (error: unknown) {
    console.error(String(error));
    process.exitCode = 1;
  }
}
