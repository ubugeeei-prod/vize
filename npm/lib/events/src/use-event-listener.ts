/**
 * Subscribe to an event target and release the listener with its Vue scope.
 */
import { computed, toValue, watch, type MaybeRefOrGetter } from "vue";

/** Event names supplied by browser targets; other targets accept custom events. */
export type TargetEventMap<Target extends EventTarget> = Target extends Window
  ? WindowEventMap
  : Target extends Document
    ? DocumentEventMap
    : Target extends HTMLElement
      ? HTMLElementEventMap
      : Target extends SVGElement
        ? SVGElementEventMap
        : Target extends MediaQueryList
          ? MediaQueryListEventMap
          : Target extends WebSocket
            ? WebSocketEventMap
            : Target extends EventSource
              ? EventSourceEventMap
              : Record<string, Event>;

/** Infer a known event's value, with `Event` for a custom event name. */
export type TargetEvent<
  Target extends EventTarget,
  Name extends string,
> = Name extends keyof TargetEventMap<Target> ? TargetEventMap<Target>[Name] : Event;

/**
 * Listen while a target is available, replacing the subscription when it changes.
 *
 * @param target - A target, ref, or getter. `null` and `undefined` defer listening.
 * @param name - The event name. Known browser names infer their event type.
 * @param listener - Called with the event dispatched by the current target.
 * @param options - Native listener options, a ref, or a getter. Defaults to bubbling.
 * @returns An idempotent function that stops watching and removes the listener.
 *
 * Registers immediately when a target exists. Reactive changes are applied after
 * Vue updates the DOM. A Vue effect scope stops the subscription automatically;
 * outside a scope, call the returned function. No browser globals are read.
 * A null target is safe during server rendering. Native `once` and `signal`
 * options retain their usual meaning; a consumed listener is not re-registered
 * until its target or options change.
 *
 * @example
 * ```ts
 * import { ref } from "vue";
 * import { useEventListener } from "./use-event-listener.ts";
 *
 * const button = ref<HTMLButtonElement | null>(null);
 * const stop = useEventListener(button, "click", (event) => {
 *   console.log(event.clientX);
 * });
 * ```
 */
export function useEventListener<Target extends EventTarget, Name extends string>(
  target: MaybeRefOrGetter<Target | null | undefined>,
  name: Name,
  listener: (event: TargetEvent<Target, Name>) => void,
  options?: MaybeRefOrGetter<boolean | AddEventListenerOptions | undefined>,
): () => void {
  const resolvedOptions = computed(() => {
    const value = toValue(options);
    return typeof value === "boolean" ? { capture: value } : value;
  });
  return watch(
    [
      () => toValue(target),
      () => resolvedOptions.value?.capture ?? false,
      () => resolvedOptions.value?.once ?? false,
      () => resolvedOptions.value?.passive,
      () => resolvedOptions.value?.signal,
    ] as const,
    ([currentTarget, capture, once, passive, signal], _, onCleanup) => {
      if (!currentTarget) return;
      const callback = (event: Event) => listener(event as TargetEvent<Target, Name>);
      const snapshot: AddEventListenerOptions = { capture, once };
      if (passive !== undefined) snapshot.passive = passive;
      if (signal !== undefined) snapshot.signal = signal;
      currentTarget.addEventListener(name, callback, snapshot);
      onCleanup(() => currentTarget.removeEventListener(name, callback, capture));
    },
    { immediate: true, flush: "post" },
  );
}
