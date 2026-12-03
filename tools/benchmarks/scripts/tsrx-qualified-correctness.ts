/** Exact source/lock custody and positive functional witnesses before performance. */
import assert from "node:assert/strict";
import { boundedProcess } from "./tsrx-observation/command.ts";
import { fatalUtf8 } from "./tsrx-cli-schema.ts";
import { verifyObserverPlan, PROSPECTIVE_PLAN } from "./tsrx-observation/plan.ts";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const root = process.cwd(),
  out = join(root, "tsrx-functional-evidence");
assert.ok(!existsSync(out));
mkdirSync(out);
const observerPlan = verifyObserverPlan(root);
writeFileSync(join(out, "observer-plan-binding.json"), JSON.stringify(observerPlan) + "\n");
copyFileSync(join(root, PROSPECTIVE_PLAN), join(out, "frozen-prospective-observer-plan.json"));
copyFileSync(
  join(root, "tools/benchmarks/tsrx-safe-qualification-plan.json"),
  join(out, "frozen-plan.json"),
);
const git = (cwd: string, args: string[]): string =>
  fatalUtf8(boundedProcess("git", args, cwd, out, 60_000).stdout).trim();
const hash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const write = (name: string, value: unknown): void =>
  writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n");
process.on("uncaughtExceptionMonitor", (error) =>
  write("preflight-failure.json", {
    error: String(error),
    stack: error.stack,
    sources: process.env.BASE_SHA,
    head: process.env.HEAD_SHA,
    driver: process.env.DRIVER_SHA,
  }),
);
const expected = [
  "crates/vize/src/commands/build/runner/compile/tsrx.rs",
  "davinci/vize_l4/src/lang/tsrx/component.rs",
  "davinci/vize_l4/src/lang/tsrx/dom.rs",
  "davinci/vize_l4/src/lang/tsrx/names.rs",
  "davinci/vize_l4/src/lang/tsrx/props.rs",
  "davinci/vize_l4/src/lang/tsrx/tests.rs",
  "davinci/vize_l4/src/targets/dom/artifact/vfor/host.rs",
  "davinci/vize_l4/tests/tsrx_dom.rs",
  "tests/_fixtures/tsrx/mount/empty-fragments.dom.ts",
  "tests/_fixtures/tsrx/mount/empty-fragments.tsrx",
  "tests/_fixtures/tsrx/mount/mount.json",
  "tests/_fixtures/tsrx/reference.json",
].sort();
const lockName =
  /(?:^|\/)(?:Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|flake\.lock|uv\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|deno\.lock)$/u;
const sources: Record<
  string,
  { sha: string; tree: string; locks: { path: string; sha256: string }[] }
> = {};
for (const role of ["base", "head", "driver"]) {
  const cwd = role === "driver" ? root : join(root, role);
  const sha = git(cwd, ["rev-parse", "HEAD"]);
  assert.equal(sha, process.env[role.toUpperCase() + "_SHA"]);
  assert.equal(git(cwd, ["status", "--porcelain", "--untracked-files=no"]), "");
  const locks = git(cwd, ["ls-tree", "-r", "--name-only", "HEAD"])
    .split("\n")
    .filter((path) => lockName.test(path))
    .map((path) => ({
      path,
      sha256: hash(boundedProcess("git", ["show", `HEAD:${path}`], cwd, out, 60_000).stdout),
    }));
  sources[role] = { sha, tree: git(cwd, ["rev-parse", "HEAD^{tree}"]), locks };
  write("source-preflight.json", { sources, complete: false });
}
assert.equal(sources.base.sha, "609a688ae09c01a52a3c2ffa22c2acef742691d1");
assert.equal(sources.base.tree, "f3acb5eab85933160eafb049f044261ac3e4e519");
assert.equal(sources.head.sha, "5194bd36ce3e19b2d42041028095b97b40ab7ee3");
assert.equal(sources.head.tree, "c51d73c7ad58ad9306724da6bd0ab92b1a981682");
assert.equal(sources.base.locks.length, 50);
assert.deepEqual(sources.head.locks, sources.base.locks);
assert.deepEqual(sources.driver.locks, sources.base.locks);
write("source-preflight.json", { sources, complete: true });
const head = join(root, "head");
boundedProcess("git", ["merge-base", "--is-ancestor", sources.base.sha, "HEAD"], head, out, 60_000);
assert.equal(git(head, ["rev-parse", "HEAD^"]), "b6bd0f8c220acd8588100eaced70e4cc577d70c5");
assert.equal(git(head, ["rev-parse", "HEAD^^"]), "9d1db133a8ad824e3f95d47a8d299ff65d2cbeb9");
assert.equal(
  git(head, ["diff", "--numstat", "HEAD^", "HEAD"]),
  "6\t7\tdavinci/vize_l4/src/lang/tsrx/dom.rs\n8\t0\tdavinci/vize_l4/src/lang/tsrx/names.rs",
);
assert.match(
  git(head, ["diff", "--numstat", "HEAD^^", "HEAD^"]),
  /^1\s+1\s+davinci\/vize_l4\/src\/lang\/tsrx\/dom\.rs$/u,
);
const changed = git(head, ["diff", "--name-only", sources.base.sha, "HEAD"])
  .split("\n")
  .filter(Boolean)
  .sort();
assert.deepEqual(changed, expected);
const fixture = "tests/_fixtures/tsrx/mount";
const baseModules = readdirSync(join(root, "base", fixture))
  .filter((name) => name.endsWith(".tsrx"))
  .sort();
const headModules = readdirSync(join(head, fixture))
  .filter((name) => name.endsWith(".tsrx"))
  .sort();
assert.equal(baseModules.length, 18);
assert.equal(headModules.length, 19);
assert.deepEqual(
  headModules.filter((name) => name !== "empty-fragments.tsrx"),
  baseModules,
);
for (const name of baseModules)
  for (const extension of [".tsrx", ".dom.ts"]) {
    const path = name.replace(/\.tsrx$/u, extension);
    assert.deepEqual(
      readFileSync(join(head, fixture, path)),
      readFileSync(join(root, "base", fixture, path)),
    );
  }
const custody = { sources, changed, expectedExistingModules: 18, expectedGeneratedModules: 19 };
write("source-custody.json", custody);
for (const path of [
  "node_modules",
  "tests/tooling/tsrx-oracle/node_modules",
  "tests/tooling/jsx-vapor-oracle/node_modules",
]) {
  const provider = join(root, path),
    link = join(head, path);
  assert.ok(existsSync(provider), `missing pinned provider ${provider}`);
  assert.ok(!existsSync(link), `refuse to replace dependency tree ${link}`);
  symlinkSync(provider, link, "dir");
}
copyFileSync(
  join(root, "tests/tooling/tsrx-qualified-cli.test.ts"),
  join(head, "tests/tooling/tsrx-qualified-cli.test.ts"),
);
if (process.argv.includes("--custody-only")) {
  console.log(JSON.stringify({ sourceCustodyQualified: true, functionalTestsRun: 0 }));
  process.exit(0);
}
function command(label: string, executable: string, args: string[]): string {
  const result = boundedProcess(executable, args, head, out);
  writeFileSync(join(out, `${label}.stdout`), result.stdout ?? "");
  writeFileSync(join(out, `${label}.stderr`), result.stderr ?? "");
  write(`${label}.json`, {
    executable,
    args,
    status: result.status,
    signal: result.signal,
    error: result.error,
  });
  assert.equal(result.error, null);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, fatalUtf8(result.stderr));
  return fatalUtf8(result.stdout);
}
command("rustfmt", "cargo", ["fmt", "--all", "--check"]);
const rust = command("l4", "cargo", [
  "test",
  "--locked",
  "-p",
  "vize_l4",
  "--profile",
  "ci",
  "--features",
  "typescript",
  "--lib",
  "--test",
  "tsrx_dom",
]);
assert.match(
  rust,
  /test lang::tsrx::tests::dom_name_analysis_stays_with_its_component_across_parameter_shapes_and_compiles \.\.\. ok/u,
);
assert.match(rust, /test cases::mounted_parity_modules_emit_their_committed_dom_output \.\.\. ok/u);
const rustCounts = [
  ...rust.matchAll(/test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;[^\n]+/gu),
].map((match) => ({ passed: Number(match[1]), ignored: Number(match[2]) }));
assert.deepEqual(rustCounts, [
  { passed: 186, ignored: 0 },
  { passed: 1, ignored: 0 },
]);
const node = command("oracle-mount", process.execPath, [
  "--test",
  "--test-reporter=tap",
  "tests/tooling/tsrx-oracle.test.ts",
  "tests/tooling/tsrx-mount.test.ts",
]);
assert.match(node, /^# tests 63$/mu);
assert.match(node, /^# pass 63$/mu);
for (const field of ["fail", "cancelled", "skipped"])
  assert.match(node, new RegExp(`^# ${field} 0$`, "mu"));
write("report.json", {
  ...custody,
  rust: rustCounts,
  generatedModuleCount: 19,
  oracleAndMountTests: 63,
  newlyAdmittedMountRows: 4,
  newlyAdmittedMountPhases: 21,
  qualified: true,
});
console.log(
  JSON.stringify({
    rust: rustCounts,
    generatedModuleCount: 19,
    oracleAndMountTests: 63,
    qualified: true,
  }),
);
