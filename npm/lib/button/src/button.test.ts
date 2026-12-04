import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-vue";
import { h } from "vue";

import { runMuseaPlay } from "../../../../tools/support/lib/musea-browser.ts";
import Example from "./button-example.vue";
import { activation } from "./button.play.ts";

import Button from "./button.vue";

test("forwards native attributes and emits one pointer activation", async () => {
  const onClick = vi.fn();
  await render(Button, {
    attrs: { id: "save", class: "custom", "aria-label": "Save changes" },
    props: { onClick },
    slots: { default: () => "Save" },
  });
  const button = page.getByRole("button", { name: "Save changes" });

  await expect.element(button).toHaveAttribute("type", "button");
  await expect.element(button).toHaveAttribute("id", "save");
  await expect.element(button).toHaveClass("custom");
  await expect.element(button).toHaveTextContent("Save");
  await button.click();

  expect(onClick).toHaveBeenCalledOnce();
  expect(onClick.mock.calls[0]?.[0]).toBeInstanceOf(MouseEvent);
});

test("supports native Tab, Enter, and Space activation", async () => {
  const onClick = vi.fn();
  await render(Button, { props: { onClick }, slots: { default: () => "Save" } });
  const button = page.getByRole("button", { name: "Save" });

  await userEvent.tab();
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(onClick).toHaveBeenCalledTimes(1);
  await userEvent.keyboard(" ");
  expect(onClick).toHaveBeenCalledTimes(2);
});

test("forwards undeclared native events to the button", async () => {
  const onFocus = vi.fn();
  await render(Button, {
    attrs: { onFocus, "aria-label": "Save" },
    slots: { default: () => "Save" },
  });

  await userEvent.tab();

  await expect.element(page.getByRole("button", { name: "Save" })).toHaveFocus();
  expect(onFocus).toHaveBeenCalledOnce();
  expect(onFocus.mock.calls[0]?.[0]).toBeInstanceOf(FocusEvent);
});

test.each(["disabled", "loading"] as const)(
  "%s prevents activation and leaves the tab order",
  async (state) => {
    const onClick = vi.fn();
    await render(() =>
      h("div", [
        h(Button, { [state]: true, onClick }, () => "Save"),
        h("button", { type: "button" }, "Next"),
      ]),
    );
    const button = page.getByRole("button", { name: "Save", exact: true });

    await expect.element(button).toBeDisabled();
    await button.click({ force: true });
    await userEvent.tab();

    expect(onClick).not.toHaveBeenCalled();
    await expect.element(page.getByRole("button", { name: "Next" })).toHaveFocus();
  },
);

test("loading exposes its state and returns to an enabled idle state", async () => {
  const onClick = vi.fn();
  const screen = await render(Button, {
    props: { loading: true, onClick },
    slots: { default: () => "Save" },
  });
  const button = page.getByRole("button", { name: "Save" });

  await expect.element(button).toHaveAttribute("aria-busy", "true");
  await expect.element(button).toHaveAttribute("data-loading", "");
  await screen.rerender({ loading: false });
  await expect.element(button).toBeEnabled();
  await expect.element(button).not.toHaveAttribute("aria-busy");
  await expect.element(button).not.toHaveAttribute("data-loading");
  await button.click();

  expect(onClick).toHaveBeenCalledOnce();
});

test("defaults to a non-submitting button inside a form", async () => {
  const onSubmit = vi.fn((event: Event) => event.preventDefault());
  await render(() => h("form", { onSubmit }, [h(Button, null, () => "Save")]));

  await page.getByRole("button", { name: "Save" }).click();

  expect(onSubmit).not.toHaveBeenCalled();
});

test("submit keeps the native form submitter and emits once", async () => {
  const onClick = vi.fn();
  const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
  await render(() =>
    h("form", { onSubmit }, [h(Button, { type: "submit", onClick }, () => "Save")]),
  );
  const button = page.getByRole("button", { name: "Save" });

  await button.click();

  expect(onClick).toHaveBeenCalledOnce();
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(onSubmit.mock.calls[0]?.[0].submitter).toBe(button.element());
});

test("reset restores the native input's default value", async () => {
  await render(() =>
    h("form", [
      h("label", ["Name", h("input", { name: "name", defaultValue: "Initial" })]),
      h(Button, { type: "reset" }, () => "Reset"),
    ]),
  );
  const input = page.getByRole("textbox", { name: "Name" });
  await input.fill("Edited");

  await page.getByRole("button", { name: "Reset" }).click();

  await expect.element(input).toHaveValue("Initial");
});

test("Musea: Button / Activation", async () => {
  const screen = await render(Example);
  await runMuseaPlay(activation, screen.container);
});
