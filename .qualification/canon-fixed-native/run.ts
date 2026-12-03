import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { capture } from "./capture.ts";
import { json, plan, selected } from "./inventory.ts";

const root = fs.realpathSync(process.cwd()),
  driver = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.join(process.env.RUNNER_TEMP ?? "", "canon-fixed-native-evidence");
assert(path.isAbsolute(evidence));
fs.mkdirSync(evidence, { recursive: true });
const deadline = Number(process.env.VIZE_FIXED_NATIVE_DEADLINE_MS);
assert(Number.isSafeInteger(deadline) && deadline <= Date.now() + 17 * 60_000);
const finalDeadline = deadline + 2 * 60_000;
const p = plan(json(path.join(driver, "plan.json")));
const corsa = path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc");
const env: NodeJS.ProcessEnv = {
  ...process.env,
  VIZE_TEST_REQUIRE_TSGO: "1",
  INSTA_UPDATE: "new",
  INSTA_FORCE_PASS: "0",
  CORSA_PATH: corsa,
};
delete env.VIZE_TEST_DISABLE_TSGO;
const cancel = new AbortController();
process.once("SIGTERM", () => cancel.abort());
process.once("SIGINT", () => cancel.abort());
const outcomes: { label: string; passed: boolean }[] = [];
let allDrained = true;
async function call(label: string, argv: string[], cwd = root, finalizing = false) {
  const result = await capture({
    evidence,
    label,
    argv,
    cwd,
    env: { ...env, CARGO_MANIFEST_DIR: path.join(root, "crates/vize_canon") },
    deadline: finalizing ? finalDeadline : deadline,
    signal: finalizing ? undefined : cancel.signal,
  });
  outcomes.push({ label, passed: result.passed });
  allDrained &&= result.drained;
  console.log(`${label}: ${JSON.stringify(result)}`);
  // Raw files already exist and original exit/group state is sealed before mirroring.
  for (const suffix of ["stdout", "stderr"]) {
    const file = path.join(evidence, `${label}.${suffix}`);
    if (fs.statSync(file).size <= 64 * 1024 * 1024)
      for await (const chunk of fs.createReadStream(file)) process.stdout.write(chunk);
  }
  assert(allDrained, "unresolved owned group prevents further commands");
  return result.passed;
}
let failure: string | null = null;
try {
  assert(
    await call("admission", [
      process.execPath,
      path.join(driver, "verify.ts"),
      "admission",
      evidence,
    ]),
  );
  for (const [label, argv] of [
    ["rustc", ["rustc", "-Vv"]],
    ["cargo", ["cargo", "-Vv"]],
    ["nextest", ["cargo", "nextest", "--version"]],
    ["corsa", [corsa, "--version"]],
  ] as const)
    assert(await call(label, [...argv]), `${label} failed`);
  assert(
    await call("before", [process.execPath, path.join(driver, "verify.ts"), "before", evidence]),
  );
  const filter = [...p.lib, ...p.fix_history_diagnostics]
    .map((name) => `test(=${name})`)
    .join(" | ");
  assert(
    await call("inventory", [
      "cargo",
      "nextest",
      "list",
      "--locked",
      "--cargo-profile",
      "ci",
      "-p",
      "vize_canon",
      "--lib",
      "--test",
      "fix_history_diagnostics",
      "--profile",
      "full",
      "--message-format",
      "json",
      "-E",
      filter,
    ]),
  );
  assert(
    await call("select", [process.execPath, path.join(driver, "verify.ts"), "inventory", evidence]),
  );
  const rows = selected(json(path.join(evidence, "inventory.stdout")), p, root);
  // Every selected case executes even if an earlier case failed. Deadlines refuse late launches.
  for (const [index, row] of rows.entries())
    await call(
      `case-${index}`,
      [row.binary, row.name, "--exact", "--nocapture", "--test-threads=1"],
      path.join(root, "crates/vize_canon"),
    );
} catch (error) {
  failure = String(error);
} finally {
  try {
    assert(allDrained, "final source custody requires confirmed payload group drain");
    assert(
      await call(
        "after",
        [process.execPath, path.join(driver, "verify.ts"), "after", evidence],
        root,
        true,
      ),
    );
    if (outcomes.filter((x) => /^case-/.test(x.label) && x.passed).length === 16)
      assert(
        await call(
          "assessment",
          [process.execPath, path.join(driver, "verify.ts"), "assessment", evidence],
          root,
          true,
        ),
      );
    else failure ??= "sixteen real passes were not observed";
  } catch (error) {
    failure ??= String(error);
  }
  fs.writeFileSync(
    path.join(evidence, "driver-result.json"),
    JSON.stringify(
      {
        state: "unqualified",
        source: p.source,
        failure,
        outcomes,
        snapshotCredit: false,
        performanceCredit: false,
        nativeAdoptionCredit: false,
      },
      null,
      2,
    ) + "\n",
  );
}
process.exitCode = failure || outcomes.some((x) => !x.passed) ? 1 : 0;
