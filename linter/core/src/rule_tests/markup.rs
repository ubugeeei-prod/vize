//! Cross-backend verification for the rule IR.
//!
//! Each test drives a [`MarkupRule`] over a Vue template fixture **and** a
//! JSX fixture and asserts the diagnostic count, proving one rule body runs
//! over both backends through the zero-copy facade.

// Wrapped in an inline `#[cfg(test)] mod` (the repo convention for split
// test files) so the Davinci assertion lint, which only scans inline
// `#[cfg(test)] mod` bodies under `src/`, keeps covering these tests.
mod ancestry_tests;
mod anchor_is_valid_jsx_tests;
mod deprecated_attr_tests;
mod differential_tests;
mod heading_has_content_tests;
mod heading_levels_tests;
mod iframe_has_title_jsx_tests;
mod iframe_has_title_tests;
mod input_dialect;
mod interactive_supports_focus_jsx_tests;
mod interactive_supports_focus_tests;
mod label_has_for_jsx_tests;
mod media_has_caption_tests;
mod mouse_events_have_key_events_tests;
mod no_aria_hidden_on_focusable_jsx_tests;
mod no_aria_hidden_on_focusable_tests;
mod no_bare_strings_in_template_tests;
mod no_boolean_attr_value_tests;
mod no_consecutive_br_tests;
mod no_dupe_style_properties_tests;
mod no_duplicate_class_tests;
mod no_duplicate_dt_tests;
mod no_i_for_icon_tests;
mod no_inline_style_tests;
mod no_multi_spaces_tests;
mod no_redundant_roles_tests;
mod no_role_presentation_on_focusable_jsx_tests;
mod no_role_presentation_on_focusable_tests;
mod no_textarea_mustache_tests;
mod permitted_contents_tests;
mod placeholder_label_option_tests;
mod require_datetime_tests;
mod use_list_tests;

/// Exercise the same retained-syntax L2 view (or explicit Relief refusal
/// fallback) as the product JSX lint entry. No separate OXC facade exists.
pub(crate) fn visit_jsx<R: vize_linter_rule::markup::MarkupRule>(
    rule: &R,
    source: &str,
    lang: vize_compiler_jsx::JsxLang,
) -> Vec<crate::LintDiagnostic> {
    use vize_linter_rule::markup::{L2Markup, MarkupContext, MarkupDocument};
    let arena = vize_shared_lib::Allocator::with_capacity(source.len() * 4 + 1024);
    let output =
        vize_compiler_jsx::lower_source_with_lint_syntax(&arena, arena.as_oxc(), source, lang);
    // Element-shaped product lint admits OXC parse diagnostics and does not
    // promote lowering-only refusals (e.g. an unknown namespace) to errors.
    let parsed = vize_compiler_jsx::parse_module(arena.as_oxc(), source, lang);
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    let mut diagnostics = Vec::new();
    for root in output.roots() {
        let markup = L2Markup::from_syntax_root(root);
        let document = match markup.as_ref() {
            Some(markup) => {
                MarkupDocument::from_l2(markup, vize_linter_rule::ir::TemplateSyntax::Vue)
            }
            None => MarkupDocument::new(
                &root.lowered().root,
                vize_linter_rule::ir::TemplateSyntax::Vue,
            ),
        }
        .with_analysis(output.analysis());
        let mut lint = crate::LintContext::new(&arena, source, "test.jsx");
        let mut ctx = MarkupContext::new(&mut lint, &document);
        document.visit_with(rule, &mut ctx);
        diagnostics.extend(lint.into_diagnostics());
    }
    diagnostics
}

#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod markup_ir_tests {
    use std::cell::Cell;

    use crate::rules::a11y::ImgAlt;
    use crate::rules::vapor::{NoVueLifecycleEvents, PreferStaticClass};
    use crate::rules::vue::RequireVForKey;
    use vize_compiler_jsx::JsxLang;
    use vize_linter_rule::context::LintContext;
    use vize_linter_rule::ir::TemplateSyntax;
    use vize_linter_rule::markup::*;
    use vize_shared_lib::Allocator;

    #[derive(Default)]
    struct ElementsAndTextProbe {
        elements: Cell<usize>,
        exits: Cell<usize>,
        texts: Cell<usize>,
        unrelated: Cell<usize>,
    }

    impl MarkupRule for ElementsAndTextProbe {
        fn name(&self) -> &'static str {
            "test/elements-and-text"
        }

        fn traversal(&self) -> MarkupTraversal {
            MarkupTraversal::ElementsAndText
        }

        fn enter_element<'a>(
            &self,
            _ctx: &mut MarkupContext<'_, 'a>,
            _element: &MarkupElement<'a>,
        ) {
            self.elements.set(self.elements.get() + 1);
        }

        fn exit_element<'a>(&self, _ctx: &mut MarkupContext<'_, 'a>, _element: &MarkupElement<'a>) {
            self.exits.set(self.exits.get() + 1);
        }

        fn enter_text<'a>(&self, _ctx: &mut MarkupContext<'_, 'a>, _text: &MarkupText<'a>) {
            self.texts.set(self.texts.get() + 1);
        }

        fn enter_attributes<'a>(
            &self,
            _ctx: &mut MarkupContext<'_, 'a>,
            _element: &MarkupElement<'a>,
        ) {
            self.unrelated.set(self.unrelated.get() + 1);
        }

        fn enter_binding<'a>(
            &self,
            _ctx: &mut MarkupContext<'_, 'a>,
            _element: &MarkupElement<'a>,
            _binding: &MarkupBinding<'a>,
        ) {
            self.unrelated.set(self.unrelated.get() + 1);
        }

        fn enter_directive<'a>(
            &self,
            _ctx: &mut MarkupContext<'_, 'a>,
            _element: &MarkupElement<'a>,
            _directive: &MarkupDirective<'a>,
        ) {
            self.unrelated.set(self.unrelated.get() + 1);
        }

        fn enter_conditional<'a>(
            &self,
            _ctx: &mut MarkupContext<'_, 'a>,
            _conditional: &MarkupConditional<'a>,
        ) {
            self.unrelated.set(self.unrelated.get() + 1);
        }

        fn enter_list<'a>(&self, _ctx: &mut MarkupContext<'_, 'a>, _list: &MarkupList<'a>) {
            self.unrelated.set(self.unrelated.get() + 1);
        }

        fn enter_interpolation(
            &self,
            _ctx: &mut MarkupContext<'_, '_>,
            _range: vize_linter_rule::ir::ByteRange,
        ) {
            self.unrelated.set(self.unrelated.get() + 1);
        }
    }

    #[test]
    fn elements_and_text_traversal_keeps_balanced_ancestry() {
        let source = r#"<div title="x">Hello <span v-if="ok">world</span>{{ value }}</div>"#;
        let allocator = Allocator::with_capacity(source.len() * 4 + 1024);
        let parser = vize_parser::Parser::new(&allocator, source);
        let (root, _errors) = parser.parse();
        let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
        let mut lint = LintContext::new(&allocator, source, "test.vue");
        let mut ctx = MarkupContext::new(&mut lint, &document);
        let rule = ElementsAndTextProbe::default();

        document.visit_with(&rule, &mut ctx);

        assert_eq!(rule.elements.get(), 2);
        assert_eq!(rule.exits.get(), 2);
        assert_eq!(rule.texts.get(), 2);
        assert_eq!(rule.unrelated.get(), 0);
    }

    /// Run a markup rule over a Vue template and return the diagnostic count.
    fn run_over_template<R: MarkupRule>(rule: &R, source: &str) -> usize {
        let allocator = Allocator::with_capacity(source.len() * 4 + 1024);
        let parser = vize_parser::Parser::new(&allocator, source);
        let (root, _errors) = parser.parse();
        let document = MarkupDocument::new(&root, TemplateSyntax::Vue);

        let mut lint = LintContext::new(&allocator, source, "test.vue");
        let mut ctx = MarkupContext::new(&mut lint, &document);
        document.visit_with(rule, &mut ctx);
        lint.diagnostics().len()
    }

    /// Run a markup rule over JSX/TSX **lowered to the shared relief AST**, the
    /// path directive-shaped rules use (so `.map()`/`key={…}` surface as
    /// `v-for`/`:key`). Returns the diagnostic count.
    fn run_over_jsx_lowered<R: MarkupRule>(rule: &R, source: &str) -> usize {
        let allocator = Allocator::with_capacity(source.len() * 4 + 1024);
        let lowered =
            vize_compiler_jsx::lower_source(&allocator, allocator.as_oxc(), source, JsxLang::Jsx);

        let mut total = 0;
        for lowered_root in &lowered.roots {
            let document = MarkupDocument::new(&lowered_root.root, TemplateSyntax::Vue);
            let mut lint = LintContext::new(&allocator, source, "test.jsx");
            let mut ctx = MarkupContext::new(&mut lint, &document);
            document.visit_with(rule, &mut ctx);
            total += lint.diagnostics().len();
        }
        total
    }

    /// Run a markup rule through the product's retained-syntax L2 projection
    /// and explicit refusal fallback. Returns the diagnostic count.
    fn run_over_jsx_projected<R: MarkupRule>(rule: &R, source: &str) -> usize {
        crate::rule_tests::markup::visit_jsx(rule, source, JsxLang::Jsx).len()
    }

    // ---- vue/require-v-for-key (Vue correctness) ----------------------------

    #[test]
    fn require_v_for_key_template() {
        let rule = RequireVForKey;
        assert_eq!(
            run_over_template(
                &rule,
                r#"<ul><li v-for="item in items">{{ item }}</li></ul>"#
            ),
            1,
            "template v-for without :key must report through the IR"
        );
        assert_eq!(
            run_over_template(
                &rule,
                r#"<ul><li v-for="item in items" :key="item.id">{{ item }}</li></ul>"#
            ),
            0,
            "template v-for with :key must be clean"
        );
    }

    #[test]
    fn require_v_for_key_jsx() {
        let rule = RequireVForKey;
        // `.map()` lowers to v-for; missing key must report.
        assert_eq!(
            run_over_jsx_lowered(
                &rule,
                "const L = () => <ul>{items.map((item) => <li>{item}</li>)}</ul>;",
            ),
            1,
            "JSX .map() without key must report through the IR"
        );
        // With a key it is clean.
        assert_eq!(
            run_over_jsx_lowered(
                &rule,
                "const L = () => <ul>{items.map((item) => <li key={item.id}>{item}</li>)}</ul>;",
            ),
            0,
            "JSX .map() with key={{…}} must be clean"
        );
    }

    // ---- a11y/img-alt (accessibility / HTML) --------------------------------

    #[test]
    fn img_alt_template() {
        let rule = ImgAlt;
        assert_eq!(
            run_over_template(&rule, r#"<img src="/photo.jpg" />"#),
            1,
            "template <img> without alt must warn through the IR"
        );
        assert_eq!(
            run_over_template(&rule, r#"<img src="/photo.jpg" alt="Team photo" />"#),
            0,
            "template <img> with alt must be clean"
        );
        assert_eq!(
            run_over_template(&rule, r#"<img :src="photo" :alt="caption" />"#),
            0,
            "template <img> with dynamic :alt must be clean"
        );
    }

    #[test]
    fn img_alt_jsx_projected() {
        let rule = ImgAlt;
        // Use the same projected document as the product lint entry.
        assert_eq!(
            run_over_jsx_projected(&rule, "const I = () => <img src=\"/photo.jpg\" />;"),
            1,
            "JSX <img> without alt must warn through the L2 projection"
        );
        assert_eq!(
            run_over_jsx_projected(
                &rule,
                "const I = () => <img src=\"/photo.jpg\" alt=\"Team\" />;"
            ),
            0,
            "JSX <img> with static alt must be clean"
        );
        assert_eq!(
            run_over_jsx_projected(&rule, "const I = () => <img src={photo} alt={caption} />;"),
            0,
            "JSX <img> with dynamic alt={{…}} must be clean"
        );
    }

    // ---- vapor/prefer-static-class (Vapor) ----------------------------------

    #[test]
    fn prefer_static_class_template() {
        let rule = PreferStaticClass;
        assert_eq!(
            run_over_template(&rule, r#"<div :class="'static'"></div>"#),
            1,
            "template :class with a string literal must warn through the IR"
        );
        assert_eq!(
            run_over_template(&rule, r#"<div :class="dynamic"></div>"#),
            0,
            "template :class with a real expression must be clean"
        );
        assert_eq!(
            run_over_template(&rule, r#"<div class="static"></div>"#),
            0,
            "template static class must be clean"
        );
    }

    #[test]
    fn prefer_static_class_jsx() {
        let rule = PreferStaticClass;
        // `class={'static'}` lowers to the same `:class="'static'"` string
        // literal a Vue template produces.
        assert_eq!(
            run_over_jsx_lowered(&rule, "const C = () => <div class={'static'} />;"),
            1,
            "JSX class={{'static'}} must warn through the IR"
        );
        assert_eq!(
            run_over_jsx_lowered(&rule, "const C = () => <div class={dynamic} />;"),
            0,
            "JSX class={{dynamic}} must be clean"
        );
    }

    // ---- vapor/no-vue-lifecycle-events (Vapor, template-native bonus) -------

    #[test]
    fn no_vue_lifecycle_events_template() {
        let rule = NoVueLifecycleEvents;
        assert_eq!(
            run_over_template(&rule, r#"<div @vue:mounted="onMounted"></div>"#),
            1,
            "template @vue:mounted must report through the IR"
        );
        assert_eq!(
            run_over_template(&rule, r#"<div @click="onClick"></div>"#),
            0,
            "template @click must be clean"
        );
    }

    // ---- Facade unit coverage ----------------------------------------------

    #[test]
    fn jsx_binding_classification() {
        // `onClick` is a listener prop, `class={…}` is a bind, `id="x"` is a plain
        // attribute, `key={…}` is a key binding.
        let arena = Allocator::new();
        let source = "const C = () => <li id=\"a\" class={cls} key={k} onClick={f} />;";
        let lowered = vize_compiler_jsx::lower_source(&arena, arena.as_oxc(), source, JsxLang::Jsx);
        assert!(lowered.diagnostics.is_empty());
        let markup = L2Markup::from_projected_root(lowered.roots[0].l2.as_ref().unwrap());
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);

        let mut kinds = Vec::new();
        let mut has_key = false;
        let mut click_is_event = false;
        document.walk_elements(&mut |element| {
            if element.is_tag("li") {
                has_key = element.has_key_binding();
                element.walk_bindings(&mut |binding| {
                    kinds.push((binding.arg_name().map(str::to_owned), binding.kind()));
                    // The product lowering retains `onClick` as a bind.
                    // Its event query still recognizes the authored listener.
                    if binding.is_static_event_handler_for("click") {
                        click_is_event = true;
                    }
                });
            }
        });

        assert!(has_key, "key={{k}} must be detected as a key binding");
        assert!(
            click_is_event,
            "the lowered onClick prop must remain recognizable as a listener"
        );
        assert!(kinds.contains(&(Some("id".to_owned()), MarkupBindingKind::Attribute)));
        assert!(kinds.contains(&(Some("class".to_owned()), MarkupBindingKind::Bind)));
        assert!(kinds.contains(&(Some("key".to_owned()), MarkupBindingKind::Bind)));
    }

    #[test]
    fn template_event_modifiers_are_exposed() {
        // Modifiers come through the normalized binding view for templates.
        let allocator = Allocator::with_capacity(1024);
        let source = r#"<button @click.stop.prevent="f"></button>"#;
        let parser = vize_parser::Parser::new(&allocator, source);
        let (root, _errors) = parser.parse();
        let document = MarkupDocument::new(&root, TemplateSyntax::Vue);

        let mut modifiers = Vec::new();
        document.walk_elements(&mut |element| {
            element.walk_bindings(&mut |binding| {
                if binding.kind() == MarkupBindingKind::On {
                    binding.walk_modifiers(&mut |m| modifiers.push(m.to_owned()));
                }
            });
        });
        assert_eq!(modifiers, vec!["stop".to_owned(), "prevent".to_owned()]);
    }

    #[test]
    fn diagnostics_map_to_original_source_offsets() {
        // The reported range must fall inside the original source for both
        // backends — this is what makes fixes map back to written syntax.
        let rule = ImgAlt;
        let allocator = Allocator::with_capacity(1024);
        let source = r#"<div><img src="/p.jpg" /></div>"#;
        let parser = vize_parser::Parser::new(&allocator, source);
        let (root, _errors) = parser.parse();
        let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
        let mut lint = LintContext::new(&allocator, source, "test.vue");
        let mut ctx = MarkupContext::new(&mut lint, &document);
        document.visit_with(&rule, &mut ctx);

        let diagnostics = lint.diagnostics();
        assert_eq!(diagnostics.len(), 1);
        let diag = &diagnostics[0];
        let img_start = source.find("<img").unwrap() as u32;
        assert_eq!(diag.start, img_start, "range must point at the <img> tag");
        assert!(diag.end <= source.len() as u32);
        assert_eq!(&source[diag.start as usize..diag.end as usize][..4], "<img");
    }
}
