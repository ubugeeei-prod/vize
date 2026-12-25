/** Refresh an explicitly owned query cache. */
export const sharedQuery: MuseaPlay = async ({ canvas, userEvent, expect, step, waitFor }) => {
  await step("Refresh cached data", async () => {
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Cached message" })).toHaveTextContent(
        "Revision 1",
      ),
    );
    await userEvent.click(canvas.getByRole("button", { name: "Refresh message" }));
    await waitFor(() =>
      expect(canvas.getByRole("status", { name: "Cached message" })).toHaveTextContent(
        "Revision 2",
      ),
    );
  });
};
