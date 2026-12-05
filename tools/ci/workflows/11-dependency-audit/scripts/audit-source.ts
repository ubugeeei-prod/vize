import { execFileSync } from "node:child_process";

const source = process.env.AUDIT_SOURCE_SHA ?? "";
if (!/^[0-9a-f]{40}$/.test(source)) {
  throw new Error("AUDIT_SOURCE_SHA must be an immutable 40-character lowercase commit SHA");
}

const mode = process.argv[2];
if (mode === "verify") {
  const actual = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (actual !== source)
    throw new Error(`Audit checkout mismatch: expected ${source}, got ${actual}`);
} else if (mode !== "validate") {
  throw new Error("Expected validate or verify mode");
}
console.log(`Dependency audit source: ${source} (${mode})`);
