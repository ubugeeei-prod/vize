/// <reference path="../../../builder/vite-musea/client.d.ts" />

/** Exercise a template ref subscription through the example's visible count. */
export const subscription: MuseaPlay = async ({ canvas, userEvent, expect, step }) => {
  const button = canvas.getByRole("button", { name: "Activated 0 times" });

  await step("Receive the first native click", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 1 times");
  });

  await step("Keep exactly one subscription", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 2 times");
  });
};
