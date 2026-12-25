import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export function generatorFixture(root: string) {
  const cwd = mkdtempSync(path.join(tmpdir(), "vize-slot-export-generator-"));
  const publicFiles = ["ts", "mts", "cts"].map(
    (extension) => `cli/npm/vize/virtual-ts.d.${extension}`,
  );
  const slotFile = "cli/npm/vize/virtual-ts-slots.d.ts";
  const files = [
    "cli/npm/vize/scripts/generate-content-mapper-types.ts",
    "cli/npm/vize/scripts/component-raw-prop-exports.ts",
    "cli/npm/vize/scripts/slot-family-exports.ts",
    "cli/npm/vize/scripts/slot-payload-exports.ts",
    "cli/npm/vize/scripts/component-contract-exports.ts",
    "typechecker/typechecker/src/virtual_ts/scope/component_slots.rs",
    "cli/npm/vize/scripts/emit-inference-exports.ts",
    "cli/npm/vize/scripts/listener-argument-exports.ts",
    "cli/npm/vize/scripts/instance-prop-exports.ts",
    "cli/npm/vize/virtual-ts-instance-props.d.ts",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    "cli/npm/vize/virtual-ts-emits.d.ts",
    "cli/npm/vize/virtual-ts-listeners.d.ts",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/emit-inference.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/shared-emit-inference.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/listener-args.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/shared-listener-args.d.ts.txt",
    "cli/npm/vize/package.json",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/core-types.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/vue3-types.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/shared-prop-keys.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/component_prop_helpers.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/content-mapper-type-imports.d.ts.txt",
    "cli/npm/vize/generated/content-mapper-types.d.ts",
    "cli/npm/vize/virtual-ts-globals.d.ts",
    "cli/npm/vize/virtual-ts-patterns.d.ts",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/emit-overloads.d.ts.txt",
    "cli/npm/vize/virtual-ts-emit-overloads.d.ts",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/slot-resolver.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/shared-slot-resolver.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/slot-payload.d.ts.txt",
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/shared-slot-payload.d.ts.txt",
    ...publicFiles,
    slotFile,
  ];
  for (const file of files) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    copyFileSync(path.join(root, file), path.join(cwd, file));
  }
  symlinkSync(path.join(root, "node_modules"), path.join(cwd, "node_modules"), "dir");
  symlinkSync(
    path.join(root, "cli/npm/vize/node_modules"),
    path.join(cwd, "cli/npm/vize/node_modules"),
    "dir",
  );
  return {
    cwd,
    run: (check = true) =>
      spawnSync(
        process.execPath,
        ["cli/npm/vize/scripts/generate-content-mapper-types.ts", ...(check ? ["--check"] : [])],
        { cwd, encoding: "utf8", timeout: 30_000 },
      ),
    cleanup: () => rmSync(cwd, { recursive: true, force: true }),
  };
}
