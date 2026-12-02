import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  assertCleanRepository,
  revision,
  sha256,
  writeJson,
} from "./real-project-observation-rss.ts";
import { decode } from "./control-process.ts";

export const variants = {
  base: "bdc545dd554a861e347f774ca4967e997b625c8f",
  candidate: "3c89522932170ce76223586d4e1b6065e91c3581",
} as const;
const trees = {
  base: "74bf3ede19353ac30c1a756bd60b11b7bd961b22",
  candidate: "5514aaef8131265ffaff1e37d10550633d10659b",
} as const;
const probe = "crates/vize_canon/src/corsa_bridge/vue_dependencies_alias/context/routes/profile.rs";
export const probeSha256 = "41e48c0877472164cf28da73f98c90b3ebada16924670e4e96640ba26daddb0e";
const locks = [
  ["Cargo.lock", "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941"],
  [
    "crates/vize_incremental/providers/graph/Cargo.lock",
    "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
  ],
  ["editors/zed/Cargo.lock", "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726"],
  [
    "tests/external-consumers/armature-tokenizer/baseline/Cargo.lock",
    "b08b8629d9f0c7cac572624e431cd3a5b2d4f7c861320fbff00191da6f90248f",
  ],
  [
    "tests/formal/creusot/Cargo.lock",
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
  ],
] as const;
export type Variant = keyof typeof variants;
export interface Frozen {
  variant: Variant;
  source: string;
  tree: string;
  binary: string;
  sha256: string;
  probeSha256: string;
  target: string;
}
export function required(name: string): string {
  const value = process.env[name];
  assert.ok(value, name);
  return path.resolve(value);
}
export function object(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function source(variant: Variant) {
  const repository = required("VIZE_ROUTE_SOURCE");
  assertCleanRepository(repository);
  assert.equal(revision(repository), variants[variant]);
  assert.equal(
    execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: repository, encoding: "utf8" }).trim(),
    trees[variant],
  );
  assert.equal(sha256(path.join(repository, probe)), probeSha256);
  for (const [file, expected] of locks)
    assert.equal(sha256(path.join(repository, file)), expected, file);
  return { repository, revision: variants[variant], tree: trees[variant], probeSha256, locks };
}
function targetPath(variant: Variant): string {
  const target = path.join(required("VIZE_ROUTE_TARGET_ROOT"), variant);
  assert.equal(required("CARGO_TARGET_DIR"), target);
  return target;
}
export function initializeTarget(variant: Variant): void {
  const identity = source(variant);
  const root = required("VIZE_ROUTE_TARGET_ROOT");
  if (!fs.existsSync(root)) fs.mkdirSync(root);
  const target = targetPath(variant);
  fs.mkdirSync(target); // Existing, mounted or reused targets are rejected.
  assert.deepEqual(fs.readdirSync(target), []);
  const stat = fs.statSync(target);
  const destination = path.join(required("VIZE_ROUTE_FROZEN"), variant);
  fs.mkdirSync(destination, { recursive: true });
  writeJson(path.join(destination, "empty-target.json"), {
    ...identity,
    target: fs.realpathSync(target),
    device: stat.dev,
    inode: stat.ino,
    empty: true,
  });
}
export function frozen(file: string, variant: Variant): Frozen {
  const row = object(JSON.parse(decode(fs.readFileSync(file))) as unknown);
  assert.equal(row.variant, variant);
  assert.equal(row.source, variants[variant]);
  assert.equal(row.tree, trees[variant]);
  assert.equal(row.probeSha256, probeSha256);
  assert.equal(row.fresh, false);
  assert.deepEqual(row.locks, locks);
  assert.ok(typeof row.binary === "string" && path.isAbsolute(row.binary));
  assert.ok(typeof row.target === "string" && path.isAbsolute(row.target));
  assert.equal(row.sha256, sha256(row.binary));
  return row as unknown as Frozen;
}
export function freeze(variant: Variant): void {
  const identity = source(variant);
  const target = fs.realpathSync(targetPath(variant));
  const destination = path.join(required("VIZE_ROUTE_FROZEN"), variant);
  const empty = object(
    JSON.parse(decode(fs.readFileSync(path.join(destination, "empty-target.json")))) as unknown,
  );
  assert.equal(empty.empty, true);
  assert.equal(empty.repository, identity.repository);
  assert.equal(empty.revision, identity.revision);
  assert.equal(empty.tree, identity.tree);
  assert.equal(empty.target, target);
  const stat = fs.statSync(target);
  assert.equal(stat.dev, empty.device);
  assert.equal(stat.ino, empty.inode);
  const messagesPath = required("VIZE_ROUTE_BUILD_MESSAGES");
  const messages = decode(fs.readFileSync(messagesPath)).trim().split("\n");
  const artifacts: Record<string, unknown>[] = [];
  for (const line of messages) {
    const value = object(JSON.parse(line) as unknown);
    if (value.reason !== "compiler-artifact" || typeof value.executable !== "string") continue;
    const compiledTarget = object(value.target);
    if (compiledTarget.name === "vize_canon") artifacts.push(value);
  }
  assert.equal(artifacts.length, 1, "one actual vize_canon libtest artifact required");
  const artifact = artifacts[0];
  assert.ok(artifact !== undefined);
  const compiledTarget = object(artifact.target);
  const profile = object(artifact.profile);
  assert.equal(
    artifact.fresh,
    false,
    "libtest must be newly compiled in its independent empty target",
  );
  assert.deepEqual(compiledTarget.kind, ["lib"]);
  assert.equal(profile.test, true);
  assert.equal(profile.opt_level, "0", "unchanged ci profile inherits dev");
  assert.equal(profile.debug_assertions, true);
  assert.equal(profile.overflow_checks, true);
  const original = artifact.executable;
  assert.ok(typeof original === "string" && path.isAbsolute(original));
  assert.ok(fs.realpathSync(original).startsWith(target + path.sep));
  assert.equal(fs.readFileSync(original).subarray(0, 4).toString("hex"), "7f454c46");
  const binary = path.join(destination, "route-profile");
  fs.copyFileSync(original, binary, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(binary, 0o755);
  assert.equal(sha256(original), sha256(binary));
  writeJson(path.join(destination, "receipt.json"), {
    variant,
    source: identity.revision,
    tree: identity.tree,
    repository: identity.repository,
    binary,
    sha256: sha256(binary),
    probeSha256,
    locks,
    target,
    fresh: artifact.fresh,
    profile,
    compiledTarget,
    original,
    buildMessagesSha256: sha256(messagesPath),
    emptyTarget: empty,
    mode: "0755",
    compilation:
      "cargo test --locked --profile ci -p vize_canon --lib --no-run --message-format=json",
  });
}
