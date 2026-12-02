import type { BenchmarkSnapshot, PortableSnapshot } from "./benchmark-types.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { format } from "oxfmt";
import { showcaseSources } from "./benchmark-showcase.ts";
import { validatePortable } from "./publish-portable.ts";
import { validatePublishedSnapshot } from "./published-snapshot-validation.mjs";
import { RESULT_PATH } from "./published-snapshot-render.mjs";

export async function prepareShowcase(
  data: BenchmarkSnapshot,
  read: (path: string) => string,
): Promise<Map<string, string>> {
  const records = new Map<string, string>();
  const portable = ["linux", "darwin", "win32"].map((platform) => {
    const path = `tools/benchmarks/results/portable-public-${platform}.json`;
    const lockPath = path.replace(/\.json$/, "/package-lock.json");
    const json = read(path);
    const lock = read(lockPath);
    records.set(path, json);
    records.set(lockPath, lock);
    return validatePortable(JSON.parse(json) as PortableSnapshot, lock);
  });
  for (const [path, source] of showcaseSources(data, portable)) {
    if (!path.endsWith(".md")) records.set(path, source);
    else {
      const result = await format(path, source);
      if (result.errors.length)
        throw new Error(`benchmark showcase: ${path}: ${JSON.stringify(result.errors)}`);
      records.set(path, result.code);
    }
  }
  return records;
}

export async function publishShowcase({ check = false }: { check?: boolean } = {}): Promise<
  string[]
> {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const read = (path: string) => readFileSync(resolve(root, path), "utf8");
  const data = validatePublishedSnapshot(JSON.parse(read(RESULT_PATH)));
  const records = await prepareShowcase(data, read);
  const changed = [...records].filter(
    ([path, source]) => !existsSync(resolve(root, path)) || read(path) !== source,
  );
  if (check && changed.length)
    throw new Error(
      `benchmark showcase: stale generated files: ${changed.map(([path]) => path).join(", ")}`,
    );
  if (!check)
    for (const [path, source] of changed) {
      mkdirSync(dirname(resolve(root, path)), { recursive: true });
      writeFileSync(resolve(root, path), source);
    }
  return changed.map(([path]) => path);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const changed = await publishShowcase({ check: process.argv.includes("--check") });
  console.log(`${changed.length} showcase files updated.`);
}
