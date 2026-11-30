export interface LintResult {
  readonly messages: readonly { readonly help?: unknown }[];
}

/** Drops the help text, whose level is a command-line choice, from every message. */
export function withoutHelp<Result extends LintResult>(packet: readonly Result[]) {
  return packet.map((result) => ({
    ...result,
    messages: result.messages.map((message) => {
      const normalized = { ...message };
      delete normalized.help;
      return normalized;
    }),
  }));
}
