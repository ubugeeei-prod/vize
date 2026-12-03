/** Untimed source observation uses the source-reviewed async kernel directly. */
import assert from "node:assert/strict";
import path from "node:path";
import {
  componentEvidenceRoot,
  readBudget,
} from "../../.github/actions/qualify-normal-observer/budget.ts";
import type { ObserverBudget } from "../../.github/actions/qualify-normal-observer/budget.ts";
import { captureCommand } from "../../.github/actions/qualify-normal-observer/command.ts";
import type {
  CommandCapture,
  CommandOptions,
} from "../../.github/actions/qualify-normal-observer/command.ts";

export const OBSERVER_ACTION_SOURCE = "1005f91a29e1596d234693c50c902775d3d99d06";
export function observerBudget(): ObserverBudget {
  assert.match(OBSERVER_ACTION_SOURCE, /^[a-f0-9]{40}$/u, "observer source proposal is not frozen");
  return readBudget(OBSERVER_ACTION_SOURCE);
}
export function assertProductionEvidencePath(budget: ObserverBudget, directory: string): void {
  const components = componentEvidenceRoot(budget),
    raw = path.resolve(directory);
  assert.ok(
    raw !== components && !raw.startsWith(components + path.sep),
    "component fixture data cannot supply native process authority",
  );
}
export async function captureNativeCommand(options: CommandOptions): Promise<CommandCapture> {
  assert.equal(options.phase, "work");
  assert.deepEqual(options.budget, observerBudget(), "actual shared observer budget required");
  assertProductionEvidencePath(options.budget, options.rawDirectory);
  assert.ok(
    !Object.keys(options.env).some((key) => key.startsWith("NORMAL_QUALIFICATION_")),
    "observer control variables cannot enter a payload",
  );
  return await captureCommand(options);
}
