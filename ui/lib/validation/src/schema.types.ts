import { expectTypeOf } from "vitest";

import { parse, type SchemaInput, type SchemaOutput, type StandardSchema } from "./schema.ts";
import { useValidation } from "./use-validation.ts";

const schema: StandardSchema<string, number> = {
  "~standard": { version: 1, vendor: "fixture", validate: () => ({ value: 1 }) },
};
expectTypeOf<SchemaInput<typeof schema>>().toEqualTypeOf<string>();
expectTypeOf<SchemaOutput<typeof schema>>().toEqualTypeOf<number>();
expectTypeOf(parse(schema, "1")).toEqualTypeOf<Promise<number>>();
const state = useValidation(schema);
const result = state.result.value;
if (result && result.issues === undefined) {
  expectTypeOf(result.value).toEqualTypeOf<number>();
  // @ts-expect-error Transformed output is not the input type.
  const input: string = result.value;
  void input;
}
