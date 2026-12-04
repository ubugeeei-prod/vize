/** Navigate through a typed route, render its data, and traverse owned history. */
export const routerHistory: MuseaPlay = async ({ canvas, userEvent, expect, step, waitFor }) => {
  await step("Load the selected page", async () => {
    await userEvent.click(canvas.getByRole("link", { name: "Ada" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Current page" })).toHaveTextContent(
        /^Hello, Ada$/,
      ),
    );
  });
  await step("Return through local history", async () => {
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Current page" })).toHaveTextContent(/^Home$/),
    );
    expect(canvas.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  });
};
