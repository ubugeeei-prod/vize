/** Observe an explicit query client through Vue's scope, including reactive keys and cleanup. */
import {
  computed,
  getCurrentScope,
  onScopeDispose,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from "vue";

import { queryKey, type Query } from "./define-query.ts";
import type { QueryClient } from "./create-query-client.ts";

/**
 * Subscribe to a query and fetch it when enabled. Pass a getter to change its key reactively.
 * Scope disposal releases the subscription and cancels work when no other view observes it.
 */
export function useQuery<Value>(
  client: QueryClient,
  query: MaybeRefOrGetter<Query<Value>>,
  options: { readonly enabled?: MaybeRefOrGetter<boolean> } = {},
) {
  const current = computed(() => toValue(query));
  const state = shallowRef({ entry: client.state(current.value) });
  let release = () => {};
  let stopped = false;
  const stopWatch = watch(
    [() => queryKey(current.value.key), () => toValue(options.enabled ?? true)],
    ([_identity, enabled]) => {
      const definition = current.value;
      release();
      state.value = { entry: client.state(definition) };
      release = enabled ? client.retain(definition) : () => {};
      if (enabled)
        void client.fetch(definition).catch(() => {
          // Failures belong to query state. Explicit refetch still returns the rejected operation.
        });
    },
    { immediate: true },
  );
  function stop(): void {
    if (stopped) return;
    stopped = true;
    stopWatch();
    release();
  }
  if (getCurrentScope()) onScopeDispose(stop);
  return {
    state: computed(() => state.value.entry.value),
    data: computed(() => state.value.entry.value.data),
    error: computed(() => state.value.entry.value.error),
    isFetching: computed(() => state.value.entry.value.isFetching),
    refetch: () => {
      if (stopped) return Promise.reject(new Error("Query observer is stopped"));
      return client.fetch(current.value, { force: true });
    },
    stop,
  };
}
