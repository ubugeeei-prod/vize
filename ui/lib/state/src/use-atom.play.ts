/** Demonstrate that a local write updates only the dependent value. */
export const counter: MuseaPlay = async ({ canvas, userEvent, expect, step }) => {
  await step("Increment owned state", async () => {
    await userEvent.click(canvas.getByRole("button", { name: "Increment 0" }));
    expect(canvas.getByRole("status", { name: "Double" })).toHaveTextContent("2");
  });
};
