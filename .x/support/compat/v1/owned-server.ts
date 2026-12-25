import type { ChildProcess } from "node:child_process";

const SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
const servers = new Map<ChildProcess, () => string>();
let watching = false;

/**
 * Ends a server together with this process. A signal skips `finally`, and a
 * parent that was killed can not pass one on, so its end is noticed here.
 */
export function ownServer(server: ChildProcess, log: () => string): void {
  servers.set(server, log);
  server.once("close", () => servers.delete(server));
  if (watching) return;
  watching = true;
  const stop = (reason: string) => {
    for (const [running, output] of servers) {
      running.kill("SIGKILL");
      console.error(`a server was stopped by ${reason}: ${output()}`);
    }
    process.exit(1);
  };
  for (const signal of SIGNALS) process.once(signal, stop);
  const parent = process.ppid;
  setInterval(() => {
    if (process.ppid !== parent) stop("the end of its parent");
  }, 1_000).unref();
}
