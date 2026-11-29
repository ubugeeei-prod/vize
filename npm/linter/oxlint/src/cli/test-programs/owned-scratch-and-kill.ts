import fs from "node:fs";
import { createOwnedScratch } from "../owned-scratch.ts";

const root = process.argv[2];
if (root === undefined) throw new Error("owned scratch root argument is required");
const scratch = createOwnedScratch(root, "");
fs.writeFileSync(scratch + "/copy.vue", "<template />");
process.stdout.write(scratch);
process.kill(process.pid, "SIGKILL");
