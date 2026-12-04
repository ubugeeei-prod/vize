/** Settle navigation work when canceled, even if a user-supplied loader completes later. */
export function navigationTask<Value>(
  signal: AbortSignal,
  run: () => Value | Promise<Value>,
): Promise<Value> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (commit: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      commit();
    };
    const abort = () => finish(() => reject(signal.reason));
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return run();
      })
      .then(
        (value) => finish(() => (signal.aborted ? reject(signal.reason) : resolve(value))),
        (error: unknown) => finish(() => reject(signal.aborted ? signal.reason : error)),
      );
  });
}
