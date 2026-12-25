#[cfg(test)]
mod tests {
    use crate::rules::a11y::LabelHasFor;
    use vize_compiler_jsx::JsxLang;
    use vize_linter_rule::context::LintContext;
    use vize_linter_rule::diagnostic::LintDiagnostic;
    use vize_shared_lib::Allocator;

    #[test]
    fn directly_embedded_jsx_controls_associate_their_label() {
        for (source, has_control) in [
            (
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/linter/a11y-embedded-jsx-controls-11714/direct-input.jsx.txt"
                )),
                true,
            ),
            ("const A = () => <label>{<select />}</label>;", true),
            ("const A = () => <label>{<textarea />}</label>;", true),
            (
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/linter/a11y-embedded-jsx-controls-11714/direct-fragment.tsx.txt"
                )),
                true,
            ),
            (
                "const A = () => <label>{<><span /><textarea /></>}</label>;",
                true,
            ),
            (
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/linter/a11y-embedded-jsx-controls-11714/span-negative.jsx.txt"
                )),
                false,
            ),
            ("const A = () => <label>{<><span /></>}</label>;", false),
            ("const A = () => <label>{<Input />}</label>;", false),
            (
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/linter/a11y-embedded-jsx-controls-11714/call-negative.tsx.txt"
                )),
                false,
            ),
            ("const A = () => <label>{cond && <input />}</label>;", true),
            ("const A = () => <label>{cond && <span />}</label>;", false),
            (
                "const A = () => <label>{items.map(() => <input />)}</label>;",
                true,
            ),
            (
                "const A = () => <label>{items.map(() => <span />)}</label>;",
                false,
            ),
        ] {
            for lang in [JsxLang::Jsx, JsxLang::Tsx] {
                let mut registry = crate::RuleRegistry::new();
                registry.register(Box::new(LabelHasFor));
                let actual =
                    crate::Linter::with_registry(registry).lint_jsx(source, "test.jsx", lang);
                let diagnostics = actual.diagnostics;
                let allocator = Allocator::new();
                let lint = LintContext::new(&allocator, source, "test.jsx");

                let expected = if has_control {
                    Vec::new()
                } else {
                    vec![
                        LintDiagnostic::warn(
                            "a11y/label-has-for",
                            lint.t("a11y/label-has-for.message"),
                            source.find("<label>").unwrap() as u32,
                            (source.rfind("</label>").unwrap() + "</label>".len()) as u32,
                        )
                        .with_help(lint.t("a11y/label-has-for.help")),
                    ]
                };
                assert_eq!(
                    format!("{diagnostics:?}"),
                    format!("{expected:?}"),
                    "{lang:?}: {source}"
                );
            }
        }
    }
}
