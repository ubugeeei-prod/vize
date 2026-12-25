# Behavior

About 190 small components, what each one shows, and what happens when someone clicks,
types or presses a key. The answers come from running the official Vue.

This part does not depend on how a component is compiled. Vapor, the virtual DOM and
the server run the same cases, and nearly always give the same answer.

## Where to look

| Path                    | Content                             |
| ----------------------- | ----------------------------------- |
| [`cases/`](./cases)     | The inputs. Start here.             |
| [`vue-3.5/`](./vue-3.5) | The answers of Vue 3.5              |
| [`vue-3.6/`](./vue-3.6) | What is new or different in Vue 3.6 |
| [`json/`](./json)       | All of it as JSON, for programs     |

| Chapter         | Topics                                                              |
| --------------- | ------------------------------------------------------------------- |
| `01-reactivity` | Refs, reactive objects, computed values, watchers, `nextTick`       |
| `02-template`   | Interpolations, every built-in directive, template refs, slots      |
| `03-component`  | Props, events, attributes, lifecycle, `provide`, dynamic components |

## Cases

A case is a component and the steps that a user takes:

```pkl
`101 a ref updates the text` {
  input =
    """
    <script setup>
    import { ref } from "vue"

    const count = ref(0)
    </script>

    <template>
      <button @click="count++">{{ count }}</button>
    </template>
    """
  steps {
    "click button"
    "click button"
  }
}
```

[`Topic.pkl`](./Topic.pkl) lists the steps there are. The answer has one moment for the
start and one for each step:

```json
"moments": [
  { "html": "<button>0</button>" },
  { "after": "click button", "html": "<button>1</button>" },
  { "after": "click button", "html": "<button>2</button>" }
]
```

- `html` is the DOM without comments, with sorted attributes. A form control has its
  live state: what is in the field, checked or selected.
- `log` is what the component wrote with `console.log`, which shows what runs, and
  when.
- `warnings` has the first line of each warning, and of each error that nobody
  handled. Group 9 has the inputs with a warning.
- `moments` is the answer of Vapor and of the virtual DOM. When they do not agree,
  there is `vapor` and `vdom` instead.
- `ssr` is the HTML of the server. It is only there when the browser shows something
  else at the start.
- Some cases have `targets`, because Vue cannot run them everywhere.

The cases ran in [happy-dom](https://github.com/capricorn86/happy-dom), not in a
browser. `release.json` has the exact Vue version.

## Changing it

Edit `cases/`, and add new cases at the end of a group. Then write the answers and
the JSON again:

```sh
node .x/commands/generate/vue-spec.ts behavior
```
