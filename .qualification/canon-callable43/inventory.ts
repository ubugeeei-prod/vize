import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { identity, type Binary, type Spec } from "./plan.ts";

// Only the SDK target is absent from the product's existing selectBinary inventory.
export function selectSdk(raw: string, root: string, spec: Spec): Binary {
  const packageRoot = fs.realpathSync(path.join(root, "crates", spec.package));
  const targetRoot = fs.realpathSync(path.join(root, "target/ci"));
  const found = new Map<string, unknown>();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const item = JSON.parse(line) as Record<string, unknown>;
    assert(item && typeof item === "object" && !Array.isArray(item));
    if (item.reason !== "compiler-artifact" || typeof item.executable !== "string") continue;
    const target = item.target as Record<string, unknown>,
      profile = item.profile as Record<string, unknown>;
    assert(target && profile);
    if (target.name !== spec.target || profile.test !== true) continue;
    assert.deepEqual(target.kind, ["test"]);
    assert.equal(fs.realpathSync(String(item.manifest_path)), path.join(packageRoot, "Cargo.toml"));
    assert.equal(fs.realpathSync(String(target.src_path)), path.join(packageRoot, spec.source));
    assert(typeof item.package_id === "string" && item.package_id.startsWith("path+file:"));
    assert.equal(fs.realpathSync(fileURLToPath(new URL(item.package_id.slice(5)))), packageRoot);
    const binary = fs.realpathSync(item.executable),
      relative = path.relative(targetRoot, binary);
    assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
    assert(fs.statSync(binary).isFile() && (fs.statSync(binary).mode & 0o111) !== 0);
    assert.match(path.basename(binary), new RegExp(`^${spec.target}-[a-zA-Z0-9]+$`));
    assert(
      !found.has(binary) || isDeepStrictEqual(found.get(binary), item),
      "contradictory artifact",
    );
    found.set(binary, item);
  }
  assert.equal(found.size, 1, "exactly one genuine SDK executable required");
  const [binary, artifact] = [...found][0]!;
  return { binary, artifact, identity: identity(binary) };
}
export function rustOutcome(stdout: string, filter: string, code: number | null): "PASS" | "FAIL" {
  // --nocapture may print the owner's body between the exact name and terminal word.
  const leaves = stdout.split("\n").filter((line) => line.startsWith(`test ${filter} ... `));
  assert.equal(leaves.length, 1, "exact executed Rust leaf required");
  const summaries = [
    ...stdout.matchAll(/test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored;/g),
  ];
  assert.equal(summaries.length, 1);
  const s = summaries[0]!;
  assert.equal(Number(s[2]) + Number(s[3]), 1);
  assert.equal(s[4], "0");
  if (code === 0) {
    assert.equal(s[1], "ok");
    assert.equal(s[2], "1");
    return "PASS";
  }
  assert.equal(code, 101);
  assert.equal(s[1], "FAILED");
  assert.equal(s[3], "1");
  return "FAIL";
}
export function nodeOutcome(stdout: string, code: number | null): "PASS" | "FAIL" {
  const leaves = stdout
    .split("\n")
    .filter((line) =>
      /^\s*(?:not )?ok \d+ - vize check does not crash and snapshot matches(?:\s+#.*)?$/.test(line),
    );
  assert.equal(leaves.length, 1, "exact Node target leaf required");
  assert(!/# (?:SKIP|TODO)/i.test(leaves[0]!));
  assert(!/^\s*Bail out!/m.test(stdout));
  for (const name of ["cancelled", "skipped", "todo"])
    assert.match(
      stdout,
      new RegExp(`^# ${name} 0$`, "m"),
      `${name} target cannot authorize an observer`,
    );
  if (code === 0) {
    assert(!leaves[0]!.trimStart().startsWith("not ok"));
    return "PASS";
  }
  assert.equal(code, 1);
  assert(leaves[0]!.trimStart().startsWith("not ok"));
  return "FAIL";
}
export function controlsPassed(stdout: string, count: number, names: string[]) {
  // Node's two standard reporters are accepted; raw bytes are retained unchanged.
  const summary = (name: string) => [
    ...stdout.matchAll(new RegExp(`^(?:# |ℹ )${name} (\\d+)$`, "gm")),
  ];
  for (const [name, wanted] of [
    ["tests", count],
    ["pass", count],
    ["fail", 0],
    ["cancelled", 0],
    ["skipped", 0],
    ["todo", 0],
  ] as const) {
    const matches = summary(name);
    assert.equal(matches.length, 1, `missing or duplicate ${name}`);
    assert.equal(Number(matches[0]![1]), wanted, `${name} closure`);
  }
  for (const name of names) assert(stdout.includes(name), `missing control ${name}`);
}
export function assertionWitness(stdout: string, stderr: string, node: boolean): boolean {
  const raw = stdout + "\n" + stderr;
  return node
    ? /(?:Snapshot mismatch:|code: ['"]ERR_ASSERTION['"]|name: ['"]AssertionError['"])/.test(raw)
    : /(?:snapshot assertion for .+ failed|assertion(?: `[^`]+`)? failed(?::|\b))/.test(raw);
}
