import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseInventory, renderInventory } from "../../support/security/development-inventory.ts";

const [output, ...extra] = process.argv.slice(2);
if (!output || extra.length) throw new Error("Usage: development-inventory.ts <output-directory>");
const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (!/^[0-9a-f]{40}$/.test(source)) throw new Error("Expected an immutable inventory source");
if (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== source)
  throw new Error("Inventory checkout differs from GITHUB_SHA");
const committedLock = execFileSync("git", ["show", "HEAD:pnpm-lock.yaml"], {
  maxBuffer: 16 * 1024 * 1024,
});
const actualLock = readFileSync("pnpm-lock.yaml");
if (!committedLock.equals(actualLock)) throw new Error("Inventory lock differs from source HEAD");
const lockHash = createHash("sha256").update(actualLock).digest("hex");
mkdirSync(output, { recursive: true });
writeFileSync(
  path.join(output, "source.json"),
  JSON.stringify(
    { source, lockHash, node: process.version, observedAt: new Date().toISOString() },
    null,
    2,
  ) + "\n",
);
const args = ["exec", "pnpm", "audit", "--audit-level", "low", "--json"];
const windows = process.platform === "win32";
const result = spawnSync(
  windows ? (process.env.ComSpec ?? "cmd.exe") : "vp",
  windows ? ["/d", "/s", "/c", "vp", ...args] : args,
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
writeFileSync(path.join(output, "pnpm-audit.stdout"), result.stdout ?? "");
writeFileSync(path.join(output, "pnpm-audit.stderr"), result.stderr ?? "");
if (result.error || result.signal)
  throw new Error("Audit process could not complete", { cause: result.error });
const inventory = parseInventory(JSON.parse(result.stdout), result.status);
const summary = renderInventory(inventory, source, lockHash);
writeFileSync(path.join(output, "summary.md"), summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(`Recorded advisory inventory for ${source}: ${JSON.stringify(inventory.counts)}`);
