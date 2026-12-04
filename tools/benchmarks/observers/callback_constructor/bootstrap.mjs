import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { preflight } from "./preflight.mjs";
const evidence = `${process.env.GITHUB_WORKSPACE}/callback-constructor-evidence`;
mkdirSync(evidence, { recursive: false });
writeFileSync(`${evidence}/bootstrap.json`, JSON.stringify({ event: process.env.GITHUB_EVENT_NAME, driver_sha: process.env.DRIVER_SHA, base_sha: process.env.BASE_SHA, head_sha: process.env.HEAD_SHA, run_id: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, started_at: new Date().toISOString() }, null, 2)+"\n");
preflight(process.env, JSON.parse(readFileSync(new URL("reviewed-head.json", import.meta.url), "utf8")));
