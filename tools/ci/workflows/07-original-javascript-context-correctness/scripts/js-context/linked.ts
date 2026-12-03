import {
  chmodSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { cleanGroup, type Result } from "./custody.ts";
import { here } from "./protocol.ts";
import { array, equal, invariant, parse, record, sha, text, utf8, writeJson } from "./values.ts";
export interface LinkedElf {
  path: string;
  sha256: string;
  bytes: number;
  machine: 62;
  class: 64;
}
export function linkedElf(path: string): LinkedElf {
  const stat = lstatSync(path);
  invariant(stat.isFile() && !stat.isSymbolicLink(), "Physical linked executable");
  const bytes = readFileSync(path);
  invariant(
    bytes.length >= 64 &&
      bytes.subarray(0, 4).equals(Buffer.from([127, 69, 76, 70])) &&
      bytes[4] === 2 &&
      bytes[5] === 1 &&
      bytes[6] === 1 &&
      [2, 3].includes(bytes.readUInt16LE(16)) &&
      bytes.readUInt16LE(18) === 62 &&
      bytes.readUInt32LE(20) === 1 &&
      bytes.readUInt16LE(52) === 64,
    "Actual Linux x64 ELF header required; no metadata fallback",
  );
  return { path, sha256: sha(bytes), bytes: bytes.length, machine: 62, class: 64 };
}
export function copyLinkedElf(original: string, copy: string): LinkedElf {
  const built = linkedElf(original);
  copyFileSync(original, copy);
  chmodSync(copy, 0o755);
  const retained = linkedElf(copy);
  equal([retained.sha256, retained.bytes], [built.sha256, built.bytes], "Copied actual ELF bytes");
  return retained;
}
export function validatePositiveExecution(result: Result, expectedStdout: string): void {
  invariant(
    result.status.exitCode === 0 &&
      result.status.signal === null &&
      result.status.spawnError === null,
    "Actual linked positive must execute successfully",
  );
  cleanGroup(result.supervision, 0);
  invariant(
    result.stdout.equals(Buffer.from(expectedStdout)) && result.stderr.length === 0,
    "Exact linked owner witness sentinel and empty stderr",
  );
}
export function positiveLinkRecipe(expectedDigest: unknown): string[] {
  const bytes = readFileSync(join(here, "positive-link-recipe.json"));
  invariant(sha(bytes) === expectedDigest, "Frozen compatible link recipe");
  const row = record(parse(bytes), "positive link recipe");
  equal(
    [row.schema, row.source, row.host, row.crateType, row.emit, row.profile, row.metadataFallback],
    [
      "vize.original-js-linked-positive-recipe.v1",
      "e873bbc8004392018d10dc516070e30bbc780ada",
      "x86_64-unknown-linux-gnu",
      "bin",
      "link",
      "ci",
      false,
    ],
    "Exact source-built linked consumer mode",
  );
  const args = array(row.compilerArgs, "link args").map((value) => text(value, "compiler arg"));
  equal(
    args,
    [
      "-Copt-level=0",
      "-Cdebuginfo=0",
      "-Cdebug-assertions=yes",
      "-Coverflow-checks=yes",
      "-Cpanic=unwind",
      "-Ccodegen-units=256",
    ],
    "ci-compatible compiler/panic recipe",
  );
  return args;
}
export interface NativeLinkInputs {
  searchArgs: string[];
  files: { original: string; retained: string; bytes: number; sha256: string }[];
}
export function retainNativeLinkInputs(
  cargoBytes: Buffer,
  target: string,
  destination: string,
): NativeLinkInputs {
  mkdirSync(destination);
  const originals = new Set<string>();
  for (const line of utf8(cargoBytes).trim().split("\n")) {
    const row = record(parse(Buffer.from(line)), "actual Cargo message");
    if (row.reason !== "build-script-executed") continue;
    for (const value of array(row.linked_paths, "actual native link paths")) {
      const entry = text(value, "link path");
      invariant(
        entry.startsWith("native="),
        "Only actual native search declarations are supported by this fixed graph",
      );
      const path = entry.slice(7);
      invariant(isAbsolute(path), "Absolute source-built native search path");
      const physical = realpathSync(path),
        rel = relative(realpathSync(target), physical);
      invariant(
        rel !== "" &&
          !rel.startsWith("../") &&
          !isAbsolute(rel) &&
          lstatSync(physical).isDirectory(),
        "Native inputs remain in the same independently fresh source build target",
      );
      originals.add(physical);
    }
  }
  const result: NativeLinkInputs = { searchArgs: [], files: [] };
  const copy = (source: string, retained: string): void => {
    mkdirSync(retained);
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      const from = join(source, entry.name),
        to = join(retained, entry.name);
      if (entry.isDirectory()) copy(from, to);
      else {
        invariant(entry.isFile() && !entry.isSymbolicLink(), "Physical native linker input");
        const bytes = readFileSync(from);
        writeFileSync(to, bytes, { flag: "wx" });
        result.files.push({
          original: from,
          retained: to,
          bytes: bytes.length,
          sha256: sha(bytes),
        });
      }
    }
  };
  for (const [index, source] of [...originals].sort().entries()) {
    const retained = join(destination, String(index));
    copy(source, retained);
    result.searchArgs.push("-L", `native=${retained}`);
  }
  writeJson(join(destination, "receipt.json"), result);
  return result;
}
export function requireNativeLinkInputs(inputs: NativeLinkInputs): void {
  for (const row of inputs.files)
    equal(sha(readFileSync(row.retained)), row.sha256, "Same retained native link input graph");
}
