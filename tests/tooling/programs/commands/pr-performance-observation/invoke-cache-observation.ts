import { fileURLToPath } from "node:url";
import {
  observationEnvironment,
  runObservation,
} from "../../../../../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

const [cwd, rawDir] = process.argv.slice(2);
if (!cwd || !rawDir) throw new Error("expected cwd and raw evidence directory");
runObservation({
  executable: process.execPath,
  args: [fileURLToPath(new URL("./observe-cache-state.ts", import.meta.url))],
  cwd,
  env: observationEnvironment(1),
  rawDir,
  timeoutMs: 2000,
});
