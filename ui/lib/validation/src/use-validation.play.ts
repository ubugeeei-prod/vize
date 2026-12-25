/** Validate a native form through its public controls. */
export const validInput: MuseaPlay = async ({ canvas, userEvent, expect, step, waitFor }) => {
  await step("Transform a valid input", async () => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Amount" }), "42");
    await userEvent.click(canvas.getByRole("button", { name: "Validate" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Validation result" })).toHaveTextContent(/^42$/),
    );
  });
};
