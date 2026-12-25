import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { isEntrypoint } from "../../support/command-runtime.ts";
import { buildPackageRegistry } from "../../support/lib/package-registry.ts";
import { sourceLibraryPaths } from "../../support/lib/packages.ts";

/** Build a verified registry before replacing the package's previous distribution. */
export function writePackageRegistry(packageRoot: string): string {
  const root = path.resolve(packageRoot);
  const bundle = buildPackageRegistry(root);
  const temporary = mkdtempSync(path.join(root, ".registry-"));
  const destination = path.join(root, "registry");
  try {
    mkdirSync(path.join(temporary, "files"));
    for (const [file, bytes] of bundle.files) {
      const target = path.join(temporary, "files", file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    }
    writeFileSync(
      path.join(temporary, "registry.json"),
      `${JSON.stringify(bundle.manifest, null, 2)}\n`,
    );
    // This is generated output, never a consumer's owned source directory.
    rmSync(destination, { recursive: true, force: true });
    renameSync(temporary, destination);
    return path.join(destination, "registry.json");
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (isEntrypoint(import.meta.url)) {
  if (process.argv.length < 3)
    throw new Error("Usage: node tools/commands/lib/build.ts --all | <package-directory>...");
  const packages =
    process.argv[2] === "--all"
      ? sourceLibraryPaths.map((directory) =>
          path.resolve(import.meta.dirname, "../../..", directory),
        )
      : process.argv.slice(2);
  if (process.argv[2] === "--all" && process.argv.length > 3)
    throw new Error("--all does not accept package paths");
  for (const packageRoot of packages) {
    console.log(path.relative(process.cwd(), writePackageRegistry(packageRoot)));
  }
}
