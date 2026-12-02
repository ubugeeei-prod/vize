import { copyFileSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { array, invariant, parse, record, sha, text, utf8 } from "./values.ts";
export interface CargoArtifact {
  name: string;
  kinds: string[];
  manifest: string;
  source: string;
  packageId: string;
  features: string[];
  filenames: string[];
  executable: string | null;
  test: boolean;
}
export function cargoMessages(bytes: Uint8Array): CargoArtifact[] {
  const result: CargoArtifact[] = [];
  let finished = 0;
  for (const line of utf8(bytes).trim().split("\n")) {
    invariant(line.length > 0, "Empty Cargo JSON message");
    const row = record(parse(Buffer.from(line)), "Cargo message");
    if (row.reason === "build-finished") {
      invariant(row.success === true, "Cargo success receipt");
      finished++;
      continue;
    }
    if (row.reason === "compiler-message") {
      const message = record(row.message, "Cargo diagnostic");
      invariant(message.level !== "error", "Cargo emitted compiler error");
      continue;
    }
    if (row.reason === "build-script-executed") {
      text(row.package_id, "build script package");
      text(row.out_dir, "build script output");
      continue;
    }
    invariant(row.reason === "compiler-artifact", "Unknown Cargo message reason");
    const target = record(row.target, "Cargo target"),
      profile = record(row.profile, "Cargo profile");
    const name = text(target.name, "artifact name"),
      kind = array(target.kind, "target kinds");
    invariant(
      typeof profile.test === "boolean" && typeof row.fresh === "boolean",
      "Actual profile/fresh fields",
    );
    const files = array(row.filenames, "artifact filenames").map((value) =>
      text(value, "filename"),
    );
    invariant(
      files.length > 0 && new Set(files).size === files.length,
      "Nonempty unique physical artifact filenames",
    );
    for (const path of files) {
      const stat = lstatSync(path);
      invariant(
        stat.isFile() && !stat.isSymbolicLink() && stat.size > 0,
        "Physical nonempty Cargo file",
      );
    }
    result.push({
      name,
      kinds: kind.map((value) => text(value, "target kind")),
      manifest: text(row.manifest_path, "manifest"),
      source: text(target.src_path, "target source"),
      packageId: text(row.package_id, "package ID"),
      features: array(row.features, "features").map((value) => text(value, "feature")),
      filenames: files,
      executable: row.executable === null ? null : text(row.executable, "executable"),
      test: profile.test,
    });
  }
  invariant(finished === 1, "One successful Cargo build-finished required");
  return result;
}
export function selectArtifacts(
  messages: readonly CargoArtifact[],
  root: string,
  target: string,
  owners: Record<string, unknown>,
  tests: boolean,
): Map<string, CargoArtifact> {
  const selected = new Map<string, CargoArtifact>();
  for (const [name, owner] of Object.entries(owners)) {
    const candidates = messages.filter(
      (item) => item.name === name && item.test === tests && item.kinds.includes("lib"),
    );
    invariant(
      candidates.length === 1,
      `Exactly one actual ${tests ? "test" : "rlib"} artifact ${name}`,
    );
    const item = candidates[0];
    invariant(item !== undefined, "Artifact exists");
    if (owner !== null) {
      invariant(
        realpathSync(item.manifest) ===
          realpathSync(join(root, text(owner, "owner path"), "Cargo.toml")) &&
          realpathSync(item.source) ===
            realpathSync(join(root, text(owner, "owner path"), "src/lib.rs")),
        "Actual owning source paths",
      );
    } else {
      invariant(
        name === "oxc_ast" &&
          item.packageId.includes("https://github.com/oxc-project/oxc") &&
          item.packageId.includes("fc702c1fa9f0412d06ec6908b58cd395b826cf7f") &&
          item.packageId.endsWith("#oxc_ast@0.142.0"),
        "Official pinned OXC AST package identity",
      );
    }
    const required =
      name === "vize_l1"
        ? "authored-script-queries"
        : name === "vize_l1_to_l2"
          ? "original-javascript-context"
          : name === "vize_l2"
            ? "script-declaration-queries"
            : null;
    if (required !== null)
      invariant(item.features.includes(required), `Required real feature ${required}`);
    for (const path of item.filenames)
      invariant(
        relative(realpathSync(target), realpathSync(path)).startsWith("../") === false,
        "Artifact inside fresh target",
      );
    if (tests)
      invariant(
        item.executable !== null && item.filenames.includes(item.executable),
        "Actual Cargo test executable",
      );
    else {
      const rlibs = item.filenames.filter((file) =>
        new RegExp(`^lib${name}-[a-f0-9]+\\.rlib$`).test(basename(file)),
      );
      invariant(rlibs.length === 1 && rlibs[0] !== undefined, "One actual hashed rlib");
      invariant(
        readFileSync(rlibs[0]).subarray(0, 8).equals(Buffer.from("!<arch>\n")),
        "Actual Rust ar-library header",
      );
    }
    selected.set(name, item);
  }
  return selected;
}
export function retainRlibs(
  selected: Map<string, CargoArtifact>,
  directory: string,
  completeBuild: readonly CargoArtifact[],
): { externs: string[]; dependencies: string[]; records: unknown[] } {
  const externs: string[] = [],
    dependencies = new Set<string>(),
    records: unknown[] = [];
  for (const item of completeBuild)
    for (const path of item.filenames) dependencies.add(dirname(path));
  for (const [name, item] of selected) {
    const path = item.filenames.find((file) => file.endsWith(".rlib"));
    invariant(path !== undefined, "Selected actual rlib");
    const copy = join(directory, basename(path));
    copyFileSync(path, copy);
    invariant(sha(readFileSync(path)) === sha(readFileSync(copy)), "Copied actual rlib identity");
    externs.push("--extern", `${name}=${copy}`);
    dependencies.add(dirname(path));
    records.push({
      ...item,
      selectedRlib: path,
      retainedRlib: copy,
      sha256: sha(readFileSync(copy)),
      bytes: lstatSync(copy).size,
    });
  }
  return {
    externs,
    dependencies: [...dependencies].sort().flatMap((path) => ["-L", `dependency=${path}`]),
    records,
  };
}
