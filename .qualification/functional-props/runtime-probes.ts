/** Small runtime probes share the same FD/group/deadline law as checking commands. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { requireTransport } from "../../.github/actions/qualify-normal-observer/command.ts";
import { observerBudget, captureNativeCommand } from "./observer.ts";
import { verifyProviderBytes } from "./provider.ts";
import { ROOT, env, fatalUtf8, parsePlan } from "./protocol.ts";
import type { Options } from "./campaign.ts";
export interface RuntimeProbes {
  affinityText: string;
  providerVersion: string;
}
export async function runtimeProbes(options: Options): Promise<RuntimeProbes> {
  const budget = observerBudget(),
    plan = parsePlan(fs.readFileSync(path.join(ROOT, "plan.json"), "utf8"));
  const backend = fs.realpathSync(options.corsa);
  verifyProviderBytes(
    fs.readFileSync(backend),
    fs.readFileSync(path.resolve(path.dirname(backend), "../package.json")),
    plan.provider,
    plan.runtime.corsaSha256,
  );
  const environment: NodeJS.ProcessEnv = {
    HOME: env("HOME"),
    PATH: env("PATH"),
    LANG: "C",
    LC_ALL: "C",
  };
  const directory = path.join(budget.roots.build, options.profile, "runtime-probes");
  assert.ok(!fs.existsSync(directory));
  fs.mkdirSync(directory, { recursive: true });
  const probe = async (id: string, command: [string, ...string[]]): Promise<string> => {
    const result = await captureNativeCommand({
      command,
      cwd: ROOT,
      env: environment,
      budget,
      phase: "work",
      maximumPayloadMs: 60000,
      rawDirectory: path.join(directory, id),
    });
    requireTransport(result);
    assert.equal(result.direct.status, 0);
    assert.equal(result.direct.signal, null);
    assert.equal(fs.readFileSync(result.stderrFile).length, 0);
    return fatalUtf8(fs.readFileSync(result.stdoutFile)).trim();
  };
  return {
    affinityText: await probe("affinity", ["/usr/bin/taskset", "-pc", String(process.pid)]),
    providerVersion: await probe("provider-version", [backend, "--version"]),
  };
}
