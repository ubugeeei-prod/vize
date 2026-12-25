# Types

About 220 small components, the types that Vue gives to the names in them, and the
type errors. The answers come from the tools that `vue-tsc` is made of.

## Where to look

| Path                    | Content                             |
| ----------------------- | ----------------------------------- |
| [`cases/`](./cases)     | The inputs. Start here.             |
| [`vue-3.5/`](./vue-3.5) | The answers for Vue 3.5             |
| [`vue-3.6/`](./vue-3.6) | What is new or different in Vue 3.6 |
| [`json/`](./json)       | All of it as JSON, for programs     |

| Chapter           | Topics                                                                  |
| ----------------- | ----------------------------------------------------------------------- |
| `01-reactivity`   | `ref`, `reactive`, `computed`, `watch`, `provide` and `inject`          |
| `02-script-setup` | The macros, and generic components                                      |
| `03-template`     | Unwrapping, narrowing, loops, events, bindings, slots and template refs |
| `04-component`    | Props, dynamic components, `defineComponent`, utility types, Vapor      |

## Questions and answers

`^?` in a comment asks for the type of the name right above it:

```pkl
`1 Unwrapping` {
  `101 a top-level ref is unwrapped` =
    """
    <script setup lang="ts">
    import { ref } from "vue"

    const count = ref(0)
    </script>

    <template>
      <p>{{ count }}</p>
      <!--  ^? -->
    </template>
    """
```

The answer is in the results, and in the JSON next to the input:

```json
"errors": [],
"types": [{ "name": "count", "type": "number", "start": 103, "end": 108 }]
```

This case is `expression-101` everywhere, and its number does not change. Group 9 has
the inputs with a type error. An input without a question and without an error says
that Vue accepts it.

- `start` and `end` are UTF-16 offsets into the input.
- `type` is what TypeScript writes. An equal type can be written in another way, so
  compare types rather than text where you can.
- An error has TypeScript's code and its message without the details below it. The
  code and the position matter. Messages can have internal names of the Vue tools.
- `files` are other components that the input imports.
- Every case is checked with `strict`. A few set `strictTemplates`, an option of the
  Vue tools that is off by default.

`release.json` has the exact versions of Vue, `vue-tsc` and TypeScript.

## Changing it

Edit `cases/`, and add new cases at the end of a group. Then write the answers and
the JSON again:

```sh
node .x/commands/generate/vue-spec.ts
```
