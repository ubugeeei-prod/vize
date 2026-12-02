/** Static typed child process fixture; no product binary or synthetic ELF is executed. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runPreflightNative, type PreflightNativeOptions } from "./preflight-native.ts";

export const fixtureBuildInfo = "retained preflight fixture build-info bytes\n";
export const fixtureMalformedReceipt = "this is not a receipt\n";
export const fixtureStderr = "typed fixture stderr\n";

function main(): void {
  const root = process.env.VIZE_CANON_CACHE_ROOT,
    echo = process.env.VIZE_FIXTURE_ECHO;
  assert(root && echo);
  const behavior = process.env.VIZE_FIXTURE_BEHAVIOR ?? "valid";
  assert(["valid", "zero", "malformed-json", "malformed-cache", "sleep"].includes(behavior));
  const key = createHash("sha256").update(JSON.stringify(process.argv)).digest("hex");
  writeFileSync(join(root, "program.tsbuildinfo"), fixtureBuildInfo);
  writeFileSync(
    join(root, "program.receipt.tsbuildinfo"),
    behavior === "malformed-cache" ? fixtureMalformedReceipt : JSON.stringify({ key }),
  );
  writeFileSync(
    echo,
    JSON.stringify({ args: process.argv.slice(2), env: process.env, cwd: process.cwd() }),
  );
  const errors =
    behavior === "zero" ? [] : ["error:1:1 [TS2322] duplicate", "error:1:1 [TS2322] duplicate"];
  const value = {
    programs: [
      {
        compilerOptions: { strict: true, paths: { vue: ["/typed/mock/vue"] } },
        files: ["A.vue"],
        root: ".",
        tsconfig: "tsconfig.json",
      },
    ],
    warningCount: 0,
    errorCount: errors.length,
    fileCount: 1,
    files: [{ diagnostics: errors, file: "A.vue" }],
  };
  const stdout =
    behavior === "malformed-json"
      ? "{ malformed JSON bytes\n"
      : `${JSON.stringify(value, null, 3)}\n \n`;
  process.stdout.write(stdout);
  process.stderr.write(fixtureStderr);
  process.exitCode = errors.length ? 1 : 0;
  if (behavior === "sleep") setTimeout(() => {}, 60000);
}
async function dispatch(): Promise<void> {
  const path = process.argv[3];
  assert(path);
  try {
    const options = JSON.parse(readFileSync(path, "utf8")) as PreflightNativeOptions;
    const result = await runPreflightNative(options);
    process.stdout.write(
      JSON.stringify({
        ok: true,
        ...result,
        stdout: result.stdout.toString("base64"),
        stderr: result.stderr.toString("base64"),
      }),
    );
  } catch (error: unknown) {
    process.stdout.write(
      JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    );
  }
}
if (process.argv[1]?.endsWith("preflight-native-fixture.ts")) {
  if (process.argv[2] === "--invoke-wrapper") await dispatch();
  else main();
}
