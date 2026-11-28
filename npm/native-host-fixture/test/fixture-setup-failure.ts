import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createNativeRefreshFixture,
  type NativeRefreshFixture,
} from "../scripts/refresh-fixture.ts";

const directory = mkdtempSync(path.join(os.tmpdir(), "vize-native-setup-failure-"));
const serverHandles = () =>
  process.getActiveResourcesInfo().filter((type) => type === "TCPServerWrap").length;
const before = serverHandles();
let fixture: NativeRefreshFixture | undefined;
let code: unknown = null;
mkdirSync(path.join(directory, "refresh-source.json"));
try {
  fixture = await createNativeRefreshFixture(directory, process.env.VIZE_NATIVE_HOST_COMPILER_PATH);
} catch (error) {
  code = error !== null && typeof error === "object" && "code" in error ? error.code : null;
} finally {
  await fixture?.close();
  rmSync(directory, { recursive: true, force: true });
}
await new Promise<void>((resolve) => setImmediate(resolve));
const after = serverHandles();
console.log(JSON.stringify({ code, before, after }));
if (code !== "EISDIR" || before !== after) process.exitCode = 1;
