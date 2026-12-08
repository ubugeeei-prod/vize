import { defineComponent, h, KeepAlive, nextTick, ref } from "vue";
import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-vue";

import Dialog from "./dialog.vue";

it.each(["open", "slot-close", "native-close"])(
  "preserves %s state across cached-view reactivation",
  async (action) => {
    const visible = ref(true);
    const open = ref(true);
    const onClose = vi.fn();
    let dismiss: (value?: string) => void = () => {};
    const View = defineComponent({
      setup: () => () =>
        h(
          Dialog,
          {
            label: "Cached",
            open: open.value,
            onClose,
            "onUpdate:open": (value: boolean) => {
              open.value = value;
            },
          },
          {
            default: ({ close }: { close: (value?: string) => void }) => {
              dismiss = close;
              return h("button", "Action");
            },
          },
        ),
    });
    await render(() => h(KeepAlive, null, () => (visible.value ? h(View) : h("p", "Hidden"))));
    const element = page.getByRole("dialog", { name: "Cached" }).element() as HTMLDialogElement;
    if (action === "slot-close") dismiss("saved");
    if (action === "native-close") element.close("saved");
    visible.value = false;
    await nextTick();
    expect(element.isConnected).toBe(false);
    visible.value = true;
    await nextTick();
    expect(element.isConnected).toBe(true);
    if (action === "open") {
      expect(page.getByRole("dialog", { name: "Cached" }).element()).toBe(element);
      expect(element.matches(":modal")).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(onClose).not.toHaveBeenCalled();
    } else {
      expect(element.open).toBe(false);
      await vi.waitFor(() => expect(onClose).toHaveBeenCalledExactlyOnceWith("saved"));
      expect(open.value).toBe(false);
      expect(element.matches(":modal")).toBe(false);
    }
  },
);
