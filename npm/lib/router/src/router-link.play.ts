/** Navigate through typed links and observe the loaded page. */
export const navigation: MuseaPlay = async ({ canvas, userEvent, expect, step, waitFor }) => {
  await step("Load a typed destination", async () => {
    await userEvent.click(canvas.getByRole("link", { name: "Ada" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Current page" })).toHaveTextContent("Hello, Ada"),
    );
    expect(canvas.getByRole("link", { name: "Ada" })).toHaveAttribute("aria-current", "page");
  });
  await step("Return home", async () => {
    await userEvent.click(canvas.getByRole("link", { name: "Home" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Current page" })).toHaveTextContent("Home"),
    );
  });
};
