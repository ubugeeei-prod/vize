# UI

Accessible Vue components, written as `.vue` files and styled with plain CSS.

> [!CAUTION]
> **Please do not use this in an application yet.** The components are early
> drafts. Names, props, markup and styles change without notice, in any release.
> The Vize v1 stability promise does not cover it.

## The idea

- **Behavior first.** A component is complete without a stylesheet. Keyboard
  control, focus and names for screen readers are part of it.
- **Plain CSS on top.** Styles are optional, use native CSS, and give way to your
  own rules. They need no Tailwind and no CSS-in-JS runtime.
- **Yours when you want it.** `vize lib` copies a package into your project as
  source, together with its tests.

## What is here

| Folder                      | Package                                    | State             |
| --------------------------- | ------------------------------------------ | ----------------- |
| [`core/`](./core/README.md) | `@vizejs/ui`, the components               | Preview of v2     |
| [`lib/`](./lib/README.md)   | Source packages that `vize lib` hands over | Early development |

Composables, routing, data loading and state do not need a UI library, so they
live next door in [`compose/`](../compose/README.md).

## Where it is going

These libraries belong to Vize v2. The release notes will say when they are ready
for an application. Until then, please choose an established component library.
Vize compiles, checks, lints and formats the code around it as usual.

You are welcome to look around. The [component catalogue](https://vizejs.dev/guide/ui/)
shows every draft, and an [issue](https://github.com/ubugeeei-prod/vize/issues)
about one that feels wrong helps a lot.
