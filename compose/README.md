# Compose

The parts of an application that are not components: composables, data loading,
routing and state.

> [!CAUTION]
> **Please do not use this in an application yet.** These packages are early
> drafts. Their names, types and stored formats change without notice, in any release.
> The Vize v1 stability promise does not cover it.

## The idea

- **Take one, leave the rest.** Each package works on its own, without the others and
  without an application framework around it.
- **Types that follow the code.** Route parameters, loaded data and actions get
  their types from their definitions. You do not write them twice.
- **Safe on the server.** Importing a package touches no browser API, and state
  travels to the browser as plain data.

## What is here

| Folder                          | Package              | What it does                                             |
| ------------------------------- | -------------------- | -------------------------------------------------------- |
| [`core/`](./core/README.md)     | `@vizejs/composable` | Composables for Vue that clean up after themselves       |
| [`data/`](./data/README.md)     | `@vizejs/data`       | Loads data, with retries, deadlines and server rendering |
| [`router/`](./router/README.md) | `@vizejs/router`     | Matches and builds typed routes                          |
| [`state/`](./state/README.md)   | `@vizejs/state`      | Typed stores with undo, saved state and server rendering |

## Where it is going

These packages belong to Vize v2. The release notes will say when they are ready
for an application. Until then, please choose the libraries that Vue applications
already rely on, such as [VueUse](https://vueuse.org/),
[Vue Router](https://router.vuejs.org/) and [Pinia](https://pinia.vuejs.org/).
Vize works with all of them.

You are welcome to look around, and an
[issue](https://github.com/ubugeeei-prod/vize/issues) about something that feels
wrong helps a lot.
