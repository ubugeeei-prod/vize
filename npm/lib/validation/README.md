# Validation

Use [Standard Schema v1](https://standardschema.dev/) at form, request, and server boundaries.
The source contains a structural protocol type and has no runtime validator dependency.
Inputs and transformed outputs keep their separate inferred types.

This source package is experimental and unpublished:

```sh
node tools/commands/lib/build.ts npm/lib/validation
vize lib --registry /path/to/vize/npm/lib/validation pull validation/use-validation --with-examples
```

```ts
import { parse } from "./composables/validation/schema.ts";
import { useValidation } from "./composables/validation/use-validation.ts";

// schema implements the Standard Schema v1 protocol.
const value = await parse(schema, unknownInput);
const form = useValidation(schema);
const result = await form.validate(unknownInput);
if (result.issues === undefined) console.log(result.value);
```

`validate` returns the validator's original result. `parse` returns the transformed output or
throws `ValidationError` with the original issues. An empty `issues` array still indicates
failure. Exceptions thrown by a validator propagate separately from declared validation issues.
`issuePath` preserves symbols, array indices, and literal dots without flattening a path into
an ambiguous string. `SchemaInput` and `SchemaOutput` expose the corresponding inferred types.

`useValidation` exposes result, issues, pending, and validator errors as read-only refs.
Each call returns its own result; only the latest call writes visible state. Reset and Vue
scope disposal invalidate pending writes. Validation itself follows the schema's protocol,
which does not define transport cancellation. Invalid input does not throw; validator failures do.

The optional example includes its Art and Musea `play`. Run `pnpm --dir npm/lib/validation check`
and `pnpm --dir npm/lib/validation test` for strict types and Chromium Browser Mode.
