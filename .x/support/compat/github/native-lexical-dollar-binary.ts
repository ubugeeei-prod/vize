import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const packet = JSON.parse(readFileSync(process.argv[2], "utf8")) as {
  testBinaries: Record<string, { path: string } | undefined>;
};
const binary = packet.testBinaries[process.argv[3] ?? ""]?.path;
assert.ok(typeof binary === "string" && binary, "name the phase whose tests run");
console.log(binary);
