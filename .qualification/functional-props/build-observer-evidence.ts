/** Admits the actual bounded build context and retained FD outcomes before using either binary. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { OBSERVER_ACTION_SOURCE, observerBudget } from "./observer.ts";
import { ROOT, object, readJson, roles, sha, string } from "./protocol.ts";
import type { Profile } from "./protocol.ts";

export function verifyBuildObserver(build: Record<string, unknown>, profile: Profile): void {
  const budget = observerBudget(),
    directory = path.join(budget.roots.build, profile),
    context = object(build.observerContext),
    file = path.join(directory, "build-observer-context.json");
  assert.equal(context.path, file);
  assert.equal(context.sha256, sha(fs.readFileSync(file)));
  const receipt = object(readJson(file));
  assert.equal(receipt.actionSource, OBSERVER_ACTION_SOURCE);
  assert.deepEqual(receipt.budget, budget);
  assert.equal(receipt.budgetFile, path.join(budget.roots.budget, "budget.json"));
  assert.equal(receipt.budgetSha256, sha(fs.readFileSync(string(receipt.budgetFile))));
  const modules = [
    "observer.ts",
    "protocol.ts",
    "../../.github/actions/qualify-normal-observer/budget.ts",
    "../../.github/actions/qualify-normal-observer/command.ts",
    "../../.github/actions/qualify-normal-observer/owned-process-group.ts",
  ];
  assert.deepEqual(
    receipt.moduleSha256,
    Object.fromEntries(modules.map((name) => [name, sha(fs.readFileSync(path.join(ROOT, name)))])),
  );
  assert.equal(receipt.performanceEvidence, false);
  for (const role of roles) {
    const value = object(object(build.roles)[role]);
    assert.deepEqual(value.observerContext, context);
    const commands = object(value.guardedCommands),
      expected =
        profile === "release"
          ? ["build", "glibc", "rustc", "cargo", "zig", "cargo-zigbuild"]
          : ["build", "rustc", "cargo"];
    assert.deepEqual(Object.keys(commands).sort(), expected.sort());
    for (const label of expected) {
      const row = object(commands[label]),
        processReceipt = object(row.processReceipt),
        prefix = label === "build" ? `build-${role}` : `metadata-${role}-${label}`,
        processFile = path.join(directory, prefix + ".process.json");
      assert.equal(processReceipt.path, processFile);
      assert.equal(processReceipt.sha256, sha(fs.readFileSync(processFile)));
      const process = object(readJson(processFile)),
        outcome = object(row.outcome),
        direct = object(outcome.direct),
        group = object(outcome.group),
        finalization = object(group.finalization);
      assert.deepEqual(process.guardian, outcome);
      assert.deepEqual(outcome.captureIssues, []);
      assert.equal(outcome.rawDirectory, path.join(directory, prefix + ".guardian"));
      for (const terminal of [direct, group]) {
        assert.equal(terminal.status, 0);
        assert.equal(terminal.signal, null);
        assert.equal(terminal.error, null);
        assert.equal(terminal.nativeError, null);
        assert.equal(terminal.directClosed, true);
        assert.equal(terminal.residualAtClose, false);
      }
      assert.deepEqual(group.hookErrors, { onSpawn: null, onDirectClose: null });
      assert.deepEqual(finalization, {
        residualAtClose: false,
        killAttempted: false,
        confirmed: true,
        error: null,
      });
      assert.equal(process.status, 0);
      assert.equal(process.signal, null);
      assert.equal(process.error, null);
      assert.deepEqual(process.command, outcome.command);
      for (const [stream, suffix, outcomeKey] of [
        ["stdout", ".jsonl", "stdoutFile"],
        ["stderr", ".stderr", "stderrFile"],
      ] as const) {
        const rawFile = path.join(directory, prefix + suffix),
          raw = fs.readFileSync(rawFile),
          rawReceipt = object(process[stream]);
        assert.equal(outcome[outcomeKey], rawFile);
        assert.equal(rawReceipt.path, rawFile);
        assert.equal(rawReceipt.bytes, raw.length);
        assert.equal(rawReceipt.sha256, sha(raw));
      }
    }
  }
}
