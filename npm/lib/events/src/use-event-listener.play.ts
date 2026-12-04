/** Exercise a template ref subscription through the example's visible count. */
export const subscription: MuseaPlay = async (context) => {
  const { canvas, userEvent, expect } = context;
  const button = canvas.getByRole("button", { name: "Activated 0 times" });

  await context.step("Receive the first native click", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 1 times");
  });

  await context.step("Keep exactly one subscription", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 2 times");
  });
};
