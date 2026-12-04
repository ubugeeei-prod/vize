/// <reference path="../../../builder/vite-musea/client.d.ts" />

/** The gallery and browser test exercise the same locally editable example. */
export const activation: MuseaPlay = async ({ canvas, userEvent, expect, step }) => {
  const button = canvas.getByRole("button", { name: "Activated 0 times" });
  expect(button).toHaveAttribute("type", "button");

  await step("Activate once", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 1 times");
  });

  await step("Activate again", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 2 times");
  });
};
