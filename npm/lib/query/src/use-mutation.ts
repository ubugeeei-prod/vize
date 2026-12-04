/** Run explicit writes with Vue state, per-operation cancellation, and ordered result visibility. */
import { getCurrentScope, onScopeDispose, shallowReadonly, shallowRef } from "vue";

/**
 * Create a mutation without a global cache or implicit retries. Concurrent calls run independently;
 * only the latest invocation updates data and error. Each invocation returns its own result.
 * Use the query client's optimistic operation when a write should update cached data immediately.
 */
export function useMutation<Args extends readonly unknown[], Value>(
  operation: (signal: AbortSignal, ...args: Args) => Promise<Value>,
) {
  const data = shallowRef<Value>();
  const error = shallowRef<unknown>();
  const pending = shallowRef(0);
  const active = new Set<AbortController>();
  let version = 0;
  let disposed = false;

  function reset(): void {
    version++;
    for (const controller of active) controller.abort();
    active.clear();
    pending.value = 0;
    data.value = undefined;
    error.value = undefined;
  }

  async function mutate(...args: Args): Promise<Value> {
    if (disposed) throw new Error("Cannot mutate a disposed scope");
    const current = ++version;
    const controller = new AbortController();
    active.add(controller);
    pending.value++;
    error.value = undefined;
    try {
      const value = await operation(controller.signal, ...args);
      controller.signal.throwIfAborted();
      if (current === version) data.value = value;
      return value;
    } catch (cause) {
      if (current === version && !controller.signal.aborted) error.value = cause;
      throw controller.signal.aborted ? controller.signal.reason : cause;
    } finally {
      if (active.delete(controller)) pending.value--;
    }
  }

  if (getCurrentScope())
    onScopeDispose(() => {
      disposed = true;
      reset();
    });
  return {
    data: shallowReadonly(data),
    error: shallowReadonly(error),
    pending: shallowReadonly(pending),
    mutate,
    reset,
  };
}
