/** Expose the latest HTTP operation as scoped Vue state and discard superseded results. */
import { getCurrentScope, onScopeDispose, shallowReadonly, shallowRef } from "vue";

/** State of an explicit operation. Cancellation is separate from failure. */
export type FetchStatus = "idle" | "pending" | "success" | "error";

/**
 * Connect any abortable operation to Vue. Call execute to start it; creating the composable does no IO.
 * A newer execution aborts the previous one. Unmounting aborts the active operation.
 *
 * @example
 * const user = useFetch((signal, id: string) => request(`/users/${id}`, { signal }, decodeUser));
 * await user.execute("42");
 */
export function useFetch<Args extends readonly unknown[], Value>(
  operation: (signal: AbortSignal, ...args: Args) => Promise<Value>,
) {
  const data = shallowRef<Value>();
  const error = shallowRef<unknown>();
  const status = shallowRef<FetchStatus>("idle");
  let current: AbortController | undefined;
  let disposed = false;

  function cancel(): void {
    const active = current;
    current = undefined;
    active?.abort();
    if (status.value === "pending") status.value = data.value === undefined ? "idle" : "success";
  }

  async function execute(...args: Args): Promise<Value> {
    if (disposed) throw new Error("Cannot execute a disposed HTTP operation");
    cancel();
    const controller = new AbortController();
    current = controller;
    status.value = "pending";
    error.value = undefined;
    try {
      const value = await operation(controller.signal, ...args);
      controller.signal.throwIfAborted();
      if (current === controller) {
        data.value = value;
        status.value = "success";
      }
      return value;
    } catch (cause) {
      if (current === controller && !controller.signal.aborted) {
        error.value = cause;
        status.value = "error";
      }
      throw controller.signal.aborted ? controller.signal.reason : cause;
    } finally {
      if (current === controller) current = undefined;
    }
  }

  if (getCurrentScope())
    onScopeDispose(() => {
      disposed = true;
      cancel();
    });

  return {
    data: shallowReadonly(data),
    error: shallowReadonly(error),
    status: shallowReadonly(status),
    execute,
    cancel,
  };
}
