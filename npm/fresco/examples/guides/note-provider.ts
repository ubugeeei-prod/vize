import type { MarkdownBlockProvider } from "@vizejs/fresco";

export const noteProvider: MarkdownBlockProvider = {
  render(block) {
    if (block.type !== "quote") return undefined;
    return [
      {
        key: `note-${block.line}`,
        spans: [{ text: `NOTE: ${block.content}`, fg: "yellow", bold: true }],
      },
    ];
  },
};
