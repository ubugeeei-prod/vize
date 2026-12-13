import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export function generatorFixture(root: string) {
  const cwd = mkdtempSync(path.join(tmpdir(), "vize-slot-export-generator-"));
  const publicFiles = ["ts", "mts", "cts"].map((extension) => `npm/cli/virtual-ts.d.${extension}`);
  const slotFile = "npm/cli/virtual-ts-slots.d.ts";
  const files = [
    "npm/cli/scripts/generate-content-mapper-types.ts",
    "npm/cli/scripts/component-raw-prop-exports.ts",
    "npm/cli/scripts/slot-family-exports.ts",
    "npm/cli/scripts/slot-payload-exports.ts",
    "npm/cli/scripts/component-contract-exports.ts",
    "crates/vize_canon/src/virtual_ts/scope/component_slots.rs",
    "npm/cli/scripts/emit-inference-exports.ts",
    "npm/cli/scripts/listener-argument-exports.ts",
    "npm/cli/scripts/instance-prop-exports.ts",
    "npm/cli/virtual-ts-instance-props.d.ts",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    "npm/cli/virtual-ts-emits.d.ts",
    "npm/cli/virtual-ts-listeners.d.ts",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/emit-inference.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/shared-emit-inference.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/listener-args.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/shared-listener-args.d.ts.txt",
    "npm/cli/package.json",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/core-types.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/vue3-types.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/shared-prop-keys.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/component_prop_helpers.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/content-mapper-type-imports.d.ts.txt",
    "npm/cli/generated/content-mapper-types.d.ts",
    "npm/cli/virtual-ts-globals.d.ts",
    "npm/cli/virtual-ts-patterns.d.ts",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/emit-overloads.d.ts.txt",
    "npm/cli/virtual-ts-emit-overloads.d.ts",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/slot-resolver.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/shared-slot-resolver.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/slot-payload.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/shared-slot-payload.d.ts.txt",
    ...publicFiles,
    slotFile,
  ];
  for (const file of files) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    copyFileSync(path.join(root, file), path.join(cwd, file));
  }
  symlinkSync(path.join(root, "node_modules"), path.join(cwd, "node_modules"), "dir");
  symlinkSync(
    path.join(root, "npm/cli/node_modules"),
    path.join(cwd, "npm/cli/node_modules"),
    "dir",
  );
  return {
    cwd,
    run: (check = true) =>
      spawnSync(
        process.execPath,
        ["npm/cli/scripts/generate-content-mapper-types.ts", ...(check ? ["--check"] : [])],
        { cwd, encoding: "utf8", timeout: 30_000 },
      ),
    cleanup: () => rmSync(cwd, { recursive: true, force: true }),
  };
}
