import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-vue";

import { effectScope, h, nextTick, reactive, shallowRef, useTemplateRef } from "vue";

import { runMuseaPlay } from "../../../../tools/support/lib/musea-browser.ts";
import Example from "./use-event-listener-example.vue";
import { subscription } from "./use-event-listener.play.ts";

import { useEventListener } from "./use-event-listener.ts";

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

test("subscribes immediately and releases an out-of-scope listener explicitly", () => {
  const target = new EventTarget();
  let calls = 0;
  const stop = useEventListener(target, "change", () => calls++);
  stops.push(stop);
  target.dispatchEvent(new Event("change"));
  expect(calls).toBe(1);
  stop();
  stop();
  target.dispatchEvent(new Event("change"));
  expect(calls).toBe(1);
});

test("a null target is safe and a replaced target loses its listener", async () => {
  const first = new EventTarget();
  const second = new EventTarget();
  const target = shallowRef<EventTarget | null>(null);
  const scope = effectScope();
  stops.push(() => scope.stop());
  let calls = 0;
  scope.run(() => useEventListener(target, "change", () => calls++));
  target.value = first;
  await nextTick();
  first.dispatchEvent(new Event("change"));
  target.value = second;
  await nextTick();
  first.dispatchEvent(new Event("change"));
  second.dispatchEvent(new Event("change"));
  expect(calls).toBe(2);
  scope.stop();
  second.dispatchEvent(new Event("change"));
  expect(calls).toBe(2);
});

test("changes to native options replace the listener and preserve once and abort", async () => {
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
  expect(calls).toBe(1);
  stops.push(stop);
  options.once = false;
  await nextTick();
  target.dispatchEvent(new Event("change"));
  expect(calls).toBe(2);
  controller.abort();
  target.dispatchEvent(new Event("change"));
  expect(calls).toBe(2);
  stop();
});

test("an aborted signal and a disposed scope cannot create a late subscription", async () => {
  const controller = new AbortController();
  controller.abort();
  const target = shallowRef<EventTarget | undefined>();
  const scope = effectScope();
  stops.push(() => scope.stop());
  let calls = 0;
  scope.run(() => useEventListener(target, "change", () => calls++, { signal: controller.signal }));
  target.value = new EventTarget();
  await nextTick();
  target.value.dispatchEvent(new Event("change"));
  expect(calls).toBe(0);
  scope.stop();
  target.value = new EventTarget();
  await nextTick();
  target.value.dispatchEvent(new Event("change"));
  expect(calls).toBe(0);
});

test("a template ref subscribes after mount and releases on component removal", async () => {
  const listener = vi.fn();
  const screen = await render({
    setup() {
      const button = useTemplateRef<HTMLButtonElement>("button");
      useEventListener(button, "click", listener);
      return () => h("button", { ref: "button", type: "button" }, "Activate");
    },
  });
  const button = page.getByRole("button", { name: "Activate" });
  await button.click();
  expect(listener).toHaveBeenCalledOnce();
  expect(listener.mock.calls[0]?.[0]).toBeInstanceOf(MouseEvent);
  const detached = button.element();

  await screen.unmount();
  detached.dispatchEvent(new MouseEvent("click", { bubbles: true }));

  expect(listener).toHaveBeenCalledOnce();
});

test("changing capture moves delivery from capture to bubbling without duplicate listeners", async () => {
  const parent = document.createElement("div");
  const child = document.createElement("button");
  parent.append(child);
  const options = reactive({ capture: true });
  const phases: number[] = [];
  const stop = useEventListener(
    parent,
    "click",
    (event) => phases.push(event.eventPhase),
    () => options,
  );
  stops.push(stop);

  child.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  options.capture = false;
  await nextTick();
  child.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  stop();
  child.dispatchEvent(new MouseEvent("click", { bubbles: true }));

  expect(phases).toEqual([Event.CAPTURING_PHASE, Event.BUBBLING_PHASE]);
});

test("a passive subscription preserves the browser's cancelable default action", () => {
  const target = document.createElement("button");
  const event = new MouseEvent("click", { cancelable: true });
  const stop = useEventListener(target, "click", (event) => event.preventDefault(), {
    passive: true,
  });
  stops.push(stop);

  target.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(false);
});

test("Musea: Event listener / Subscription", async () => {
  const screen = await render(Example);
  await runMuseaPlay(subscription, screen.container);
});

test("unchanged resolved inputs preserve a consumed once listener", async () => {
  const target = new EventTarget();
  const current = shallowRef({ target });
  let calls = 0;
  const stop = useEventListener(
    () => current.value.target,
    "change",
    () => calls++,
    { once: true },
  );
  stops.push(stop);
  target.dispatchEvent(new Event("change"));
  current.value = { target };
  await nextTick();
  target.dispatchEvent(new Event("change"));
  expect(calls).toBe(1);
});

test("native option dictionaries include inherited accessors", () => {
  class Options {
    get once() {
      return true;
    }
  }
  const target = new EventTarget();
  const listener = vi.fn();
  stops.push(useEventListener(target, "change", listener, new Options()));
  target.dispatchEvent(new Event("change"));
  target.dispatchEvent(new Event("change"));
  expect(listener).toHaveBeenCalledOnce();
});
