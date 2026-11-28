/**
 * Generate Patina's lifetime-carrying walk from checksum-pinned OXC source.
 * --source defaults to the pinned checkout in CARGO_HOME. --check generates
 * in a temporary directory and compares every output byte after formatting.
 * Rust tests compare the generated traversal's observable hooks with OXC.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const revision = "fc702c1fa9f0412d06ec6908b58cd395b826cf7f";
const sourcePath = "crates/oxc_ast_visit/src/generated/visit.rs";
const sourceSha256 = "5440cd4c4a2e10effd6b9eafc8d7a283258884b91eae1feef76988ca6760490e";
type Options = {
  source?: string;
  outputDir: string;
  rustfmt: string;
  oxfmt: string;
  check: boolean;
};

function parseOptions(): Options {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const options: Options = {
    outputDir: path.join(root, "crates/vize_patina/src/lent_walk/generated"),
    rustfmt: "rustfmt",
    oxfmt: path.join(root, "node_modules/.bin/oxfmt"),
    check: false,
  };
  const args = process.argv.slice(2);
  for (let at = 0; at < args.length; at += 1) {
    const argument = args[at]!;
    if (argument === "--check") options.check = true;
    else if (argument === "--help" || argument === "-h") {
      process.stdout.write(
        "Usage: node tools/commands/generate/patina-lent-walk.ts [--source PATH] [--output-dir PATH] [--rustfmt COMMAND] [--oxfmt COMMAND] [--check]\n",
      );
      process.exit(0);
    } else {
      const equal = argument.indexOf("=");
      const key = equal < 0 ? argument : argument.slice(0, equal);
      if (!["--source", "--output-dir", "--rustfmt", "--oxfmt"].includes(key))
        throw new Error("unknown argument: " + argument);
      const value = equal < 0 ? args[++at] : argument.slice(equal + 1);
      if (!value || value.startsWith("--")) throw new Error("missing value for " + key);
      if (key === "--source") options.source = path.resolve(value);
      else if (key === "--output-dir") options.outputDir = path.resolve(value);
      else if (key === "--rustfmt") options.rustfmt = value;
      else options.oxfmt = value;
    }
  }
  return options;
}

function findSource(): string {
  const cargoHome = process.env.CARGO_HOME ?? path.join(homedir(), ".cargo");
  const checkouts = path.join(cargoHome, "git/checkouts");
  const candidates: string[] = [];
  if (existsSync(checkouts)) {
    for (const checkout of readdirSync(checkouts, { withFileTypes: true })) {
      if (
        !checkout.name.startsWith("oxc-") ||
        !(checkout.isDirectory() || checkout.isSymbolicLink())
      )
        continue;
      const directory = path.join(checkouts, checkout.name);
      for (const commit of readdirSync(directory, { withFileTypes: true })) {
        if (
          !commit.name.startsWith(revision.slice(0, 7)) ||
          !(commit.isDirectory() || commit.isSymbolicLink())
        )
          continue;
        const candidate = path.join(directory, commit.name, sourcePath);
        if (existsSync(candidate)) candidates.push(candidate);
      }
    }
  }
  if (candidates.length !== 1)
    throw new Error("pass --source or fetch the pinned OXC dependency with cargo fetch --locked");
  return candidates[0]!;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function generate(options: Options, outputDir: string): { functions: number } {
  const sourceFile = options.source ?? findSource();
  const raw = readFileSync(sourceFile);
  if (sha256(raw) !== sourceSha256)
    throw new Error("source hash changed; review OXC traversal before regenerating");
  let source = raw.toString("utf8");
  if ([...source.matchAll(/\bit: &/gu)].length !== 520)
    throw new Error("expected exactly 260 trait and 260 walk node borrows");
  source = source.replaceAll("it: &", "it: &'a ");
  const originalAlloc = `    fn alloc<T>(&self, t: &T) -> &'a T {
        // SAFETY:
        // This should be safe as long as \`src\` is an reference from the allocator.
        // But honestly, I'm not really sure if this is safe.
        unsafe { std::mem::transmute(t) }
    }`;
  if (source.split(originalAlloc).length !== 2)
    throw new Error("pinned alloc implementation changed");
  source = source.replace(
    originalAlloc,
    `    fn alloc<T>(&self, t: &'a T) -> &'a T {
        t
    }`,
  );
  // Preserve the source's traversal and dispatch verbatim. Only lint metadata
  // changes for the host workspace's expect-with-reason policy.
  source = source
    .replace(
      "#![expect(unused_variables, clippy::match_same_arms, clippy::semicolon_if_nothing_returned)]",
      '#![expect(unused_variables, clippy::match_same_arms, clippy::semicolon_if_nothing_returned, reason = "Preserve the pinned generated visitor and default hooks")]',
    )
    .replace(
      "#![allow(clippy::needless_pass_by_ref_mut, clippy::trivially_copy_pass_by_ref)]",
      '#![expect(clippy::needless_pass_by_ref_mut, clippy::trivially_copy_pass_by_ref, reason = "Preserve the pinned visitor signatures")]\n#![expect(clippy::wildcard_imports, reason = "Preserve the pinned generated visitor imports")]',
    );
  for (const name of [
    "visit_program",
    "visit_argument",
    "visit_spans",
    "walk_argument",
    "walk_spans",
  ]) {
    const signature = new RegExp(`^( *)(pub )?fn ${name}\\b`, "mu");
    if (!signature.test(source)) throw new Error(`missing pinned entry ${name}`);
    source = source.replace(
      signature,
      '$1#[expect(dead_code, reason = "Retain the complete pinned visitor API behind three walk entry points")]\n$&',
    );
  }
  if (/\bunsafe\b/u.test(source))
    throw new Error("unexpected unsafe operation in the generated traversal");
  const functions = [...source.matchAll(/\bpub fn (walk_\w+)/gu)].map((match) => match[1]!);
  if (functions.length !== 260)
    throw new Error("the complete pinned traversal must retain260 walks");
  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(path.join(outputDir, "visit.rs"), source);
  writeFileSync(
    path.join(outputDir, "mod.rs"),
    `//! Lifetime-carrying copy of OXC's complete immutable visitor.
//!
//! Pinned source: OXC ${revision}, \`${sourcePath}\`.
//! SHA-256: \`${sourceSha256}\`.
//! Every trait callback and walk node input borrows for the root's \`'a\`.
//! The allocation helper is a safe identity. Default dispatch, AstKind and
//! scope hooks, AST matches, order and inline attributes follow upstream.
//! OXC copyright (c) 2024-present VoidZero Inc. & Contributors; (c) 2023
//! Boshen. The complete MIT license is in the adjacent LICENSE file.

mod visit;
pub(super) use visit::{Visit, walk};
`,
  );
  const license = path.resolve(path.dirname(realpathSync(sourceFile)), "../../../../LICENSE");
  writeFileSync(path.join(outputDir, "LICENSE"), readFileSync(license));
  const formatted = spawnSync(
    options.rustfmt,
    ["--edition", "2024", path.join(outputDir, "mod.rs")],
    { stdio: "inherit" },
  );
  if (formatted.error) throw formatted.error;
  if (formatted.status !== 0)
    throw new Error(`rustfmt failed: ${formatted.signal ?? formatted.status}`);
  const outputs = Object.fromEntries(
    readdirSync(outputDir)
      .sort()
      .map((name) => [name, sha256(readFileSync(path.join(outputDir, name)))]),
  );
  writeFileSync(
    path.join(outputDir, "provenance.json"),
    JSON.stringify(
      {
        revision,
        source: sourcePath,
        sha256: sourceSha256,
        source_function_count: 260,
        functions: 260,
        omitted_unreachable: [],
        chunks: 1,
        node_borrows: 520,
        strategy: "original-visitor-dispatch-with-root-borrows",
        function_names: functions,
        outputs,
      },
      null,
      2,
    ) + "\n",
  );
  const metadata = spawnSync(options.oxfmt, [path.join(outputDir, "provenance.json")], {
    stdio: "inherit",
  });
  if (metadata.error) throw metadata.error;
  if (metadata.status !== 0) throw new Error(`oxfmt failed: ${metadata.signal ?? metadata.status}`);
  return { functions: 260 };
}

function compareOutputs(expectedDir: string, actualDir: string): void {
  const expected = readdirSync(expectedDir).sort();
  const actual = readdirSync(actualDir).sort();
  if (
    JSON.stringify(expected) !== JSON.stringify(actual) ||
    expected.some(
      (name) =>
        !readFileSync(path.join(expectedDir, name)).equals(
          readFileSync(path.join(actualDir, name)),
        ),
    )
  ) {
    throw new Error("generated Patina walk differs; regenerate from the pinned OXC source");
  }
}

function main(): void {
  const options = parseOptions();
  const temporary = options.check ? mkdtempSync(path.join(tmpdir(), "vize-lent-walk-")) : undefined;
  try {
    const result = generate(options, temporary ?? options.outputDir);
    if (temporary) compareOutputs(temporary, options.outputDir);
    process.stdout.write(
      JSON.stringify({
        output_dir: options.outputDir,
        functions: result.functions,
        source_function_count: result.functions,
        omitted_unreachable: [],
        chunks: 1,
        checked: options.check,
      }) + "\n",
    );
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
}
