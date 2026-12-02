/** Complete process and native-byte retention precedes interpretation. */
import fs from "node:fs";
import path from "node:path";
import type { SpawnSyncReturns } from "node:child_process";
import { save, sha } from "./protocol.ts";
import { retainNativeCache } from "./cache-evidence.ts";
export function retainAttempt(
  output: string,
  cache: string,
  metadata: Record<string, unknown>,
  result: Pick<SpawnSyncReturns<Buffer>, "status" | "signal" | "error" | "stdout" | "stderr">,
): { stdout: Buffer; stderr: Buffer; native: ReturnType<typeof retainNativeCache> } {
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(output, "stdout.json"), stdout);
  fs.writeFileSync(path.join(output, "stderr.txt"), stderr);
  save(path.join(output, "process.json"), {
    ...metadata,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
  });
  return { stdout, stderr, native: retainNativeCache(cache, path.join(output, "cache-after")) };
}
