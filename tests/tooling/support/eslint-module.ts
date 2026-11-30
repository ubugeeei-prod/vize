// The slice of ESLint the oracles use. ESLint resolves from the benchmark
// package at run time, so its own declarations are not visible to this project.
export interface EslintMessage {
  readonly ruleId: string | null;
  readonly messageId?: string;
  readonly message: string;
  readonly severity: number;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly fatal?: boolean;
  readonly fix?: { readonly range: readonly [number, number]; readonly text: string };
}

export interface EslintModule {
  readonly ESLint: new (options: Readonly<Record<string, unknown>>) => {
    lintText(
      source: string,
      options: { readonly filePath: string },
    ): Promise<readonly { readonly messages: readonly EslintMessage[] }[]>;
  };
}
