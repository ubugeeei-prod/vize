// Shared setup for the editor end-to-end scenarios that drive a real
// `vize lsp` process (#3457). The VS Code extension host and the headless
// Neovim scenario both need the exact same workspace: the `real-vue` fixture,
// a `node_modules/vue` symlink so the type checker sees real Vue types, and a
// `vite.config.mjs` that pins the native TypeScript executable instead of
// relying on ambient discovery.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
export const vscodeExtensionPath = path.join(repositoryRoot, "language_tools", "editors", "vscode");
export const realVueFixturePath = path.join(
  vscodeExtensionPath,
  "test-fixtures",
  "extension-host",
  "real-vue",
);

/**
 * Materialize the `real-vue` fixture at `workspacePath` and wire it up for the
 * real server. Returns the workspace path so callers can chain.
 */
export function prepareRealVueWorkspace(
  workspacePath: string,
  { preserveExisting = false }: { readonly preserveExisting?: boolean } = {},
): string {
  if (!preserveExisting) {
    fs.rmSync(workspacePath, { force: true, recursive: true });
  }
  fs.mkdirSync(path.dirname(workspacePath), { recursive: true });
  fs.mkdirSync(workspacePath, { recursive: true });
  for (const entry of fs.readdirSync(realVueFixturePath)) {
    fs.cpSync(path.join(realVueFixturePath, entry), path.join(workspacePath, entry), {
      recursive: true,
    });
  }
  enableTsExtensionImports(path.join(workspacePath, "tsconfig.json"));
  fs.mkdirSync(path.join(workspacePath, "node_modules"), { recursive: true });
  fs.symlinkSync(
    resolveVuePackagePath(),
    path.join(workspacePath, "node_modules", "vue"),
    "junction",
  );
  fs.writeFileSync(
    path.join(workspacePath, "vite.config.mjs"),
    `export default ${JSON.stringify({ vue: { typeChecker: { corsaPath: resolveCorsaPath() } } }, null, 2)};\n`,
  );

  return workspacePath;
}

function enableTsExtensionImports(tsconfigPath: string): void {
  const parsed: unknown = JSON.parse(fs.readFileSync(tsconfigPath, "utf-8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw new Error(`${tsconfigPath} must contain a JSON object`);
  const tsconfig: Record<string, unknown> = { ...parsed };
  const options = tsconfig.compilerOptions;
  tsconfig.compilerOptions = {
    ...(typeof options === "object" && options !== null ? options : {}),
    allowImportingTsExtensions: true,
  };
  fs.writeFileSync(tsconfigPath, `${JSON.stringify(tsconfig, null, 2)}\n`);
}

/**
 * The real `vize` binary under test. CI builds it with `--profile ci` and
 * points `VIZE_SERVER_PATH` at the produced artifact; local runs fall back to
 * the conventional cargo target directories.
 */
export function resolveRealServerPath(): string {
  const exeName = process.platform === "win32" ? "vize.exe" : "vize";
  const configured = process.env.VIZE_SERVER_PATH?.trim();
  const candidates = configured
    ? [configured]
    : ["ci", "release", "debug"].map((profile) =>
        path.join(repositoryRoot, "target", profile, exeName),
      );

  // Always hand back an absolute path: callers spawn the binary with the
  // fixture workspace as the working directory, so a relative
  // `VIZE_SERVER_PATH` would otherwise resolve differently per caller.
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return path.resolve(candidate);
    }
  }

  throw new Error(
    `missing real vize server binary (checked ${candidates.join(", ")}). ` +
      "Build one with `cargo build --profile ci -p vize` or set VIZE_SERVER_PATH.",
  );
}

/**
 * Pin the native TypeScript executable that ships with the VS Code extension's
 * own TypeScript 7 platform package so `vite.config.mjs` never depends on
 * ambient discovery.
 */
export function resolveCorsaPath(): string {
  const extensionRequire = createRequire(path.join(vscodeExtensionPath, "package.json"));
  const platformPackages = [`@typescript/typescript-${process.platform}-${process.arch}`];
  const attempted: string[] = [];

  for (const platformPackage of platformPackages) {
    const platformManifestPath = resolveOptional(
      extensionRequire,
      `${platformPackage}/package.json`,
    );
    if (platformManifestPath === undefined) {
      attempted.push(`${platformPackage} (not installed)`);
      continue;
    }

    const tscPath = path.join(
      path.dirname(platformManifestPath),
      "lib",
      process.platform === "win32" ? "tsc.exe" : "tsc",
    );
    if (fs.existsSync(tscPath)) {
      return tscPath;
    }
    attempted.push(tscPath);
  }

  throw new Error(`missing TypeScript 7 runtime (checked ${attempted.join(", ")})`);
}

/** `require.resolve` that reports a missing package as `undefined`. */
function resolveOptional(resolver: NodeJS.Require, specifier: string): string | undefined {
  try {
    return resolver.resolve(specifier);
  } catch {
    return undefined;
  }
}

/**
 * The fixture workspace symlinks `node_modules/vue` to the repository's
 * installed Vue package, so the real type checker sees the same Vue type
 * surface as the app fixtures. pnpm keeps the package's dependencies next to
 * its real path, which keeps `@vue/*` resolution working through the symlink.
 */
export function resolveVuePackagePath(): string {
  const testsRequire = createRequire(path.join(repositoryRoot, "tests", "package.json"));

  try {
    return path.dirname(fs.realpathSync(testsRequire.resolve("vue/package.json")));
  } catch (error) {
    throw new Error(
      "could not resolve the repository vue install for the fixture workspace. " +
        `Run \`vp install\` at the repository root first. (${String(error)})`,
    );
  }
}
