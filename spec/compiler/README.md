# Compiler

About 1,100 small templates and components, and what the official Vue compilers
make of them for Vapor, for the virtual DOM and for the server.

The inputs, and whether each one is valid, belong to Vue. The code is only how the
official compilers write it today, and it is different for each output and release.
Yours can look different and still be right.

## Where to look

| Path                               | Content                                      |
| ---------------------------------- | -------------------------------------------- |
| [`cases/`](./cases)                | The inputs. Start here.                      |
| [`vue-3.6/vapor`](./vue-3.6/vapor) | Vapor, in Vue 3.6                            |
| [`vue-3.6/vdom`](./vue-3.6/vdom)   | The virtual DOM: what is different from 3.5  |
| [`vue-3.6/ssr`](./vue-3.6/ssr)     | Server rendering: what is different from 3.5 |
| [`vue-3.5/vdom`](./vue-3.5/vdom)   | The virtual DOM, in Vue 3.5                  |
| [`vue-3.5/ssr`](./vue-3.5/ssr)     | Server rendering, in Vue 3.5                 |
| [`json/`](./json)                  | All of it as JSON, in the same folders       |

| Chapter         | Topics                                                                     |
| --------------- | -------------------------------------------------------------------------- |
| `01-syntax`     | Text, character references, interpolations, comments, elements, attributes |
| `02-directives` | Every built-in directive, and custom directives                            |
| `03-components` | Components, `<component>`, and `<Teleport>` and its siblings               |
| `04-vdom`       | Patch flags, hoisting and cached handlers, which only the virtual DOM has  |
| `05-sfc`        | Whole `.vue` files: blocks, macros, bindings, the Options API              |

## Numbers

Each topic has numbered groups, and each case has a number that starts with the
number of its group:

```pkl
`2 Chains` {
  `201 v-if with v-else` = #"<div v-if="show">yes</div><div v-else>no</div>"#
```

This case is `v-if-201` everywhere. A number stays with its case, so you can refer
to it from your own tests. Group 9 has the inputs that at least one of the compilers
rejects.

## The JSON

`json/vue-3.6/vapor/02-directives/03-v-if.json` is a list of cases. Each one has its
input and the result, so one file is all you need:

```json
{
  "id": "v-if-901",
  "group": "Errors",
  "name": "v-if with no value",
  "input": "<div v-if/>",
  "errors": [
    {
      "code": "X_V_IF_NO_EXPRESSION",
      "message": "v-if/v-else-if is missing expression.",
      "start": 5,
      "end": 9
    }
  ]
}
```

- An error has its name in Vue's `ErrorCodes`, the message, and UTF-16 offsets into
  the input. The name or the offsets are absent when Vue gives none.
- A case has either errors or output, never both.
- The output of a template is its `code`. It is compiled with `mode: "module"` and
  `prefixIdentifiers: true`, plus the `options` of the case.
- The output of a component is its script as `code`, compiled with
  `inlineTemplate: true`, and its `bindings`. It has the `render` code as well when
  the template is compiled on its own.
- Vapor has no Options API, so a component with only a plain `<script>` is not in
  the Vapor files.

`release.json` has the exact Vue version.

## Changing it

Edit `cases/`, and add new cases at the end of a group. Then write the results and
the JSON again:

```sh
node .x/commands/generate/vue-spec.ts
```

A test fails when a result is not what the official compiler returns.
