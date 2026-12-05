import { PIN } from "./state.mjs";
import { executableAt } from "./contract.mjs";

export function cargo(role = "base") {
  const package_id = "path+file:///source/crates/vize_patina#0.474.0";
  const profile = { opt_level: "3", test: false, debug_assertions: false, overflow_checks: false };
  const example = {
    reason: "compiler-artifact",
    package_id,
    manifest_path: "/source/crates/vize_patina/Cargo.toml",
    target: {
      name: "markup_reuse_observer",
      kind: ["example"],
      src_path: "/source/crates/vize_patina/examples/markup_reuse_observer.rs",
    },
    profile,
    features: ["retained-tsrx"],
    fresh: false,
    executable: executableAt("/fresh"),
    filenames: [executableAt("/fresh")],
  };
  const library = {
    ...example,
    target: {
      name: "vize_patina",
      kind: ["lib"],
      src_path: "/source/crates/vize_patina/src/lib.rs",
    },
    executable: null,
    filenames: ["/fresh/libvize_patina.rlib"],
  };
  const dependency = {
    ...library,
    package_id: PIN.smallvec.package_id,
    manifest_path: "/cargo/registry/src/index/smallvec-1.16.3/Cargo.toml",
    target: {
      name: "smallvec",
      kind: ["lib"],
      src_path: "/cargo/registry/src/index/smallvec-1.16.3/src/lib.rs",
    },
    features: PIN.smallvec.features[role],
  };
  return [example, library, dependency, { reason: "build-finished", success: true }];
}
export function build(rows = cargo()) {
  return {
    status: 0,
    signal: null,
    error: null,
    stdout: rows.map(JSON.stringify).join("\n"),
    stderr:
      " Running `rustc --crate-name markup_reuse_observer -C opt-level=3 -C lto=thin -C codegen-units=16 --check-cfg cfg(markup_reuse_instrumented)`\n",
  };
}

export function elf() {
  const b = Buffer.alloc(128);
  Buffer.from([127, 69, 76, 70, 2, 1]).copy(b);
  b.writeUInt16LE(62, 18);
  return b;
}

export function census() {
  const good = {
    variants: Object.fromEntries(
      ["base", "head"].map((role) => [
        role,
        {
          metadata_validated: true,
          images: { metadata_validated: true },
          dependency: {
            package_id: PIN.smallvec.package_id,
            features: PIN.smallvec.features[role],
            archive: { sha256: PIN.smallvec.archive.sha256 },
          },
        },
      ]),
    ),
    attempts: ["base", "head"].map((role) => ({ role, builds: 1, status: "validated" })),
    commands: ["base", "head"].map((role) => ({
      label: `build-${role}-normal`,
      status: 0,
      signal: null,
      error: null,
    })),
  };
  return good;
}
