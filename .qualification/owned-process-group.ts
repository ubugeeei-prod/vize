/** Narrow 3fe group-probe/kill port. Only the spawning guardian calls these owned-PGID operations. */
import assert from "node:assert/strict";
export function probeOwnedGroup(pid: number): boolean {
  assert.ok(process.platform !== "win32" && Number.isSafeInteger(pid) && pid > 1);
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;
    throw error;
  }
}
export function signalOwnedGroup(pid: number, signal: NodeJS.Signals): void {
  assert.ok(process.platform !== "win32" && Number.isSafeInteger(pid) && pid > 1);
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
  }
}
