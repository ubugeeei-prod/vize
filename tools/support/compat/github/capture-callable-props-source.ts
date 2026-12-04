/** Closed filesystem/Cargo custody; no compiler or generator is invoked here. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { callablePropsOwners } from "./capture-callable-props-owners.ts";
import { callablePropsOutputs } from "./capture-callable-props-outputs.ts";
import { callablePropsPins, callablePropsCompanions } from "./capture-callable-props-pins.ts";

export function requireThat(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
}
export function record(value: unknown): Record<string, unknown> {
  requireThat(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "invalid-record",
  );
  return value as Record<string, unknown>;
}
export const save = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, "wx");
  try {
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};
export function fileIdentity(file: string) {
  requireThat(fs.lstatSync(file).isFile(), "regular-file-required");
  const hash = createHash("sha256"),
    fd = fs.openSync(file, "r"),
    buffer = Buffer.alloc(65536);
  let bytes = 0;
  try {
    for (;;) {
      const count = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      hash.update(buffer.subarray(0, count));
      bytes += count;
    }
  } finally {
    fs.closeSync(fd);
  }
  return { bytes, sha256: hash.digest("hex") };
}
export function inside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
export function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("invalid-utf8");
  }
}
export function readBounded(file: string, limit = 32 * 1024 * 1024): Buffer {
  const identity = fileIdentity(file);
  requireThat(identity.bytes <= limit, "input-byte-limit");
  return fs.readFileSync(file);
}
export function initializeOutput(
  root: string,
  evidence: string,
  temporary: string,
  cohort: string,
): string {
  const physicalRoot = fs.realpathSync(root),
    physicalEvidence = fs.realpathSync(evidence);
  const physicalTemporary = fs.realpathSync(temporary);
  requireThat(inside(physicalTemporary, physicalEvidence), "evidence-outside-runner-temp");
  requireThat(!inside(physicalRoot, physicalEvidence), "evidence-inside-checkout");
  const parent = path.join(physicalEvidence, "callable-props-observations");
  if (fs.existsSync(parent))
    requireThat(fs.lstatSync(parent).isDirectory(), "foreign-output-parent");
  const output = path.join(parent, cohort);
  requireThat(!fs.existsSync(output), "observation-already-exists");
  fs.mkdirSync(output, { recursive: true });
  return output;
}
const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
export function sourceBoundary(root: string, expectedSource: string) {
  requireThat(/^[a-f0-9]{40}$/u.test(expectedSource), "expected-source-required");
  const source = git(root, "rev-parse", "HEAD"),
    tree = git(root, "rev-parse", "HEAD^{tree}");
  requireThat(source === expectedSource, "wrong-source");
  requireThat(git(root, "diff", "--name-only", "HEAD") === "", "tracked-source-changed");
  const files = new Map<string, { bytes: number; sha256: string }>();
  for (const entry of [...callablePropsOutputs, ...callablePropsCompanions]) {
    const actual = fileIdentity(path.join(root, entry.path));
    requireThat(
      actual.bytes === entry.bytes && actual.sha256 === entry.sha256,
      "formal-reference-changed",
    );
    files.set(entry.path, actual);
  }
  for (const entry of [
    ...callablePropsPins,
    ...callablePropsOwners.map((owner) => ({
      path: owner.source,
      sha256: owner.sourceSha256,
    })),
  ]) {
    const actual = fileIdentity(path.join(root, entry.path));
    requireThat(actual.sha256 === entry.sha256, "approved-source-pin-changed");
    files.set(entry.path, actual);
  }
  return { source, tree, files: Object.fromEntries(files) };
}
/** The existing Rust transport keys its raw directory by the event environment. */
export function unitCaptureDirectory(root: string, eventSha: string) {
  requireThat(/^[a-f0-9]{40}$/u.test(eventSha), "unit-event-sha-required");
  const run = process.env.GITHUB_RUN_ID,
    attempt = process.env.GITHUB_RUN_ATTEMPT;
  requireThat(/^[0-9]+$/u.test(run ?? ""), "unit-run-required");
  requireThat(/^[0-9]+$/u.test(attempt ?? ""), "unit-attempt-required");
  return path.join(
    root,
    "target/nextest/full/canon-unit-projections",
    `${run}-${attempt}-${eventSha}`,
  );
}
export const binarySpecs = {
  canon: {
    package: "vize_canon",
    target: "vize_canon",
    kind: "lib",
    source: "src/lib.rs",
    test: true,
  },
  patterned_typechecking: {
    package: "vize_canon",
    target: "patterned_typechecking",
    kind: "test",
    source: "tests/patterned_typechecking/main.rs",
    test: true,
  },
  authored_pick_inline_helpers: {
    package: "vize_canon",
    target: "authored_pick_inline_helpers",
    kind: "test",
    source: "tests/authored_pick_inline_helpers.rs",
    test: true,
  },
  davinci_ts40_projection: {
    package: "vize_maestro",
    target: "davinci_ts40_projection",
    kind: "test",
    source: "tests/davinci_ts40_projection.rs",
    test: true,
  },
  cli: { package: "vize", target: "vize", kind: "bin", source: "src/main.rs", test: false },
} as const;
export type BinaryId = keyof typeof binarySpecs;
export function selectBinary(raw: string, root: string, id: BinaryId, profile = "ci") {
  requireThat(["ci", "ci-opt", "release"].includes(profile), "unknown-cargo-profile");
  requireThat(id === "cli" || profile === "ci", "test-profile-must-be-ci");
  const spec = binarySpecs[id],
    found = new Map<string, Record<string, unknown>>();
  const packageRoot = fs.realpathSync(path.join(root, "crates", spec.package));
  const targetRoot = fs.realpathSync(path.join(root, "target", profile));
  for (const line of raw.split("\n")) {
    let message: unknown;
    if (line.trim() === "") continue;
    try {
      message = JSON.parse(line) as unknown;
    } catch {
      throw new Error("nonblank-malformed-cargo-json");
    }
    requireThat(
      message !== null && typeof message === "object" && !Array.isArray(message),
      "nonobject-cargo-json",
    );
    const item = record(message);
    if (item.reason !== "compiler-artifact" || typeof item.executable !== "string") continue;
    const target = record(item.target),
      build = record(item.profile);
    if (target.name !== spec.target || build.test !== spec.test) continue;
    requireThat(
      Array.isArray(target.kind) && target.kind.length === 1 && target.kind[0] === spec.kind,
      "wrong-cargo-target-kind",
    );
    requireThat(
      typeof item.manifest_path === "string" &&
        fs.realpathSync(item.manifest_path) === path.join(packageRoot, "Cargo.toml"),
      "foreign-cargo-manifest",
    );
    requireThat(
      typeof target.src_path === "string" &&
        fs.realpathSync(target.src_path) === path.join(packageRoot, spec.source),
      "foreign-cargo-source",
    );
    requireThat(
      typeof item.package_id === "string" && item.package_id.startsWith("path+file:"),
      "foreign-cargo-package",
    );
    const packageUrl = new URL(item.package_id.slice(5));
    requireThat(
      fs.realpathSync(fileURLToPath(packageUrl)) === packageRoot,
      "foreign-cargo-package-path",
    );
    const executable = fs.realpathSync(item.executable);
    requireThat(inside(targetRoot, executable), "foreign-cargo-executable");
    requireThat(fs.lstatSync(executable).isFile(), "cargo-executable-not-file");
    if (spec.test)
      requireThat(
        new RegExp(`^${spec.target}-[a-zA-Z0-9]+$`, "u").test(path.basename(executable)),
        "foreign-test-binary-name",
      );
    else requireThat(executable === path.join(targetRoot, "vize"), "foreign-cli-binary-name");
    const previous = found.get(executable);
    requireThat(
      previous === undefined || isDeepStrictEqual(previous, item),
      "contradictory-cargo-executable-artifact",
    );
    found.set(executable, item);
  }
  requireThat(found.size === 1, "require-one-cargo-binary");
  const [binary, artifact] = [...found][0]!;
  return { binary, artifact, identity: fileIdentity(binary) };
}
export function sameIdentity(before: unknown, after: unknown, code: string): void {
  requireThat(JSON.stringify(before) === JSON.stringify(after), code);
}
