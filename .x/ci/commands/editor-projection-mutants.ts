import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageName = "vize_incremental_editor_projection_proofs";
const kernelPath = "crates/vize_incremental/src/template/projection.rs";
const kernelJournal = "projection/authored/proof.json";
const helperJournal = "projection/at_boundary/proof.json";
const wrapperJournal = "all_utf8_ranges_match_the_reference_and_fit_the_source_file/proof.json";
const kernelGoals = ["vc_authored", "vc_at_boundary"];
const helperGoals = ["vc_at_boundary", "vc_elim_Some", "vc_get_u8", "vc_len_u8"];
const wrapperGoals = [
  "vc_all_utf8_ranges_match_the_reference_and_fit_the_source_file",
  "vc_authored",
];
const ansiColors = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "gu");

type Journal = { proofs?: { Coma?: Record<string, unknown> } };

/** An unknown, empty, or partly open proof is never a solved certificate. */
export function solved(proof: unknown): boolean {
  if (!proof || typeof proof !== "object") return false;
  const node = proof as Record<string, unknown>;
  if (typeof node.prover === "string")
    return (
      ["alt-ergo", "cvc4", "cvc5", "z3"].includes(node.prover) &&
      !("tactic" in node) &&
      !("children" in node)
    );
  return (
    !("prover" in node) &&
    typeof node.tactic === "string" &&
    Array.isArray(node.children) &&
    node.children.length > 0 &&
    node.children.every(solved)
  );
}

/** Reject only the intended product postcondition; every unrelated VC must close. */
export function validateProofs(
  kernel: Journal,
  wrapper: Journal,
  helper: Journal,
  log: string,
  mutant: false | "omitted-last-boundary" | "unshifted-first-endpoint",
): void {
  const actual = kernel.proofs?.Coma ?? {};
  const outer = wrapper.proofs?.Coma ?? {};
  const boundary = helper.proofs?.Coma ?? {};
  assert.deepEqual(Object.keys(boundary).sort(), [...helperGoals].sort());
  for (const goal of helperGoals) assert.ok(solved(boundary[goal]), `boundary helper ${goal}`);
  const expectedKernel =
    mutant === "omitted-last-boundary" ? [...kernelGoals, "vc_len_u8"] : kernelGoals;
  assert.deepEqual(Object.keys(actual).sort(), [...expectedKernel].sort());
  assert.deepEqual(Object.keys(outer).sort(), [...wrapperGoals].sort());
  for (const goal of expectedKernel.filter((goal) => goal !== "vc_authored"))
    assert.ok(solved(actual[goal]), `unrelated kernel goal ${goal}`);
  for (const goal of wrapperGoals) assert.ok(solved(outer[goal]), `wrapper goal ${goal}`);
  if (mutant) {
    assert.ok(!solved(actual.vc_authored), "mutant unexpectedly satisfies its contract");
    const normalized = log.replace(ansiColors, "").replaceAll("\\", "/");
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
    const failures = [
      ...normalized.matchAll(
        /File "([^"\n]+)",[^\n]*proof failed\r?\n[^\n]*Goal ([\w.]+): [^\n]*✘/gu,
      ),
    ];
    assert.equal(failures.length, 1, "only the intended kernel goal may fail");
    assert.equal(
      path.resolve(root, "tests/formal/creusot", failures[0]![1]!),
      path.join(root, kernelPath),
    );
    assert.equal(failures[0]![2], "Coma.vc_authored");
    assert.equal(
      [...normalized.matchAll(/Goal [\w.]+: [^\n]*✘/gu)].length,
      1,
      "no unpaired failed goals",
    );
    assert.doesNotMatch(normalized, /error\[E\d+\]|could not compile|panicked at|out of memory/iu);
  } else {
    assert.ok(solved(actual.vc_authored), "baseline product postcondition");
  }
}

function main(): void {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  if (process.argv[2] === "--restore") {
    for (const args of [
      [
        "restore",
        "--",
        kernelPath,
        "tests/formal/creusot/verif",
        "tests/formal/creusot/why3find.json",
      ],
      ["diff", "--exit-code"],
    ]) {
      const result = spawnSync("git", args, { cwd: root, stdio: "inherit" });
      assert.equal(result.status, 0, "restore exact checkout");
    }
    return;
  }
  assert.equal(process.argv.length, 2, "unexpected arguments");
  const workspace = path.join(root, "tests/formal/creusot");
  const source = path.join(root, kernelPath);
  const generated = path.join(workspace, "verif", `${packageName}_rlib`);
  const configuration = path.join(workspace, "why3find.json");
  const evidence = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), "editor-projection-mutants");
  fs.rmSync(evidence, { recursive: true, force: true });
  fs.mkdirSync(evidence, { recursive: true });
  const backup = fs.mkdtempSync(path.join(os.tmpdir(), "editor-projection-original-"));
  const original = fs.readFileSync(source);
  const config = fs.readFileSync(configuration);
  fs.cpSync(generated, path.join(backup, "verif"), { recursive: true });
  const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
  const journalManifest = (directory: string): Record<string, string> =>
    Object.fromEntries(
      fs
        .readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)))
        .sort()
        .map((name) => [name, digest(fs.readFileSync(path.join(directory, name)))]),
    );
  const originalJournals = journalManifest(generated);
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "", "clean input source");
  const sourceSha = git("rev-parse", "HEAD");
  assert.equal(sourceSha, process.env.GITHUB_SHA, "workflow source identity");
  const versions: Record<string, string> = {};
  for (const [name, command, args] of [
    ["rustc", "rustc", ["--version", "--verbose"]],
    ["cargo", "cargo", ["--version"]],
    ["why3find", "why3find", ["--version"]],
  ] as const) {
    const result = spawnSync(command, [...args], { cwd: workspace, encoding: "utf8" });
    assert.equal(result.status, 0, `${name}: ${result.stderr}`);
    versions[name] = `${result.stdout}${result.stderr}`.trim();
  }
  const verifierExecutables: Record<string, { path: string; sha256: string }> = {};
  for (const name of ["cargo-creusot", "creusot-rustc", "why3find"]) {
    const candidate = (process.env.PATH ?? "")
      .split(path.delimiter)
      .map((directory) => path.join(directory, name))
      .find((file) => {
        try {
          fs.accessSync(file, fs.constants.X_OK);
          return fs.statSync(file).isFile();
        } catch {
          return false;
        }
      });
    assert.ok(candidate, `actual verifier executable ${name}`);
    const resolved = fs.realpathSync(candidate);
    verifierExecutables[name] = { path: resolved, sha256: digest(fs.readFileSync(resolved)) };
  }
  const toolchain = Object.fromEntries(
    ["flake.nix", "flake.lock"].map((name) => [
      name,
      digest(fs.readFileSync(path.join(root, "tools/nix/creusot", name))),
    ]),
  );
  fs.writeFileSync(
    path.join(evidence, "environment.json"),
    `${JSON.stringify({ sourceSha, versions, verifierExecutables, toolchain }, null, 2)}\n`,
  );
  const text = original.toString("utf8");
  const boundary = "!at_boundary(body, last)";
  const offset = text.indexOf(boundary);
  assert.ok(offset >= 0 && text.indexOf(boundary, offset + 1) < 0);
  const lastBoundary = text.replace(boundary, "last > body.len()");
  const returned = "Some((base + start, base + end))";
  assert.equal(text.split(returned).length, 2);
  const cases = [
    { name: "baseline", source: text, mutant: false },
    { name: "omitted-last-boundary", source: lastBoundary, mutant: true },
    {
      name: "unshifted-first-endpoint",
      source: text.replace(returned, "Some((start, base + end))"),
      mutant: true,
    },
  ] as const;
  const receipts: unknown[] = [];
  let baselineComa = "";
  try {
    for (const item of cases) {
      fs.writeFileSync(source, item.source);
      fs.writeFileSync(configuration, config);
      fs.rmSync(generated, { recursive: true, force: true });
      const target = path.join(evidence, `${item.name}-target`);
      fs.rmSync(target, { recursive: true, force: true });
      const output = path.join(evidence, item.name);
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(path.join(output, "projection.rs"), item.source);
      const args = ["creusot", "-p", packageName, "--", "--locked"];
      const logPath = path.join(output, "search.log");
      const descriptor = fs.openSync(logPath, "w");
      const result = (() => {
        try {
          return spawnSync("cargo", args, {
            cwd: workspace,
            stdio: ["ignore", descriptor, descriptor],
            env: { ...process.env, CARGO_TARGET_DIR: target },
          });
        } finally {
          fs.closeSync(descriptor);
        }
      })();
      const log = fs.readFileSync(logPath, "utf8");
      assert.equal(result.error, undefined, "cargo process completed");
      assert.equal(result.signal, null, "cargo was not terminated");
      if (item.mutant) assert.equal(result.status, 1, "normal proof rejection");
      else assert.equal(result.status, 0, log);
      fs.cpSync(generated, path.join(output, "verif"), { recursive: true });
      const kernel = JSON.parse(
        fs.readFileSync(path.join(generated, kernelJournal), "utf8"),
      ) as Journal;
      const wrapper = JSON.parse(
        fs.readFileSync(path.join(generated, wrapperJournal), "utf8"),
      ) as Journal;
      const helper = JSON.parse(
        fs.readFileSync(path.join(generated, helperJournal), "utf8"),
      ) as Journal;
      const coma = fs.readFileSync(path.join(generated, "projection/authored.coma"));
      const comaSha = digest(coma);
      if (item.mutant) assert.notEqual(comaSha, baselineComa, "fresh changed product VC");
      else baselineComa = comaSha;
      validateProofs(kernel, wrapper, helper, log, item.mutant ? item.name : false);
      receipts.push({
        case: item.name,
        sourceSha256: digest(item.source),
        comaSha256: comaSha,
        logSha256: digest(log),
        status: result.status,
        expectedOpenGoal: item.mutant ? "projection/authored:Coma.vc_authored" : null,
      });
      fs.rmSync(target, { recursive: true, force: true });
    }
  } finally {
    fs.writeFileSync(source, original);
    fs.writeFileSync(configuration, config);
    fs.rmSync(generated, { recursive: true, force: true });
    fs.cpSync(path.join(backup, "verif"), generated, { recursive: true });
    fs.rmSync(backup, { recursive: true, force: true });
    assert.equal(digest(fs.readFileSync(source)), digest(original));
    assert.equal(digest(fs.readFileSync(configuration)), digest(config));
    assert.deepEqual(journalManifest(generated), originalJournals, "exact certificate restoration");
    assert.equal(
      git("status", "--porcelain", "--untracked-files=all"),
      "",
      "restore exact source and certificates",
    );
    fs.writeFileSync(
      path.join(evidence, "receipt.json"),
      `${JSON.stringify(
        {
          sourceSha,
          kernel: kernelPath,
          kernelSha256: digest(original),
          why3findSha256: digest(config),
          command: ["cargo", "creusot", "-p", packageName, "--", "--locked"],
          versions,
          verifierExecutables,
          toolchain,
          receipts,
          restored: true,
          originalJournals,
          completed: receipts.length === cases.length,
        },
        null,
        2,
      )}\n`,
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
