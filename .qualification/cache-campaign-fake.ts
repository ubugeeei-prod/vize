/** Strict-checked CLI test fixture, loaded by a two-line temporary executable. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { packet, type Packet } from "./cache-campaign-packet.ts";
import { exactKeys, object } from "./cache-campaign-schema.ts";

const behaviors = [
  "normal",
  "stderr",
  "wrong-packet",
  "invalid-receipt",
  "auth-rewrites-buildinfo",
  "auth-rewrites-receipt",
  "malformed-default",
] as const;
export type FixtureBehavior = (typeof behaviors)[number];
interface FixtureConfiguration {
  behavior: FixtureBehavior;
  packet: Packet;
  summary: string;
}

function configuration(): FixtureConfiguration {
  const path = new URL(import.meta.url).searchParams.get("fixture");
  assert(path, "fake CLI fixture configuration URL missing");
  const value: unknown = JSON.parse(readFileSync(new URL(path), "utf8"));
  object(value, "fake CLI configuration must be an object");
  exactKeys(value, ["behavior", "packet", "summary"], "unknown fake CLI configuration fields");
  assert(
    typeof value.behavior === "string" && behaviors.some((behavior) => behavior === value.behavior),
    "unknown fake CLI behavior",
  );
  assert(typeof value.summary === "string");
  return {
    behavior: value.behavior as FixtureBehavior,
    packet: packet(JSON.stringify(value.packet)),
    summary: value.summary,
  };
}

const config = configuration();
const executable = process.argv[1];
assert(executable, "fake CLI executable path missing");
const root = process.env.VIZE_CANON_CACHE_ROOT;
assert(root, "fake CLI cache root missing");
const json = process.argv.includes("--format");
const key = createHash("sha256").update(realpathSync(executable)).digest("hex");
const buildInfo = key + (config.behavior === "auth-rewrites-buildinfo" && json ? ":rewritten" : "");
const receiptKey = key + (config.behavior === "auth-rewrites-receipt" && json ? ":rewritten" : "");
writeFileSync(join(root, "program.tsbuildinfo"), buildInfo);
writeFileSync(
  join(root, "program.receipt.tsbuildinfo"),
  config.behavior === "invalid-receipt"
    ? "invalid receipt JSON"
    : JSON.stringify({ key: receiptKey }),
);
if (config.behavior === "stderr") process.stderr.write("unexpected stderr\n");
const stdout = json
  ? `${JSON.stringify(config.packet)}\n`
  : config.behavior === "malformed-default"
    ? "malformed reporting\n"
    : config.summary;
process.stdout.write(stdout);
process.exitCode = config.packet.errorCount ? 1 : 0;
