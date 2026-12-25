# vize_linter_builtin_rules

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_linter_builtin_rules` holds the rules that ship with the Vize linter. Each family is one module.

| Module        | Rules                                                                   |
| ------------- | ----------------------------------------------------------------------- |
| `vue`         | `vue/*`: templates and components                                       |
| `script`      | `script/*`: the JavaScript and TypeScript of components and modules     |
| `a11y`        | `a11y/*`: accessibility                                                 |
| `html`        | `html/*`: conformance with the HTML standard                            |
| `css`         | `css/*`: style blocks and style sheets                                  |
| `ssr`         | `ssr/*`: code that also runs on the server                              |
| `vapor`       | `vapor/*`: components that move to Vapor                                |
| `type_aware`  | `type/*`: rules that ask the type checker                               |
| `ecosystem`   | `ecosystem/*`: Vue Router, Vue I18n, Nuxt, Void and Tailwind CSS        |
| `opinionated` | Stronger conventions that only the `opinionated` and `nuxt` presets add |
| `musea`       | `musea/*`: the art files of the component gallery                       |
| `petite_vue`  | `petite-vue/*`: templates written for petite-vue                        |
| `facts`       | Rules that judge the result of an analysis, such as unused bindings     |

## Related Crates

- `vize_linter_rule` defines what a rule implements and reads
- `vize_linter` chooses the rules and runs them

## License

MIT
