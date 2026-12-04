import { ref, shallowRef } from "vue";

import { useEventListener } from "./use-event-listener.ts";

const button = ref<HTMLButtonElement | null>(null);
useEventListener(button, "click", (event) => {
  const x: number = event.clientX;
  void x;
  // @ts-expect-error A mouse event is not a keyboard event.
  void event.key;
});

const socket = shallowRef<WebSocket>();
useEventListener(socket, "message", (event) => {
  const message: MessageEvent = event;
  void message;
});

useEventListener(new EventTarget(), "custom", (event) => {
  const name: string = event.type;
  void name;
  // @ts-expect-error A custom event needs explicit runtime validation.
  void event.clientX;
});
