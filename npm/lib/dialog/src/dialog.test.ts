import { h, ref } from "vue";
import { expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-vue";

import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";
import Dialog from "./dialog.vue";
import DialogExample from "./dialog-example.vue";
import { dialogForm } from "./dialog.play.ts";

it("starts closed and explicitly forwards attributes when opened", async () => {
  const screen = await render(Dialog, {
    props: { label: "Settings", open: false },
    attrs: { id: "settings", class: "custom", "data-owned": "yes" },
    slots: { default: () => "Settings content" },
  });
  expect(page.getByRole("dialog", { name: "Settings" }).query()).toBeNull();
  await screen.rerender({ open: true });
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect.element(dialog).toHaveAttribute("id", "settings");
  await expect.element(dialog).toHaveAttribute("data-owned", "yes");
  await expect.element(dialog).toHaveClass("custom");
  expect(dialog.element().matches(":modal")).toBe(true);
});

it("makes the surrounding page inert and restores the opening control after Escape", async () => {
  await render(DialogExample);
  const trigger = page.getByRole("button", { name: "Edit profile" });
  await trigger.click();
  const name = page.getByRole("textbox", { name: "Name" });
  const save = page.getByRole("button", { name: "Save profile" });
  await expect.element(name).toHaveFocus();
  await userEvent.tab();
  await expect.element(save).toHaveFocus();
  trigger.element().focus();
  await expect.element(save).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
  expect(page.getByRole("dialog", { name: "Edit profile" }).query()).toBeNull();
});

it("respects disabled Escape cancellation and consumer preventDefault", async () => {
  const cancel = vi.fn((event: Event) => event.preventDefault());
  const screen = await render(Dialog, {
    props: { label: "Confirm", open: true, preventEscape: true, onCancel: cancel },
    slots: { default: () => h("button", "Keep working") },
  });
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog", { name: "Confirm" })).toHaveAttribute("open");
  expect(cancel).toHaveBeenCalledOnce();
  await screen.rerender({ preventEscape: false });
  await userEvent.keyboard("{Escape}");
  expect(cancel).toHaveBeenCalledTimes(2);
  await expect.element(page.getByRole("dialog", { name: "Confirm" })).toHaveAttribute("open");
});

it("preserves native dialog-form return values and emits one close event", async () => {
  const close = vi.fn();
  const update = vi.fn();
  await render(Dialog, {
    props: { label: "Confirm", open: true, onClose: close, "onUpdate:open": update },
    slots: {
      default: () =>
        h("form", { method: "dialog" }, [h("button", { value: "accepted" }, "Accept")]),
    },
  });
  await page.getByRole("button", { name: "Accept" }).click();
  await vi.waitFor(() => expect(close).toHaveBeenCalledExactlyOnceWith("accepted"));
  expect(update).toHaveBeenCalledExactlyOnceWith(false);
});

it("can be non-modal and keeps the page available", async () => {
  await render(Dialog, {
    props: { label: "Help", open: true, mode: "non-modal" },
    slots: { default: () => h("button", "Dismiss help") },
  });
  const dialog = page.getByRole("dialog", { name: "Help" });
  await expect.element(dialog).toHaveAttribute("open");
  expect(dialog.element().matches(":modal")).toBe(false);
});

it("keeps a reopened dialog open when an earlier close event is still queued", async () => {
  const open = ref(true);
  const mode = ref<"modal" | "non-modal">("modal");
  await render(() =>
    h(
      Dialog,
      {
        label: "Switch mode",
        open: open.value,
        mode: mode.value,
        "onUpdate:open": (value: boolean) => {
          open.value = value;
        },
      },
      () => h("button", "Action"),
    ),
  );
  await expect.element(page.getByRole("dialog", { name: "Switch mode" })).toHaveAttribute("open");
  mode.value = "non-modal";
  await vi.waitFor(() =>
    expect(page.getByRole("dialog", { name: "Switch mode" }).element().matches(":modal")).toBe(
      false,
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect(open.value).toBe(true);
});

it("runs the authored modal Musea interaction", async () => {
  const screen = await render(DialogExample);
  await runMuseaPlay(dialogForm, screen.container);
});

it("runs the exact Musea preview context in a native browser", async () => {
  const screen = await render(DialogExample);
  await runMuseaPreviewPlay(dialogForm, screen.container);
});
