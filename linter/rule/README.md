# vize_linter_rule

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_linter_rule` is what a Vize lint rule is written against: the traits it implements, the context it
reports through, and the views of the file it reads. It knows no rule and no preset.

## Key Entry Points

- `rule::Rule` and `script_rule::ScriptRule` for a rule over a template or a script
- `markup::MarkupRule` for one rule body over both Vue templates and JSX
- `context::LintContext` for reporting, scopes and suppression
- `diagnostic::LintDiagnostic` for a finding and its fix

## Related Crates

- `vize_linter_builtin_rules` holds the rules that ship with Vize
- `vize_linter` chooses the rules and runs them

## License

MIT
