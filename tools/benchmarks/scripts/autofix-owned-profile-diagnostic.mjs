import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { elfTextSection, exactTextIdentity } from "./autofix-owned-profile-elf.mjs";

// This replay happens only after every measured pair. The original measured ELF
// is retained and never rebuilt or overwritten. Symbols receive no authority
// until the entire raw executable section and its address match exactly.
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
  diagnostic.text.qualified = exactTextIdentity(measuredBytes, diagnosticBytes);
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
    "all sized text symbols matching the profile module, CLI fix application, or owned edit types; identical address/size aliases share one disassembly";
  const selected = new Map();
  const section = diagnostic.text.qualified;
  for (const line of symbols.split(/\r?\n/u).filter(Boolean)) {
    const match = /^(.+) ([tTwW]) ([a-f0-9]+) ([a-f0-9]+)$/u.exec(line);
    if (
      !match ||
      !/(?:commands::lint::tests::edit_selection::profile|commands::lint::(?:apply_.*fixes|fix::AutofixDocument)|vize_l1::edit::(?:selection::)?(?:SelectedEdits|VersionedSource|EditSet))/u.test(
        match[1],
      )
    )
      continue;
    const address = Number.parseInt(match[3], 16);
    const size = Number.parseInt(match[4], 16);
    assert(Number.isSafeInteger(address) && Number.isSafeInteger(size) && size > 0);
    assert(
      address >= section.address && address - section.address <= section.bytes - size,
      "selected symbol is outside the authenticated executable section",
    );
    const key = `${address.toString(16)}-${size.toString(16)}`;
    const entry = selected.get(key) ?? { address, size, symbols: [] };
    entry.symbols.push(match[1]);
    selected.set(key, entry);
  }
  assert(selected.size > 0, "no owned autofix symbols survived in the exact-code diagnostic");
  diagnostic.functions = [];
  for (const [key, entry] of selected) {
    const label = `symbolized-function-${key}`;
    execute(label, "objdump", [
      "--disassemble",
      "--demangle=rust",
      `--start-address=0x${entry.address.toString(16)}`,
      `--stop-address=0x${(entry.address + entry.size).toString(16)}`,
      binary,
    ]);
    diagnostic.functions.push({ ...entry, disassembly: `${label}.stdout` });
    record(diagnostic);
  }
  diagnostic.validated = true;
  record(diagnostic);
  return diagnostic;
}
