import assert from "node:assert/strict";
import { test } from "node:test";

import { effectScope, nextTick, reactive, shallowRef } from "vue";

import { useEventListener } from "./use-event-listener.ts";

void test("subscribes immediately and releases an out-of-scope listener explicitly", () => {
  const target = new EventTarget();
  let calls = 0;
  const stop = useEventListener(target, "change", () => calls++);
  target.dispatchEvent(new Event("change"));
  assert.equal(calls, 1);
  stop();
  stop();
  target.dispatchEvent(new Event("change"));
  assert.equal(calls, 1);
});

void test("a null target is safe and a replaced target loses its listener", async () => {
  const first = new EventTarget();
  const second = new EventTarget();
  const target = shallowRef<EventTarget | null>(null);
  const scope = effectScope();
  let calls = 0;
  scope.run(() => useEventListener(target, "change", () => calls++));
  target.value = first;
  await nextTick();
  first.dispatchEvent(new Event("change"));
  target.value = second;
  await nextTick();
  first.dispatchEvent(new Event("change"));
  second.dispatchEvent(new Event("change"));
  assert.equal(calls, 2);
  scope.stop();
  second.dispatchEvent(new Event("change"));
  assert.equal(calls, 2);
});

void test("changes to native options replace the listener and preserve once and abort", async () => {
  const target = new EventTarget();
  const controller = new AbortController();
  const options = reactive({ once: true, signal: controller.signal });
  let calls = 0;
  const stop = useEventListener(
    target,
    "change",
    () => calls++,
    () => options,
  );
  target.dispatchEvent(new Event("change"));
  target.dispatchEvent(new Event("change"));
  assert.equal(calls, 1);
  options.once = false;
  await nextTick();
  target.dispatchEvent(new Event("change"));
  assert.equal(calls, 2);
  controller.abort();
  target.dispatchEvent(new Event("change"));
  assert.equal(calls, 2);
  stop();
});

void test("cleanup uses the original capture value after mutable options change", async () => {
  class ObservedTarget extends EventTarget {
    removed: (boolean | EventListenerOptions | undefined)[] = [];
    override removeEventListener(
      name: string,
      callback: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions,
    ) {
      this.removed.push(options);
      super.removeEventListener(name, callback, options);
    }
  }
  const target = new ObservedTarget();
  const options = reactive({ capture: true });
  const stop = useEventListener(
    target,
    "change",
    () => {},
    () => options,
  );
  options.capture = false;
  await nextTick();
  stop();
  assert.deepEqual(target.removed, [true, false]);
});

void test("an aborted signal and a disposed scope cannot create a late subscription", async () => {
  const controller = new AbortController();
  controller.abort();
  const target = shallowRef<EventTarget | undefined>();
  const scope = effectScope();
  let calls = 0;
  scope.run(() => useEventListener(target, "change", () => calls++, { signal: controller.signal }));
  target.value = new EventTarget();
  await nextTick();
  target.value.dispatchEvent(new Event("change"));
  assert.equal(calls, 0);
  scope.stop();
  target.value = new EventTarget();
  await nextTick();
  target.value.dispatchEvent(new Event("change"));
  assert.equal(calls, 0);
});
