import { compileFunction } from "node:vm";

/** Evaluate the action's conditions with GitHub's implicit success predicate. */
export function nativeCanonStepEnabled(
  step: { if?: string },
  group: string,
  state = "success",
  callback = "success",
): boolean {
  const condition = step.if ?? "success()";
  const success = state === "success";
  if (!/\b(always|success|failure|cancelled)\s*\(\s*\)/u.test(condition) && !success) return false;
  const expression = condition
    .replace(/^\$\{\{\s*|\s*\}\}$/gu, "")
    .replace(/\balways\s*\(\s*\)/gu, "true")
    .replace(/\bsuccess\s*\(\s*\)/gu, String(success))
    .replace(/\bfailure\s*\(\s*\)/gu, String(state === "failure"))
    .replace(/\bcancelled\s*\(\s*\)/gu, String(state === "cancelled"))
    .replaceAll("steps.imported-raw-callback.outcome", JSON.stringify(callback));
  return Boolean(compileFunction("return (" + expression + ");", ["inputs"])({ group }));
}
