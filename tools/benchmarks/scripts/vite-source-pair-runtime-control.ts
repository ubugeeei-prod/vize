import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Runtime, Interrupted } from "./vite-source-pair-runtime.ts";
import { Preparation } from "./vite-source-pair-prepare-source.ts";
import { write } from "./vite-source-pair-data.ts";

const [mode, directory] = process.argv.slice(2),
  self = fileURLToPath(import.meta.url);
if (mode === "leaf") await new Promise((resolve) => setTimeout(resolve, 30_000));
else if (mode === "child") {
  const grandchild = spawn(process.execPath, [self, "leaf"], { stdio: "ignore" });
  write(path.join(directory, "pids.json"), {
    pid: process.pid,
    grandchild: grandchild.pid,
    group: Number(
      execFileSync("ps", ["-o", "pgid=", "-p", String(process.pid)], { encoding: "utf8" }).trim(),
    ),
    batch: process.env.BATCH ?? null,
    override: process.env.NAPI_RS_NATIVE_LIBRARY_PATH ?? null,
    wasi: process.env.NAPI_RS_FORCE_WASI ?? null,
    dump: process.env.DUMP ?? null,
  });
  await new Promise((resolve) => setTimeout(resolve, 30_000));
} else {
  const output = path.join(directory, "receipts");
  fs.mkdirSync(output);
  const preparation = mode === "prepare" ? new Preparation(output, directory) : undefined;
  const runtime = preparation?.runtime ?? new Runtime(output, 1);
  try {
    const command = [self, "child", directory];
    if (preparation) await preparation.run(process.execPath, command, directory, "signal-control");
    else await runtime.run([process.execPath, ...command], directory, "signal-control", {}, false);
  } catch (error: unknown) {
    process.exitCode = error instanceof Interrupted ? error.exitCode : 1;
  } finally {
    await runtime.close();
  }
}
