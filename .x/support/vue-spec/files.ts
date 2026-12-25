import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** The first line of every generated file. */
export const SOURCE_NOTE = "// Written by .x/commands/generate/vue-spec.ts. Do not edit.\n";

export function pkl(root: string, args: readonly string[]): string {
  // `pkl` is a dependency of the CLI package, so pnpm links it only there.
  const local = path.join(root, "cli/npm/vize/node_modules/.bin/pkl");
  const command = process.env.PKL ?? (fs.existsSync(local) ? local : "pkl");
  return execFileSync(command, ["eval", ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
}

export function filesBelow(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((file) => fs.statSync(path.join(directory, file)).isFile())
    .map((file) => file.split(path.sep).join("/"));
}

/** Makes `directory` hold exactly `files`, or lists what differs when checking. */
export function sync(
  directory: string,
  files: Map<string, string>,
  present: string[],
  check: boolean,
) {
  const extra = present.filter((file) => !files.has(file));
  const stale = [...files.keys()].filter((file) => {
    const target = path.join(directory, file);
    return !fs.existsSync(target) || fs.readFileSync(target, "utf8") !== files.get(file);
  });
  if (!check) {
    for (const file of stale) {
      fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
      fs.writeFileSync(path.join(directory, file), files.get(file)!);
    }
    for (const file of extra) fs.rmSync(path.join(directory, file));
  }
  return [...stale, ...extra];
}
