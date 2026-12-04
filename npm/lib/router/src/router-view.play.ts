/** Render loaded data through the typed route slot. */
export const loadedView: MuseaPlay = async ({ canvas, userEvent, expect, step, waitFor }) => {
  await step("Render loader data", async () => {
    await userEvent.click(canvas.getByRole("button", { name: "Visit Ada" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Loaded page" })).toHaveTextContent("Hello, Ada"),
    );
  });
  await step("Render the home route", async () => {
    await userEvent.click(canvas.getByRole("button", { name: "Go home" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Loaded page" })).toHaveTextContent("Home"),
    );
  });
};
