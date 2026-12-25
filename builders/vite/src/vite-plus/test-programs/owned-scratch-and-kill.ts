import fs from "node:fs";
import path from "node:path";

import { createOwnedScratch } from "../owned-scratch.ts";

// Dies like a task killed mid-run: its scratch directory stays behind.
const scratch = await createOwnedScratch(process.argv[2]);
fs.writeFileSync(path.join(scratch, "tsconfig-0.json"), "{}");
fs.writeSync(1, scratch);
process.kill(process.pid, "SIGKILL");
