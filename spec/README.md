# Vue spec

What Vue does, written down case by case, with the answer of the official tools.

Nothing here is about Vize. If you write a Vue compiler, type checker, linter or
editor tool, you are welcome to test it against this data.

| Part                      | What it covers                                                          |
| ------------------------- | ----------------------------------------------------------------------- |
| [`compiler/`](./compiler) | Templates and `.vue` files: errors, and the code of Vapor, VDOM and SSR |
| [`behavior/`](./behavior) | What a component shows, and what happens when someone uses it           |
| [`types/`](./types)       | The types in scripts and templates, and the type errors                 |

Styles are not written yet.

Each part has `cases/`, which people write, and the answers for each line of Vue.
Both are [Pkl](https://pkl-lang.org), because it shows code as code. `json/` has
everything again as JSON, so you need neither Pkl nor Vue to use it.

A case has a stable number, such as `v-if-201`, that you can refer to from your own
tests. The first digit is its group.

## License

MIT, like the rest of the repository. Many inputs follow the tests of
[vuejs/core](https://github.com/vuejs/core), and the answers are the output of the
official tools: Copyright (c) 2018-present, Yuxi (Evan) You and Vue contributors, MIT.
