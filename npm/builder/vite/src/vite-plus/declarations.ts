import { readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse, type ParseError } from "jsonc-parser";
import type { VizePackOptions, VizeTaskConfig } from "./types.ts";
import { resolveConfigExport } from "../config.ts";
import { createOwnedScratch } from "./owned-scratch.ts";
import { runNative } from "./runner.ts";

/** Keep authored tsconfigs untouched, including maps and project references. */
export async function emitDeclarations(
  options: VizePackOptions,
  metadata: VizeTaskConfig,
  check: (args: string[]) => Promise<number> = (args) => runNative("check", args, metadata),
) {
  const config = metadata.config
    ? await resolveConfigExport(metadata.config, { command: "check", mode: "production" })
    : undefined;
  let scratch: string | undefined;
  const copies = new Map<string, string>();
  async function withMaps(file: string, directory: string): Promise<string> {
    file = path.resolve(file);
    if ((await stat(file)).isDirectory()) file = path.join(file, "tsconfig.json");
    const known = copies.get(file);
    if (known) return known;
    const errors: ParseError[] = [];
    const source = parse(await readFile(file, "utf8"), errors, { allowTrailingComma: true });
    if (errors.length || !source || typeof source !== "object") {
      throw new Error(`Invalid TypeScript config: ${file}`);
    }
    const temporary = path.join(directory, `tsconfig-${copies.size}.json`);
    copies.set(file, temporary);
    // One at a time: a failing reference leaves no write running when the scratch goes.
    const references: { path: string }[] | undefined = source.references ? [] : undefined;
    for (const reference of source.references ?? [])
      references?.push({
        ...reference,
        path: await withMaps(path.resolve(path.dirname(file), reference.path), directory),
      });
    await writeFile(
      temporary,
      JSON.stringify({
        extends: file,
        compilerOptions: { declaration: true, declarationMap: options.declarationMap },
        references,
      }),
      { flag: "wx", mode: 0o600 },
    );
    return temporary;
  }
  try {
    let tsconfig = options.tsconfig ?? config?.typeChecker?.tsconfig ?? "tsconfig.json";
    if (options.declarationMap !== undefined) {
      scratch = await createOwnedScratch();
      tsconfig = await withMaps(tsconfig, scratch);
    }
    const args = ["--declaration", "--tsconfig", tsconfig];
    if (options.declarationDir)
      args.push("--declaration-dir", path.resolve(options.declarationDir));
    const status = await check(args);
    if (status !== 0) throw new Error(`Vize declaration generation failed (exit ${status})`);
  } finally {
    // Windows can report a just-closed file as busy for a moment.
    if (scratch) await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
