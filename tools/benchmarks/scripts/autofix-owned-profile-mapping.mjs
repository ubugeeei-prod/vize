import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { elfTextSection } from "./autofix-owned-profile-elf.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// The symbolized replay may place the identical complete .text bytes at a
// different VMA. Only a section-relative offset can then name the original
// measured instructions. All disassembly must still read the measured ELF.
export function mapTextSymbols(measured, diagnostic, symbols) {
  const original = elfTextSection(measured);
  const replay = elfTextSection(diagnostic);
  assert(original.bytes.equals(replay.bytes), "unqualified mapping: complete raw .text differs");
  assert(symbols.length > 0, "no diagnostic text symbols");
  const functions = symbols.map(({ address, size, names }) => {
    assert(Number.isSafeInteger(address) && Number.isSafeInteger(size) && size > 0);
    assert(
      Array.isArray(names) &&
        names.length > 0 &&
        names.every((name) => typeof name === "string" && name.length > 0),
    );
    const offset = address - replay.address;
    assert(
      offset >= 0 && offset <= replay.bytes.length - size,
      "diagnostic symbol is outside the authenticated text section",
    );
    const mapped = original.address + offset;
    assert(Number.isSafeInteger(mapped) && Number.isSafeInteger(mapped + size));
    assert(
      original.bytes
        .subarray(offset, offset + size)
        .equals(replay.bytes.subarray(offset, offset + size)),
    );
    return {
      names: [...names],
      offset,
      size,
      diagnostic_address: address,
      measured_address: mapped,
    };
  });
  const identity = (bytes, section) => ({
    elf_bytes: bytes.length,
    elf_sha256: sha256(bytes),
    text_address: section.address,
    text_bytes: section.bytes.length,
    text_sha256: sha256(section.bytes),
  });
  return {
    schema: "vize.autofix.text-offset-symbol-map.v1",
    scope: "identical complete text bytes; symbol offsets name ranges in the measured ELF only",
    measured: identity(measured, original),
    diagnostic: identity(diagnostic, replay),
    address_delta: replay.address - original.address,
    functions,
  };
}
