---
title: Type Checking
description: Type-check Vue SFCs with TypeScript 7.1 content mappers. tsrs can run the same project.
---

# Type Checking

Type-check `.vue` files with TypeScript 7.1 or newer and Vize's
[content mapper](./content-mapper.md). TypeScript reports the same `TS####`
diagnostics on the line in your `.vue` file.

[tsrs](https://github.com/oxc-project/tsrs) can check that same project. It is a
Rust compiler for TypeScript 7.1, so you change the command, not the `tsconfig`.

> [!NOTE]
> Type checking is part of the alpha. Compare the results with your current
> `vue-tsc` command before you replace the CI step. See [Stability](../stability.md).

## Recommended: TypeScript 7.1

Content mappers need TypeScript 7.1 or newer. Install `vize` and the compiler, then
name the mapper in `tsconfig.json`:

```bash
vp install -D vize typescript
```

```json
{
  "compilerOptions": {
    "module": "preserve",
    "strict": true,
    "noEmit": true
  },
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"]
    }
  ],
  "include": ["src"]
}
```

A content mapper is an external program. TypeScript runs it only when you opt in:

```bash
tsc --runExternalCode --noEmit -p tsconfig.json
```

That replaces `vue-tsc --noEmit`. Mapper options, template directives, and editor setup are in the [Content Mapper guide](./content-mapper.md).

> [!WARNING]
> Update if you still use the 7.1 beta. On Node.js 22.15–22.21.0 and 24.0–24.9, its `tsc` starts the native
> compiler without your environment variables
> ([nodejs/node#60029](https://github.com/nodejs/node/pull/60029)). Without `PATH`, the
> mapper process cannot start. TypeScript then reports `TS18070` and, on some `.vue` files,
> `TS18069` "The content mapper process failed while handling the project request".

### With Bun

Bun 1.5 has its own TypeScript 7.1 checker, which runs the same mapper with the same
`tsconfig.json`:

```bash
bun check --no-script --runExternalCode
```

`--no-script` makes Bun run its checker even if `package.json` has a `check` script. See the
[Bun guide](./bun.md#type-checking-with-bun-check).

### Project references

If `tsconfig.json` is a solution-style root with `"files": []` and `references`, as in
`create-vue` projects, `tsc --runExternalCode --noEmit -p tsconfig.json` checks nothing and
still exits successfully. `bun check` checks the referenced projects. Declare
`contentMappers` in each referenced project that includes `.vue` files, such as
`tsconfig.app.json`, and run `tsc -b --runExternalCode` or
`tsc --runExternalCode --noEmit -p tsconfig.app.json`. See
[Project references](./content-mapper.md#project-references-solution-style-tsconfig).

### Declarations for a library

Emit the `.d.ts` files you publish with Vize itself, not through the content mapper:

```bash
vize check src --declaration --declaration-dir dist
```

This checks the project and writes declarations for its `.vue` and TypeScript sources;
`vize build --declaration` writes them for the SFCs it builds. The declarations depend
only on `vue`: each `.vue.d.ts` imports Vize's helper types from a `__vize_helpers.d.ts`
written next to it, so consumers type-check with vue-tsc or Vize without installing
Vize, with or without `skipLibCheck`.

Don't publish the declarations that `tsc --declaration --runExternalCode` (or tsdown's
`dts.tsgo.runExternalCode`) writes for `.vue` files. The mapper projects each component
with Vize's shared helper types, and the content mapper protocol gives a mapper no way to
add to emitted declarations. Those files name helpers that only exist while Vize is
checking, so a consumer reports `TS2304`, or types the component as `any` under
`skipLibCheck`. Keep using `tsc --runExternalCode --noEmit` to check, and `vize check
--declaration` to emit.

## tsrs

Install tsrs and pass the same flag. The `contentMappers` entry does not change:

```bash
vp install -D tsrs
tsrs --runExternalCode --noEmit -p tsconfig.json
```

Pin the tsrs version while you evaluate it. tsrs follows a TypeScript 7.1
snapshot, and a newer snapshot can change which diagnostics you see. Upstream
does not support `--init` or `--showConfig`. tsrs 0.18.0 does not publish
Windows or Intel macOS packages. For the editor, start `tsrs --lsp`.

## Coming from vue-tsc

| You use today                           | With Vize                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `vue-tsc --noEmit`                      | `tsc --runExternalCode --noEmit` with the mapper above                                          |
| `vue-tsc -p tsconfig.app.json --noEmit` | `tsc --runExternalCode --noEmit -p tsconfig.app.json`                                           |
| `vue-tsc --build`                       | `tsc -b --runExternalCode` with the mapper in each referenced project                           |
| `vue-tsc --declaration --emitDeclarationOnly` | `vize check --declaration` (see [Declarations for a library](#declarations-for-a-library))  |
| the same project on tsrs                | `tsrs --runExternalCode --noEmit -p tsconfig.app.json`                                          |
| Vue - Official extension diagnostics    | a TypeScript 7.1 host with content mappers, or the [Vize language server](./language-server.md) |

## Type-checking policy

> We are NOT aiming for full vue-tsc compatibility. We are aiming for something more correct and more precise.

vue-tsc, `@vue/content-mapper` and TypeScript are references, not the specification. When
Vize and vue-tsc disagree, the authored code decides. If Vize is right, it keeps the behavior.
If Vize is wrong, the difference is a bug. Positions, codes and messages are chosen for
accuracy, such as the exact attribute rather than the whole tag.

So Vize reports some real mistakes that vue-tsc misses:

- A prop keeps its declared type when a sibling prop's type can't be resolved, where vue-tsc
  turns the props into `any`.
- A listener on a native element receives a DOM `Event`, even for a name such as
  `@before-enter` on a `<div>`.
- Content passed to a slot the component doesn't declare is an error, on by default.

[Type checking beyond vue-tsc](./type-checking-beyond-vue-tsc.md) lists each case with a small
example, the diagnostic Vize reports and what vue-tsc 3.3 reports. It also covers editor answers
that are more precise than Volar's.

## Also available: `vize check`

`vize check` type-checks `.vue`, `.ts`, `.tsx`, and `.d.ts` files with the
Vize checker and a native TypeScript executable installed by your project. New projects
should use the TypeScript 7.1 content mapper above. Use `vize check` for its command, including
virtual TypeScript inspection and the check server.

With TypeScript 7.1 or newer installed and no `contentMappers` in the `tsconfig`, the command ends
with a recommendation to use the content mapper. It is not a deprecation: `vize check` stays
supported, and `--quiet` hides the message.

In a Vite+ project that uses the [Vize helper](./vite-plus.md), the generated
task still runs this command:

```bash
vp run typecheck
```

Install `vize` and run it directly when you are not on Vite+:

```bash
vp install -D vize typescript@7.1.0-beta
vp exec vize check
```

Vize does not bundle or download the native compiler. The CLI, language server, and type-aware
linting share runtime discovery from the selected project's dependencies. Explicit
`--corsa-path`, `typeChecker.corsaPath`, or `CORSA_PATH` settings take priority. When a selected
`tsconfig` lives in another package, its package provides the runtime; unrelated workspace
caches and Vize's own dependencies are not runtime sources. Global executables require an
explicit path; discovery does not search `HOME`, global npm installations, or `PATH`.

To retain TypeScript 6 for other tools, use a project alias for the native compiler:

```bash
vp install -D typescript-native@npm:typescript@7.1.0-beta
```

A missing runtime is an error for operations that need type information. Formatting and
syntax-only operations work independently. Compiler capabilities are checked separately:
installing an executable does not guarantee that its API supports every editor operation.

With no arguments, `vize check` reads `files`, `include`, and `exclude` from the nearest
`tsconfig.json`. Pass paths or a different project to narrow the run:

```bash
vize check src
vize check --tsconfig tsconfig.app.json
```

`vize check --tsrs-path node_modules/.bin/tsrs` selects tsrs as the packaged
checker's runtime. The recommended way to use tsrs is the `tsrs --runExternalCode`
command above, which runs the content mapper itself.

## What the output looks like

Given this component:

```vue
<script setup lang="ts">
const props = defineProps<{ step: number }>();
const emit = defineEmits<{ change: [value: number] }>();
</script>

<template>
  <button @click="emit('change', props.step.toFixed())">{{ props.stepp }}</button>
</template>
```

`vize check` reports both template mistakes at their source position. A
TypeScript 7.1 or tsrs run reports the same codes in that compiler's format:

```diagnostic
src/Counter.vue
  error:7:34 [TS2345] Argument of type 'string' is not assignable to parameter of type 'number'.
  error:7:66 [TS2551] Property 'stepp' does not exist on type ... Did you mean 'step'?

✗ Type checked 1 files in 487.30ms
  2 error(s)
```

The exit code is non-zero when there are errors, so the command can gate CI as is. Use
`--format json` for machine-readable output and `--max-warnings 0` to fail on warnings too.

Template diagnostics that usually come in numbers — attributes a component neither declares nor
forwards, attributes an HTML or SVG element does not define, and listeners for events a component
does not declare — print as one block per kind: every location, one source frame, and a hint with
the fix and the exact `tsconfig.json` setting that turns the check off. `--verbose` prints each of
them in full instead. The totals, the exit code and `--format json` always include every diagnostic.

## What gets checked

| Area                                                               | Checked by default | Turn off with                       |
| ------------------------------------------------------------------ | ------------------ | ----------------------------------- |
| `<script>` and `<script setup>` code                               | Yes                | Exclude the file in `tsconfig`      |
| Template expressions and bindings                                  | Yes                | `--no-check-template-bindings`      |
| Props passed to child components                                   | Yes                | `--no-check-props`                  |
| Emitted events and their payloads                                  | Yes                | `--no-check-emits`                  |
| Options API template bindings (`data`, `computed`, `methods`, ...) | Yes                | `vue.typeChecker.optionsApi: false` |
| Plain `.ts` / `.tsx` / `.d.ts` files                               | Yes                | Exclude the file in `tsconfig`      |

The same switches are available in `vite.config.ts`:

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  typeChecker: {
    checkProps: true,
    checkEmits: true,
    checkTemplateBindings: true,
    optionsApi: true,
  },
});
```

Set `vue.typeChecker.enabled: false` to leave type checking to your current tool. The same `vue`
section works with the plain Vite plugin; see the
[configuration reference](./configuration-reference.md) for every key.

### Bare attributes on native elements

A bound value on a native element is checked against that element's attribute type, so
`<img :alt="1">` is TS2322. A bare attribute such as `<img src="/a.png" alt>` is not reported.
Vue renders it as `alt=""`, and in HTML a bare attribute means the attribute is present with
an empty value. That is valid for every attribute, and `alt=""` is the standard markup for a
decorative image.

Neither TypeScript value describes it correctly:

- vue-tsc types it as `true` and reports `Type 'boolean' is not assignable to type 'string'` on
  `<img alt>`, which is correct markup.
- Typing it as `""` would reject `<input disabled>` and `<input checked>`, because Vue's
  boolean attribute types (`Booleanish`) don't include `""`.

To pass a computed value, bind it, for example `:alt="label"`. The bound value is checked.

## Global types and auto-imports

For Vue Router's experimental resolver and parsed route parameters, see
[Experimental Router Types](./experimental-router-types.md) for the project-local opt-in.

Vize only sees what your TypeScript project sees. Globals added through `declare module "vue"`,
and generated files such as `auto-imports.d.ts` or `components.d.ts`, must be matched by the
`include` globs of the `tsconfig.json` you check:

```json
{
  "include": ["src/**/*.ts", "src/**/*.tsx", "src/**/*.vue", "src/**/*.d.ts"]
}
```

> [!TIP]
> If `$t`, `$route`, or an auto-imported component shows up as "does not exist", the declaration
> file is usually outside `include`. Add it there, or point `--tsconfig` at the project that has it.

`vue-tsc` runs on the JavaScript compiler. TypeScript 7.1 and tsrs run on a native
compiler. The
[type checker benchmark](../architecture/performance.md#benchmark-type-checker) shows measured
differences for `vize check`. Diagnostics can still differ in edge cases, which is why the
[migration guide](./migration.md#replace-a-check-command-after-comparing-output) asks you to
compare before switching.

## Debugging a diagnostic

Vize turns each SFC into virtual TypeScript before checking it. When a diagnostic looks wrong,
look at that generated code:

```bash
vize check --show-virtual-ts src/components/Counter.vue
```

`--save-virtual-ts-for <file>` writes it next to the component instead, and `--profile` writes
timings and all virtual files under `node_modules/.vize`. Include the output when you
[report a bug](./testing.md).

## Speed on large projects

These controls apply to `vize check`. A TypeScript 7.1 or tsrs run uses that
compiler's own project, not these flags.

`vize check` checks each project as one native TypeScript program with up to eight checker workers.
`--servers` splits a project across several programs, but they can miss globals that a package
declares and report false errors, so leave it unset.

[Type-check performance](./check-performance.md) covers profiling and tuning in detail. For fast
repeated runs during development, keep a server running (Unix only) and point checks at it:

```bash
vize check-server --socket /tmp/vize-check.sock
vize check --socket /tmp/vize-check.sock src
```

## Related

- [Content Mapper](./content-mapper.md) for the TypeScript 7.1 setup
- [Type checking beyond vue-tsc](./type-checking-beyond-vue-tsc.md) for what Vize reports that vue-tsc misses
- [CLI reference: `vize check`](./cli.md#check)
- [Language server](./language-server.md) for type errors in the editor
- [Type-aware lint rules](../rules/type-and-script.md), which reuse the same checker
- [JSX and TSX type checking](./jsx.md)
