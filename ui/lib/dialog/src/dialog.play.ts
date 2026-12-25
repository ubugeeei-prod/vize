/** Open and submit the native form inside a modal dialog. */
export const dialogForm: MuseaPlay = async ({ canvas, userEvent, expect, step, waitFor }) => {
  const trigger = canvas.getByRole("button", { name: "Edit profile" });
  await step("Open an accessible modal", async () => {
    await userEvent.click(trigger);
    expect(canvas.getByRole("dialog", { name: "Edit profile" })).toHaveAttribute("open");
    await userEvent.type(canvas.getByRole("textbox", { name: "Name" }), "Ada");
  });
  await step("Submit and return focus", async () => {
    await userEvent.click(canvas.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(canvas.queryByRole("dialog", { name: "Edit profile" })).toBe(null));
    expect(trigger.ownerDocument.activeElement).toBe(trigger);
  });
};
