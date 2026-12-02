import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import fs from "node:fs";
import path from "node:path";
import { record, save } from "./common.ts";
import type { Lifetime } from "./deadline.ts";
import { sessionMirror } from "./session-mirror.ts";

/** Node24's public child_process channel observes construction before spawn.
 * Wait for spawn, then prepend passive byte listeners before pipe data. */
export function installNativeObserver(
  owner: Lifetime,
  binary: string,
  directory: string,
): () => void {
  const expected = fs.realpathSync(binary);
  let sequence = 0;
  const listener = (payload: unknown) => {
    record(payload);
    const child: unknown = payload.process;
    assert.ok(child instanceof ChildProcess);
    child.once("spawn", () => {
      if (child.spawnargs[1] !== "lsp" || fs.realpathSync(child.spawnfile) !== expected) return;
      const output = path.join(directory, `${++sequence}-${child.pid ?? "unknown"}`);
      const failures: unknown[] = [];
      try {
        const mirror = sessionMirror({ process: child }, output, owner);
        const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
        save(path.join(output, "launch.json"), {
          pid: child.pid,
          executable: child.spawnfile,
          argv: child.spawnargs,
          observerPid: process.pid,
          transportReplaced: false,
        });
        const unregister = owner.register(
          `original-native-${process.pid}-${sequence}`,
          { pid: child.pid, executable: child.spawnfile, output },
          async (reason) => {
            try {
              save(path.join(output, "forced.json"), {
                reason,
                forcedCleanup: true,
                qualifies: false,
              });
            } catch (error) {
              failures.push(error);
            }
            child.kill("SIGKILL");
            let timeout: NodeJS.Timeout | undefined;
            try {
              await Promise.race([
                closed,
                new Promise<never>((_, reject) => {
                  timeout = setTimeout(
                    () => reject(new Error("original native process did not close after kill")),
                    5000,
                  );
                }),
              ]);
            } catch (error) {
              failures.push(error);
            } finally {
              clearTimeout(timeout);
            }
            try {
              await mirror.finish();
            } catch (error) {
              failures.push(error);
            }
            if (failures.length)
              throw new AggregateError(failures, "original native failure capture incomplete");
          },
        );
        child.once("close", () => {
          void mirror
            .finish()
            .catch((error) =>
              owner.terminate(`original native byte capture failed: ${String(error)}`),
            )
            .finally(unregister);
        });
      } catch (error) {
        child.kill("SIGKILL");
        void owner.terminate(`original native observer failed: ${String(error)}`);
      }
    });
  };
  subscribe("child_process", listener);
  return () => {
    unsubscribe("child_process", listener);
  };
}
