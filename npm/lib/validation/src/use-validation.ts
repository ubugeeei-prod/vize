/** Expose schema validation as Vue state while preventing older asynchronous results from winning. */
import { getCurrentScope, onScopeDispose, shallowReadonly, shallowRef } from "vue";

import {
  validate,
  type StandardSchema,
  type ValidationIssue,
  type ValidationResult,
} from "./schema.ts";

/**
 * Create explicit validation state. Each call resolves its own result; only the latest call updates state.
 * Reset and scope disposal invalidate in-flight writes without swallowing validator exceptions.
 * Each call clears the previous error when it starts. Inspect `result.value.issues !== undefined`
 * to detect declared failure; an empty issue array is still failure, and an absent result is unvalidated.
 */
export function useValidation<Input, Output>(schema: StandardSchema<Input, Output>) {
  const result = shallowRef<ValidationResult<Output>>();
  const issues = shallowRef<readonly ValidationIssue[]>([]);
  const pending = shallowRef(false);
  const error = shallowRef<unknown>();
  let version = 0;
  let disposed = false;

  function reset(): void {
    version++;
    result.value = undefined;
    issues.value = [];
    pending.value = false;
    error.value = undefined;
  }

  async function run(value: unknown): Promise<ValidationResult<Output>> {
    if (disposed) throw new Error("Cannot validate a disposed scope");
    const current = ++version;
    pending.value = true;
    error.value = undefined;
    try {
      const next = await validate(schema, value);
      if (current === version) {
        result.value = next;
        issues.value = next.issues ?? [];
      }
      return next;
    } catch (cause) {
      if (current === version) error.value = cause;
      throw cause;
    } finally {
      if (current === version) pending.value = false;
    }
  }

  if (getCurrentScope())
    onScopeDispose(() => {
      disposed = true;
      reset();
    });
  return {
    result: shallowReadonly(result),
    issues: shallowReadonly(issues),
    pending: shallowReadonly(pending),
    error: shallowReadonly(error),
    validate: run,
    reset,
  };
}
