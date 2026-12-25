# vize lib

Small packages that `vize lib` copies into a project as source. After the copy the
code is yours: it lives in your repository, and you change it as you like.

> [!CAUTION]
> **Please do not use this in an application yet.** Nothing here is published, and
> files and options change without notice.
> The Vize v1 stability promise does not cover it.

## What is here

| Package                              | What it gives you                                                                              |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| [button](./button/README.md)         | A native button with disabled and busy states                                                  |
| [dialog](./dialog/README.md)         | A native dialog: modal, focus, and closing through a form                                      |
| [events](./events/README.md)         | Typed event subscriptions, and their end                                                       |
| [fetch](./fetch/README.md)           | HTTP requests with decoding, cancel, deadline and retry, and their state in Vue                |
| [query](./query/README.md)           | A cache with shared requests, invalidation, optimistic updates, mutations and server rendering |
| [state](./state/README.md)           | Atoms, derived values and separate stores, connected to Vue                                    |
| [validation](./validation/README.md) | Checks with any Standard Schema library: typed input and output, paths, async state            |

## How a package is built

Each folder has its own `package.json`, README, source, tests and examples, and an
entry for each feature. A package can use another one, but never in a circle. The
code does not depend on a runtime, a vendor or a bundler.

This command builds the archives that `vize lib` reads:

```sh
node .x/commands/lib/build.ts --all
```

With `--with-examples`, `vize lib` also copies the example components, their Art
files and the Musea `play` functions.

## Design notes

These pages are in Japanese:

- [Design](../../docs/project/lib/README.md)
- [Packages and files](../../docs/project/lib/directories.md)
- [From finding a package to maintaining it](../../docs/project/lib/workflow.md)
- [Planned features](../../docs/project/lib/features.md)
