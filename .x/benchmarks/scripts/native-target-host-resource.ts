/** Bounded, read-only resource breadcrumbs; never infer an OOM verdict from exit137. */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function resourceBreadcrumb(
  file: string,
  phase: string,
  extra: Record<string, unknown> = {},
): void {
  const files: Record<string, string | { error: string }> = {};
  for (const source of [
    "/proc/self/status",
    "/proc/self/cgroup",
    "/sys/fs/cgroup/memory.current",
    "/sys/fs/cgroup/memory.max",
    "/sys/fs/cgroup/memory.peak",
    "/sys/fs/cgroup/memory.events",
  ]) {
    try {
      const fd = fs.openSync(source, "r");
      try {
        const buffer = Buffer.alloc(16 << 10),
          count = fs.readSync(fd, buffer, 0, buffer.length, 0);
        files[source] = buffer.subarray(0, count).toString("utf8");
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      files[source] = { error: (error as NodeJS.ErrnoException).code ?? "unknown" };
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(
    file,
    JSON.stringify({
      at: new Date().toISOString(),
      pid: process.pid,
      phase,
      memoryUsage: process.memoryUsage(),
      files,
      ...extra,
    }) + "\n",
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2] || !process.argv[3])
    throw new Error("resource output and phase are required");
  resourceBreadcrumb(process.argv[2], process.argv[3]);
}
