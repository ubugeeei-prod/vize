// The smoke programs run inside a consumer project where the packed
// @vizejs/unplugin is installed; the repository's tooling project only needs
// the surface they touch.
declare module "@vizejs/unplugin" {
  export const vizeUnplugin: {
    raw(
      options: Record<string, unknown>,
      meta: { framework: string; versions: Record<string, string> },
    ): { transform?: unknown };
  };
}

declare module "@vizejs/unplugin/bun" {
  const vize: (options?: Record<string, unknown>) => unknown;
  export default vize;
}
