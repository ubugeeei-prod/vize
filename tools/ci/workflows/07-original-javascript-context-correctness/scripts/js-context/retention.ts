import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { here } from "./protocol.ts";
import { array, invariant, record, sha, text, writeJson } from "./values.ts";
/** Retain the exact driver, donor closure, source leaves and build-policy inputs. */
export function retainInputs(
  source: string,
  driver: string,
  donorRoot: string,
  artifacts: string,
  specification: Record<string, unknown>,
): void {
  const destination = join(artifacts, "input-bytes");
  mkdirSync(destination);
  const records: unknown[] = [],
    errors: string[] = [];
  const copy = (from: string, path: string): void => {
    try {
      const stat = lstatSync(from);
      invariant(stat.isFile() && !stat.isSymbolicLink(), "Regular input bytes");
      const bytes = readFileSync(from),
        to = join(destination, path);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, bytes, { flag: "wx" });
      records.push({ from, path, bytes: bytes.length, sha256: sha(bytes) });
    } catch (error: unknown) {
      errors.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const walk = (directory: string, relative: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(relative, entry.name),
        physical = join(directory, entry.name);
      if (entry.isDirectory()) walk(physical, path);
      else copy(physical, path);
    }
  };
  walk(here, "driver");
  for (const name of Object.keys(record(record(specification.donor, "donor").files, "donor files")))
    copy(join(donorRoot, name), join("qualified-donor", name));
  const paths = new Set([
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    ".cargo/config.toml",
    ".cargo/clippy.toml",
    "davinci/vize_l1/Cargo.toml",
    "davinci/vize_l1_to_l2/Cargo.toml",
    "davinci/vize_l2/Cargo.toml",
    "upstream/forks/oxc_parser/Cargo.toml",
  ]);
  for (const raw of array(specification.sourcePaths, "source paths"))
    paths.add(text(record(raw, "source row").file, "source path"));
  for (const raw of array(specification.runtimeNames, "runtime names"))
    paths.add(text(record(raw, "runtime row").file, "runtime file"));
  for (const path of paths) copy(join(source, path), join("source", path));
  for (const path of [
    ".github/workflows/07-original-javascript-context-correctness.yml",
    "tools/ci/workflows/07-original-javascript-context-correctness/workflow.pkl",
  ])
    copy(join(driver, path), join("controller", path));
  writeJson(join(destination, "receipt.json"), { records, errors, complete: errors.length === 0 });
  invariant(errors.length === 0, "Complete source/driver/donor input byte retention");
}
