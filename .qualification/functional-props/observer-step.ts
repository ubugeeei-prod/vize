/** Fixed untimed workflow entries. Child tools share the first-action deadline and FD custody. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  captureCommand,
  requireTransport,
} from "../../.github/actions/qualify-normal-observer/command.ts";
import {
  markCreated,
  payloadEnvironment,
} from "../../.github/actions/qualify-normal-observer/budget.ts";
import { main as build } from "./build.ts";
import { executeCampaign } from "./campaign.ts";
import { OBSERVER_ACTION_SOURCE, observerBudget } from "./observer.ts";
import { ROOT, env, fatalUtf8, save } from "./protocol.ts";

const originalControls = [
  "test_campaign.ts",
  "test-sdk-provider.ts",
  "test-sdk-evidence.ts",
  "test-cache-evidence.ts",
  "test-build-capture.ts",
  "test-native-semantic-state.ts",
];
const observerControls = [
  "test-guarded-build.ts",
  "test-observer-custody.ts",
  "test-observer-process.ts",
  "test-observer-budget.ts",
  "test-observed-build-product.ts",
  "test-observer-causal.ts",
];
export async function step(mode: string): Promise<void> {
  assert.ok(
    ["install", "tooling", "controls", "config", "build", "preflight", "result"].includes(mode),
    "fixed workflow entry required before mutation",
  );
  assert.equal(
    process.version,
    "v24.14.0",
    "the original pinned setup-vp checking runtime remains required",
  );
  const budget = observerBudget(),
    driver = fs.realpathSync(env("DRIVER_ROOT"));
  assert.equal(driver, path.resolve(ROOT, "../.."));
  const directory = path.join(budget.roots.build, "workflow-steps", mode);
  assert.ok(!fs.existsSync(directory), "each fixed workflow entry is invoked once");
  fs.mkdirSync(directory, { recursive: true });
  const childEnv = payloadEnvironment(process.env);
  const capture = async (
    label: string,
    command: [string, ...string[]],
    maximumPayloadMs: number,
    environment: NodeJS.ProcessEnv = childEnv,
  ): Promise<Buffer> => {
    const result = await captureCommand({
      command,
      cwd: driver,
      env: environment,
      budget,
      phase: "work",
      maximumPayloadMs,
      rawDirectory: path.join(directory, label),
    });
    requireTransport(result);
    assert.equal(result.direct.status, 0);
    assert.equal(result.direct.signal, null);
    return fs.readFileSync(result.stdoutFile);
  };
  if (mode === "install") {
    await capture(
      "vp-install",
      ["vp", "install", "--frozen-lockfile", "--prefer-offline"],
      8 * 60000,
    );
  } else if (mode === "tooling") {
    await capture(
      "provider-provision",
      [process.execPath, ".qualification/driver-tools.ts", "tooling"],
      5 * 60000,
    );
  } else if (mode === "controls") {
    const compiler = path.join(path.dirname(env("TS6_PACKAGE_JSON")), "lib/tsc.js");
    await capture(
      "strict-typescript",
      [process.execPath, compiler, "-p", ".qualification/tsconfig.json"],
      60000,
    );
    for (const [label, files, count] of [
      ["original-41", originalControls, 41],
      ["observer-22", observerControls, 22],
    ] as const) {
      const environment = { ...childEnv };
      if (label === "observer-22") {
        environment.NORMAL_OBSERVER_CONTROL_ROOT = path.join(directory, "physical-controls");
        fs.mkdirSync(environment.NORMAL_OBSERVER_CONTROL_ROOT);
      }
      const command: [string, ...string[]] = [
        process.execPath,
        "--test",
        "--test-reporter=tap",
        ...files.map((file) => path.join(".qualification/functional-props", file)),
      ];
      const raw = await capture(label, command, 60000, environment);
      const lines = fatalUtf8(raw).split("\n");
      for (const exact of [
        `# tests ${count}`,
        `# pass ${count}`,
        "# fail 0",
        "# cancelled 0",
        "# skipped 0",
      ])
        assert.equal(
          lines.filter((line) => line === exact).length,
          1,
          `exact ${label} TAP closure: ${exact}`,
        );
      save(path.join(directory, `${label}-closure.json`), {
        files,
        tests: count,
        pass: count,
        fail: 0,
        cancelled: 0,
        skipped: 0,
        rawRetained: true,
        componentControlsOnly: true,
      });
    }
  } else if (mode === "config") {
    await capture(
      "source-config",
      [process.execPath, ".qualification/driver-tools.ts", "config"],
      60000,
    );
    markCreated(OBSERVER_ACTION_SOURCE, "policy");
  } else if (mode === "build") {
    // Do not nest a detached observer under another detached observer.
    await build();
  } else if (mode === "preflight") {
    assert.ok(budget.profile === "ci-opt" || budget.profile === "release");
    await executeCampaign({
      mode: "preflight",
      profile: budget.profile,
      builds: path.join(budget.roots.build, budget.profile, "builds.json"),
      corsa: fs.realpathSync(
        path.join(driver, "node_modules/@typescript/typescript-linux-x64/lib/tsc"),
      ),
      vue: env("VUE_PACKAGE_ROOT"),
      output: budget.roots.preflight,
    });
  } else if (mode === "result") {
    await capture(
      "full-preflight-result",
      [process.execPath, ".qualification/driver-tools.ts", "preflight-result"],
      60000,
      { ...childEnv, PREFLIGHT_OUTPUT: budget.roots.preflight },
    );
  } else throw new Error(`unknown fixed observer workflow entry: ${mode}`);
  save(path.join(directory, "step-complete.json"), {
    mode,
    completed: true,
    actionSource: OBSERVER_ACTION_SOURCE,
    workDeadlineMs: budget.workDeadlineMs,
    untimedPreflightOnly: true,
    performanceQualification: false,
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  assert.ok(mode);
  await step(mode);
}
