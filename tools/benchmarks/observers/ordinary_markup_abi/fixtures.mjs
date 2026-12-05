import { PIN, EXAMPLE, TARGETS, hash } from "./state.mjs";
import { validateBuild } from "./build-contract.mjs";
export function elf(arch) {
  const bits = TARGETS[arch].bits,
    header = bits === 64 ? 64 : 52,
    ph = bits === 64 ? 56 : 32,
    bytes = Buffer.alloc(header + ph + 1);
  Buffer.from([127, 69, 76, 70, bits === 64 ? 2 : 1, 1, 1]).copy(bytes);
  bytes.writeUInt16LE(3, 16);
  bytes.writeUInt16LE(TARGETS[arch].machine, 18);
  bytes.writeUInt32LE(1, 20);
  if (bits === 64) {
    bytes.writeBigUInt64LE(BigInt(header), 32);
    bytes.writeUInt16LE(header, 52);
    bytes.writeUInt16LE(ph, 54);
    bytes.writeUInt16LE(1, 56);
    bytes.writeUInt32LE(1, header);
    bytes.writeUInt32LE(5, header + 4);
    bytes.writeBigUInt64LE(BigInt(bytes.length), header + 32);
    bytes.writeBigUInt64LE(BigInt(bytes.length), header + 40);
  } else {
    bytes.writeUInt32LE(header, 28);
    bytes.writeUInt16LE(header, 40);
    bytes.writeUInt16LE(ph, 42);
    bytes.writeUInt16LE(1, 44);
    bytes.writeUInt32LE(1, header);
    bytes.writeUInt32LE(bytes.length, header + 16);
    bytes.writeUInt32LE(bytes.length, header + 20);
    bytes.writeUInt32LE(5, header + 24);
  }
  return bytes;
}
export function fixture(variant) {
  const source_root = `/sources/${variant.role}`,
    target_root = `/targets/${variant.id}`,
    triple = TARGETS[variant.arch].triple,
    executable = `${target_root}/${triple}/ci-opt/${variant.layout ? "deps/vize_patina-unit" : `examples/${EXAMPLE}`}`,
    runtime = `/retained/${variant.id}.elf`,
    bytes = elf(variant.arch);
  const profile = {
    opt_level: "3",
    test: variant.layout,
    debug_assertions: false,
    overflow_checks: false,
    debuginfo: 0,
  };
  const owning = {
    reason: "compiler-artifact",
    fresh: false,
    package_id: `path+file://${source_root}/crates/vize_patina#0.0.0`,
    manifest_path: `${source_root}/crates/vize_patina/Cargo.toml`,
    features: [],
    profile,
    target: {
      name: variant.layout ? "vize_patina" : EXAMPLE,
      kind: [variant.layout ? "lib" : "example"],
      crate_types: [variant.layout ? "lib" : "bin"],
      src_path: `${source_root}/crates/vize_patina/${variant.layout ? "src/lib.rs" : `examples/${EXAMPLE}/main.rs`}`,
    },
    executable,
  };
  const smallvec = {
    reason: "compiler-artifact",
    fresh: false,
    package_id: PIN.smallvec.package_id,
    manifest_path: "/cargo/registry/src/index/smallvec-1.16.3/Cargo.toml",
    features: PIN.smallvec.features[variant.role],
    profile: { ...profile, test: false },
    target: {
      name: "smallvec",
      kind: ["lib"],
      crate_types: ["lib"],
      src_path: "/cargo/registry/src/index/smallvec-1.16.3/src/lib.rs",
    },
    executable: null,
  };
  const library = {
    ...owning,
    executable: null,
    profile: { ...profile, test: false },
    target: {
      name: "vize_patina",
      kind: ["lib"],
      crate_types: ["lib"],
      src_path: `${source_root}/crates/vize_patina/src/lib.rs`,
    },
  };
  const line = (name, test, cfg) =>
    `Running \x60/toolchains/1.100.0-x86_64-unknown-linux-gnu/bin/rustc --crate-name ${name} --target ${triple} -C opt-level=3 -C lto=thin -C codegen-units=16${test ? " --test" : ""}${cfg ? " --cfg ordinary_markup_abi_instrumented" : ""}\x60`;
  const stderr = [
    ...(!variant.layout ? [line("vize_patina", false, false)] : []),
    line(variant.layout ? "vize_patina" : EXAMPLE, variant.layout, variant.mode === "instrumented"),
  ].join("\n");
  const records = [
      smallvec,
      ...(!variant.layout ? [library] : []),
      owning,
      { reason: "build-finished", success: true },
    ],
    binding = {
      id: variant.id,
      sha: PIN[variant.role].sha,
      tree: PIN[variant.role].tree,
      source_root,
      target_root,
      executable,
      runtime,
      elf_sha256: hash(bytes),
    };
  return { variant, records, stderr, binding, bytes };
}
export function build(variant) {
  const row = fixture(variant);
  return validateBuild(row.variant, row.records, row.stderr, row.binding, row.bytes);
}
export function raw(value) {
  return {
    row: { status: 0, error: null, signal: null, child_pid: 1234 },
    stdout: JSON.stringify(value) + "\n",
    stderr: "",
  };
}
export function publicLayout(build) {
  return {
    requirements: { bytes: build.role === "base" ? 3 : 5, align: 1, offsets: [0, 1, 2] },
    ranked: { bytes: build.bits === 64 ? 48 : 24, align: build.bits / 8 },
  };
}
export function common(build, case_, command) {
  return {
    schema: 1,
    observer: "ordinary-markup-abi",
    command,
    case_id: case_.id,
    case: case_,
    pointer_bits: build.bits,
    allocator: build.mode === "instrumented" ? "counting-system" : "system",
    instrumented: build.mode === "instrumented",
    executable: build.runtime,
    public_layout: publicLayout(build),
  };
}
