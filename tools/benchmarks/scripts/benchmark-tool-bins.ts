import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const benchDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(benchDir, "../../..");

export function resolveWorkspaceBin(name: string): string {
  if (name === "vue-tsc" && process.env.VIZE_TOOL_BENCH_VUE_TSC) {
    const pinned = resolve(process.env.VIZE_TOOL_BENCH_VUE_TSC);
    if (!existsSync(pinned)) throw new Error(`Pinned vue-tsc not found: ${pinned}`);
    return pinned;
  }
  const suffixes = process.platform === "win32" ? ["", ".cmd", ".ps1"] : [""];
  const candidates = [
    join(rootDir, "node_modules", ".bin", name),
    join(benchDir, "node_modules", ".bin", name),
    join(rootDir, "npm", "framework/nuxt", "node_modules", ".bin", name),
  ];
  for (const candidate of candidates) {
    for (const suffix of suffixes) {
      const bin = `${candidate}${suffix}`;
      if (existsSync(bin)) {
        return bin;
      }
    }
  }
  throw new Error(`Could not resolve ${name} from workspace node_modules/.bin`);
}

/** Same lookup as resolveWorkspaceBin, but null instead of throwing: a tool
 * that is not installed records a null version rather than failing the run. */
export function optionalWorkspaceBin(name: string): string | null {
  try {
    return resolveWorkspaceBin(name);
  } catch {
    return null;
  }
}
