/** Accept validators through the dependency-free Standard Schema v1 protocol. */

/** One validation issue. Path keys retain their original types, including symbols and array indices. */
export interface ValidationIssue {
  readonly message: string;
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
}

/** A successful transformed output, or the original issues returned by the validator. */
export type ValidationResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: readonly ValidationIssue[] };

/**
 * Structural Standard Schema v1 boundary. Existing validators can be passed directly.
 * @see https://standardschema.dev/
 */
export interface StandardSchema<Input = unknown, Output = Input> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
    readonly validate: (
      value: unknown,
      options?: { readonly libraryOptions?: Record<string, unknown> | undefined } | undefined,
    ) => ValidationResult<Output> | Promise<ValidationResult<Output>>;
  };
}

/** Extract a schema's input type, before transformations. */
export type SchemaInput<Schema extends StandardSchema> = NonNullable<
  Schema["~standard"]["types"]
>["input"];
/** Extract a schema's output type, after transformations. */
export type SchemaOutput<Schema extends StandardSchema> = NonNullable<
  Schema["~standard"]["types"]
>["output"];

/** A validation failure. Validator exceptions remain distinct and propagate unchanged. */
export class ValidationError extends Error {
  readonly issues: readonly ValidationIssue[];

  constructor(issues: readonly ValidationIssue[]) {
    super(issues.map((issue) => issue.message).join("; ") || "Validation failed");
    this.name = "ValidationError";
    this.issues = issues;
  }
}

/** Validate unknown IO at a boundary and preserve the validator's transformed output. */
export async function validate<Input, Output>(
  schema: StandardSchema<Input, Output>,
  value: unknown,
): Promise<ValidationResult<Output>> {
  return schema["~standard"].validate(value);
}

/** Parse unknown IO, throwing ValidationError for declared issues. Empty issue arrays still indicate failure. */
export async function parse<Input, Output>(
  schema: StandardSchema<Input, Output>,
  value: unknown,
): Promise<Output> {
  const result = await validate(schema, value);
  if (result.issues !== undefined) throw new ValidationError(result.issues);
  return result.value;
}

/** Normalize a field path without joining keys into an ambiguous dotted string. */
export function issuePath(issue: ValidationIssue): readonly PropertyKey[] {
  return (issue.path ?? []).map((segment) => (typeof segment === "object" ? segment.key : segment));
}
