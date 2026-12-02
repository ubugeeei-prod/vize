// Sample one command's process tree; GOMAXPROCS is not an OS-thread cap.
import assert from "node:assert/strict";
import fs from "node:fs";
import { setTimeout } from "node:timers/promises";

assert.equal(process.platform, "linux");
const root = Number(process.argv[2]);
const output = process.argv[3]!;
const empty = () => ({
  tree_rss_kib: 0,
  tree_threads: 0,
  native_rss_kib: 0,
  native_threads: 0,
  native_processes: 0,
});
const peaks = empty();
type Actor = {
  pid: number;
  parent: number;
  executable: string;
  GOMAXPROCS: string | null;
  peak_rss_kib: number;
  peak_threads: number;
};
const actors = new Map<string, Actor>();
let samples = 0;
while (fs.existsSync(`/proc/${root}`)) {
  const rows = new Map<number, { parent: number; start: string }>();
  for (const pid of fs.readdirSync("/proc")) {
    if (!/^\d+$/u.test(pid)) continue;
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      const fields = stat
        .slice(stat.lastIndexOf(")") + 1)
        .trim()
        .split(/\s+/u);
      const parent = Number(fields[1]);
      if (Number.isInteger(parent) && fields[19])
        rows.set(Number(pid), { parent, start: fields[19] });
    } catch {
      // Process exit between enumeration and reading is expected.
    }
  }
  const descendants = new Set([root]);
  for (;;) {
    const before = descendants.size;
    for (const [pid, { parent }] of rows) if (descendants.has(parent)) descendants.add(pid);
    if (descendants.size === before) break;
  }
  const sample = empty();
  for (const pid of descendants) {
    try {
      const status = Object.fromEntries(
        fs
          .readFileSync(`/proc/${pid}/status`, "utf8")
          .split("\n")
          .filter((line) => line.includes(":"))
          .map((line) => {
            const colon = line.indexOf(":");
            return [line.slice(0, colon), line.slice(colon + 1).trim()];
          }),
      );
      const rss = Number.parseInt(status.VmRSS ?? "0", 10);
      const threads = Number.parseInt(status.Threads ?? "0", 10);
      sample.tree_rss_kib += rss;
      sample.tree_threads += threads;
      const executable = fs.readlinkSync(`/proc/${pid}/exe`);
      if (!executable.includes("/@typescript/") || !executable.endsWith("/lib/tsc")) continue;
      const row = rows.get(pid);
      if (!row) continue;
      sample.native_rss_kib += rss;
      sample.native_threads += threads;
      sample.native_processes++;
      const identity = `${pid}:${row.start}`;
      let actor = actors.get(identity);
      if (!actor) {
        const values = fs.readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
        const budget = values.find((value) => value.startsWith("GOMAXPROCS="));
        actor = {
          pid,
          parent: row.parent,
          executable,
          GOMAXPROCS: budget?.slice("GOMAXPROCS=".length) ?? null,
          peak_rss_kib: 0,
          peak_threads: 0,
        };
        actors.set(identity, actor);
      }
      actor.peak_rss_kib = Math.max(actor.peak_rss_kib, rss);
      actor.peak_threads = Math.max(actor.peak_threads, threads);
    } catch {
      // Races with exit, exec and reparenting leave this process unsampled.
    }
  }
  samples++;
  for (const key of Object.keys(peaks) as (keyof typeof peaks)[])
    peaks[key] = Math.max(peaks[key], sample[key]);
  await setTimeout(50);
}
fs.writeFileSync(
  output,
  JSON.stringify(
    {
      interval_ms: 50,
      samples,
      sampled_native_actors: actors.size,
      peaks,
      actors: [...actors.values()],
      limitations: [
        "Sampling can miss short-lived actors and peaks; distinct sampled PIDs do not establish concurrency.",
        "RSS sums shared resident pages; GOMAXPROCS limits Go execution parallelism, not OS threads.",
      ],
    },
    null,
    2,
  ),
  { flag: "wx" },
);
