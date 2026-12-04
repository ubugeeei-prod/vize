import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { elfTextSection, exactTextIdentity } from "./autofix-owned-profile-elf.mjs";
import { mapTextSymbols } from "./autofix-owned-profile-mapping.mjs";

// This replay happens only after every measured pair. The original measured ELF
// is retained and never rebuilt or overwritten. Symbols receive no authority
// until the entire raw executable section matches exactly. A VMA difference
// requires an explicit section-relative mapping back to the measured ELF.
export function symbolizedDiagnostic({
  driver,
  head,
  evidence,
  measured,
  command,
  env,
  execute,
  elfIdentity,
  sha256,
  record,
}) {
  const output = path.join(evidence, "symbolized");
  mkdirSync(output);
  const commandFile = path.join(evidence, "rustc-original-command.json");
  writeFileSync(commandFile, JSON.stringify(command) + "\n", { flag: "wx" });
  const plan = JSON.parse(
    execute("symbolized-plan", "python3", [
      "-I",
      "-B",
      path.join(driver, "tools/benchmarks/scripts/autofix-owned-profile-replay.py"),
      commandFile,
      head,
      output,
    ]),
  );
  const diagnostic = { purpose: "code attribution only; never used for timing", plan };
  assert.equal(
    plan.originalArguments[plan.originalArguments.indexOf("--out-dir") + 1],
    path.dirname(measured),
    "actual rustc output does not own the measured Cargo artifact",
  );
  record(diagnostic);
  const original = elfIdentity(measured);
  execute("symbolized-rustc", plan.executable, plan.arguments, head, {
    ...env,
    ...plan.environment,
  });
  assert.deepEqual(elfIdentity(measured), original, "replay changed the measured ELF");
  const binary = path.join(output, path.basename(measured));
  diagnostic.elf = elfIdentity(binary);
  const measuredBytes = readFileSync(measured);
  const diagnosticBytes = readFileSync(binary);
  diagnostic.text = {};
  for (const [label, bytes] of [
    ["measured", measuredBytes],
    ["symbolized", diagnosticBytes],
  ]) {
    const section = elfTextSection(bytes);
    const retained = `${label}.text`;
    writeFileSync(path.join(evidence, retained), section.bytes, { flag: "wx" });
    diagnostic.text[label] = {
      bytes: section.bytes.length,
      address: section.address,
      sha256: sha256(section.bytes),
      retained,
    };
  }
  diagnostic.text.equal = diagnostic.text.measured.sha256 === diagnostic.text.symbolized.sha256;
  record(diagnostic);
  assert(
    elfTextSection(measuredBytes).bytes.equals(elfTextSection(diagnosticBytes).bytes),
    "unqualified symbols: complete raw .text differs",
  );
  diagnostic.text.same_address_identity =
    diagnostic.text.measured.address === diagnostic.text.symbolized.address
      ? exactTextIdentity(measuredBytes, diagnosticBytes)
      : null;
  record(diagnostic);

  execute("nm-version", "nm", ["--version"]);
  execute("objdump-version", "objdump", ["--version"]);
  execute("symbolized-symbols-raw", "nm", [
    "--defined-only",
    "--print-size",
    "--numeric-sort",
    "--format=posix",
    "--no-demangle",
    binary,
  ]);
  const symbols = execute("symbolized-symbols-demangled", "nm", [
    "--defined-only",
    "--print-size",
    "--numeric-sort",
    "--format=posix",
    "--demangle=rust",
    binary,
  ]);
  diagnostic.symbol_selection =
    "all sized text symbols matching the profile module, CLI fix application, owned edit types or shared edit kernels; identical address/size aliases share one disassembly";
  const all = new Map();
  const scoped =
    /(?:commands::lint::tests::edit_selection::profile|commands::lint::(?:(?:fix::)?apply_.*fixes|fix::AutofixDocument)|vize_l1::edit::(?:(?:selection::kernel|emission|text_edit)::|(?:selection::)?(?:SelectedEdits|Owned|Apply|CheckedCandidates|VersionedSource|EditSet)))/u;
  for (const line of symbols.split(/\r?\n/u).filter(Boolean)) {
    const match = /^(.+) ([tTwW]) ([a-f0-9]+) ([a-f0-9]+)$/u.exec(line);
    if (!match) continue;
    const address = Number.parseInt(match[3], 16);
    const size = Number.parseInt(match[4], 16);
    assert(Number.isSafeInteger(address) && Number.isSafeInteger(size));
    if (!size) {
      assert(!scoped.test(match[1]), "scoped function has no explicit sized range");
      continue;
    }
    const key = `${address.toString(16)}-${size.toString(16)}`;
    const entry = all.get(key) ?? { address, size, names: [] };
    entry.names.push(match[1]);
    all.set(key, entry);
  }
  const selected = [...all.values()].filter(({ names }) => names.some((name) => scoped.test(name)));
  diagnostic.symbol_mapping = mapTextSymbols(measuredBytes, diagnosticBytes, selected);
  diagnostic.text.qualified = {
    kind: "complete-text-offset-map",
    bytes: diagnostic.symbol_mapping.measured.text_bytes,
    sha256: diagnostic.symbol_mapping.measured.text_sha256,
    address: diagnostic.symbol_mapping.measured.text_address,
    diagnostic_address: diagnostic.symbol_mapping.diagnostic.text_address,
    address_delta: diagnostic.symbol_mapping.address_delta,
  };
  record(diagnostic);
  diagnostic.functions = [];
  for (const entry of diagnostic.symbol_mapping.functions) {
    const label = `measured-function-${entry.measured_address.toString(16)}-${entry.size.toString(16)}`;
    execute(label, "objdump", [
      "--disassemble",
      "--demangle=rust",
      `--start-address=0x${entry.measured_address.toString(16)}`,
      `--stop-address=0x${(entry.measured_address + entry.size).toString(16)}`,
      measured,
    ]);
    diagnostic.functions.push({ ...entry, disassembly: `${label}.stdout` });
    record(diagnostic);
  }
  diagnostic.validated = true;
  record(diagnostic);
  return diagnostic;
}
