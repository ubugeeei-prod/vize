/** Request a Web resource through the example's explicit control. */
export const requestState: MuseaPlay = async ({ canvas, userEvent, expect, step, waitFor }) => {
  await step("Load a response", async () => {
    await userEvent.click(canvas.getByRole("button", { name: "Load message" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Request result" })).toHaveTextContent("Loaded"),
    );
  });
};
