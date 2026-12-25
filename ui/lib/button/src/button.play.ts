/** The gallery and browser test exercise the same locally editable example. */
export const activation: MuseaPlay = async (context) => {
  const { canvas, userEvent, expect } = context;
  const button = canvas.getByRole("button", { name: "Activated 0 times" });
  expect(button).toHaveAttribute("type", "button");

  await context.step("Activate once", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 1 times");
  });

  await context.step("Activate again", async () => {
    await userEvent.click(button);
    expect(button).toHaveTextContent("Activated 2 times");
  });
};
