import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/** Only for original captures that require the 7.0.2 provider. */
export function historicalChecker(root: string) {
  const suffix = `${process.platform}-${process.arch}`;
  const directory = fs.realpathSync(
    path.join(root, "tests/node_modules", `historical-checker-${suffix}`),
  );
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
  assert.equal(manifest.name, `@typescript/typescript-${suffix}`, "historical checker package");
  assert.equal(manifest.version, "7.0.2", "historical checker version");
  const executable = fs.realpathSync(
    path.join(directory, "lib", process.platform === "win32" ? "tsc.exe" : "tsc"),
  );
  assert.equal(path.dirname(path.dirname(executable)), directory, "historical checker owner");
  fs.accessSync(executable, fs.constants.X_OK);
  return { directory, executable, manifest };
}
