import { expect, it } from "vitest";
import { render } from "vitest-browser-vue";
import { h } from "vue";

import { runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";

it("does not invent accessible checkbox names from their submitted values", async () => {
  const screen = await render(() =>
    h("section", [
      h("input", { type: "checkbox", value: "accept" }),
      h("label", ["Agree", h("input", { type: "checkbox", value: "different" })]),
      h("input", { type: "submit", value: "Send" }),
    ]),
  );
  await runMuseaPreviewPlay(({ canvas }) => {
    expect(canvas.queryByRole("checkbox", { name: "accept" })).toBeNull();
    expect(canvas.getByRole("checkbox", { name: "Agree" })).toBeInstanceOf(HTMLInputElement);
    expect(canvas.getByRole("button", { name: "Send" })).toBeInstanceOf(HTMLInputElement);
  }, screen.container);
});

it("finds modal controls that escape ancestor inertness and excludes explicitly inert descendants", async () => {
  const screen = await render(() =>
    h("div", { inert: true }, [
      h("dialog", { "aria-label": "Modal" }, [
        h("button", "Available"),
        h("div", { inert: true }, [h("button", "Unavailable")]),
      ]),
    ]),
  );
  const dialog = screen.container.querySelector("dialog")!;
  dialog.showModal();
  try {
    await runMuseaPreviewPlay(({ canvas }) => {
      expect(canvas.getByRole("dialog", { name: "Modal" })).toBe(dialog);
      expect(canvas.getByRole("button", { name: "Available" })).toBeInstanceOf(HTMLButtonElement);
      expect(canvas.queryByRole("button", { name: "Unavailable" })).toBeNull();
    }, screen.container);
  } finally {
    dialog.close();
  }
});

it("bounds pending asynchronous assertions and ignores their late completion", async () => {
  const screen = await render(() => h("p", "Canvas"));
  await runMuseaPreviewPlay(async ({ waitFor }) => {
    await expect(waitFor(() => new Promise<never>(() => {}), { timeout: 20 })).rejects.toThrow(
      "timed out",
    );
    let finish!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const operation = waitFor(() => pending, { timeout: 20 });
    await expect(operation).rejects.toThrow("timed out");
    finish("late");
    await Promise.resolve();
    await expect(operation).rejects.toThrow("timed out");
    expect(await waitFor(() => "next")).toBe("next");
  }, screen.container);
});

it.each([false, true])(
  "removes an expired assertion failure (wrapped: %s) while preserving later work",
  async (wrapped) => {
    const screen = await render(() => h("p", "Canvas"));
    const report = await runMuseaPreviewPlay(async ({ waitFor, expect: assert }) => {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const expired = waitFor(
        async () => {
          await pending;
          try {
            assert("expired").toBe("expected");
          } catch (cause) {
            throw wrapped ? new Error("wrapped expired assertion", { cause }) : cause;
          }
        },
        { timeout: 20 },
      );
      await expect(expired).rejects.toThrow("timed out");
      assert("subsequent assertion").toBe("subsequent assertion");
      release();
      await pending;
      await Promise.resolve();
      await waitFor(() => assert("new wait").toBe("new wait"));
    }, screen.container);
    expect(report.trace.some((entry) => entry.name.includes("subsequent assertion"))).toBe(true);
    expect(report.trace.some((entry) => entry.name.includes("new wait"))).toBe(true);
    expect(report.trace.some((entry) => entry.name.includes("expired"))).toBe(false);
  },
);

it.each(["cause", "aggregate"])(
  "removes retried expectation failures through %s wrappers",
  async (kind) => {
    const screen = await render(() => h("p", "Canvas"));
    let attempts = 0;
    const report = await runMuseaPreviewPlay(async ({ waitFor, expect: assert }) => {
      await waitFor(() => {
        if (++attempts === 1) {
          try {
            assert("loading").toBe("ready");
          } catch (cause) {
            const wrapper = new Error("retry", { cause });
            if (kind === "cause") throw wrapper;
            const aggregate = new AggregateError([wrapper], "retry aggregate");
            Object.defineProperty(aggregate, "cause", { value: aggregate });
            throw aggregate;
          }
        }
        assert("ready").toBe("ready");
      });
    }, screen.container);
    expect(attempts).toBe(2);
    expect(report.trace.some((entry) => entry.name.includes("loading"))).toBe(false);
    expect(report.trace.some((entry) => entry.name.includes("ready"))).toBe(true);
  },
);
