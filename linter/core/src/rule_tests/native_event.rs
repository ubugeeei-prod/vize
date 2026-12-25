use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_linter_rule::native::template::NativeTemplateRule;
use vize_linter_rule::native::template::{
    NativeTemplateAttribute, NativeTemplateLintContext, NativeTemplateLintRefusal,
};
use vize_linter_rule::native::{
    template::NativeTemplateAttributeProfile as Profile, test_support::header,
};
use vize_shared_lib::Span;
use vize_shared_lib::{Allocator, SourceRoot};

mod native_modifier;

fn attributes<'o, 'a>(root: &'o ComponentTagAnalysis<'a>) -> Vec<NativeTemplateAttribute<'o, 'a>> {
    let mut attributes = Vec::new();
    for child in root.children() {
        let Some(element) = child.into_element() else {
            continue;
        };
        for original in element.attributes() {
            let (checked, binding) = header::event_binding(&element, original).unwrap();
            attributes.push(
                NativeTemplateAttribute::for_test(checked, binding, Profile::Events).unwrap(),
            );
        }
    }
    attributes
}

const MESSAGE: &str = "vue/no-deprecated-v-on-number-modifiers.message";
const HELP: &str = "vue/no-deprecated-v-on-number-modifiers.help";
const FIX: &str = "Replace the numeric keyCode modifier with a named key";
const RULE: &str = "vue/no-deprecated-v-on-number-modifiers";

#[test]
fn existing_callbacks_do_not_gain_event_authority_from_an_exhaustive_match_arm() {
    use crate::rules::a11y::{
        FormControlHasLabel, NoAccessKey, NoAutofocus, PlaceholderLabelOption,
    };
    use vize_linter_rule::native::template::NativeTemplateElement;
    let arena = Allocator::new();
    let source = r#"<input @keyup.13="submit" />"#;
    let root =
        ComponentTagAnalysis::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
            .unwrap();
    let original = root.children().next().unwrap().into_element().unwrap();
    let view = NativeTemplateElement::for_test(original, attributes(&root).into_iter().collect());
    let callbacks: [&dyn NativeTemplateRule; 4] = [
        &NoAccessKey,
        &NoAutofocus,
        &FormControlHasLabel,
        &PlaceholderLabelOption,
    ];
    let configured = crate::Linter::new();
    for callback in callbacks {
        let mut context = NativeTemplateLintContext::for_test(
            configured.native_lint_policy(),
            &root,
            "OtherRule.vue",
        );
        context.set_rule(RULE);
        context.set_callback(Some(0));
        context.set_owner_profile(callback.owner_profile());
        assert_eq!(
            callback.run_on_element(&mut context, &view),
            Err(NativeTemplateLintRefusal::UnsupportedAttribute {
                span: Span::new(7, 25)
            })
        );
        assert_eq!(
            format!("{:#?}", context.into_result()),
            format!(
                "{:#?}",
                crate::LintResult {
                    filename: "OtherRule.vue".into(),
                    diagnostics: vec![],
                    error_count: 0,
                    warning_count: 0
                }
            )
        );
    }
}

#[test]
fn events_remain_a_separate_closed_profile_and_raw_tokens_are_unconstructible() {
    for a in [Profile::StaticOnly, Profile::Bindings, Profile::Events] {
        for b in [Profile::StaticOnly, Profile::Bindings, Profile::Events] {
            assert_eq!(a.intersect(b), if a == b { a } else { Profile::StaticOnly });
        }
    }
}

#[test]
fn genuine_modifier_tokens_retain_utf8_byte_ranges_order_and_exact_fixes() {
    let arena = Allocator::new();
    let source = "界🌸\r\n<input v-on:keyup.stop.13suffix.27=\"submit\"/>";
    let root =
        ComponentTagAnalysis::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
            .unwrap();
    let attributes = attributes(&root);
    let attribute = attributes.first().unwrap();
    let linter = crate::Linter::new();
    let mut context =
        NativeTemplateLintContext::for_test(linter.native_lint_policy(), &root, "Token.vue");
    context.set_rule(RULE);
    context.set_callback(Some(0));
    let tokens = context
        .event_modifiers(attribute)
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    let expected: [(&str, Span); 3] = ["stop", "13suffix", "27"].map(|text| {
        let start = source.find(text).unwrap() as u32;
        (text, Span::new(start, start + text.len() as u32))
    });
    assert_eq!(
        tokens
            .iter()
            .map(|token| (token.text(), token.range()))
            .collect::<Vec<_>>(),
        expected
    );
    let numeric = tokens
        .iter()
        .find(|token| token.text() == "13suffix")
        .unwrap();
    context
        .error_event_modifier_with_help(
            numeric,
            MESSAGE,
            &[("keyCode", numeric.text())],
            HELP,
            Some((FIX, "enter")),
        )
        .unwrap();
    let native = context.into_result();
    let mut registry = crate::RuleRegistry::new();
    registry.register(Box::new(crate::rules::vue::NoDeprecatedVOnNumberModifiers));
    let legacy = crate::Linter::with_registry(registry).lint_template(source, "Token.vue");
    assert_eq!(format!("{native:#?}"), format!("{legacy:#?}"));
    let fix = native.diagnostics.first().unwrap().fix.as_ref().unwrap();
    assert_eq!(
        fix.apply(source).as_str(),
        "界🌸\r\n<input v-on:keyup.stop.enter.27=\"submit\"/>"
    );
}

#[test]
fn foreign_owner_sibling_forgery_and_other_callback_cannot_report_or_edit() {
    let arena = Allocator::new();
    let source = "<input @keyup.13=\"a\"/><input @keyup.27=\"b\"/>";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let root = ComponentTagAnalysis::parse_in(&arena, block).unwrap();
    let foreign = ComponentTagAnalysis::parse_in(&arena, block).unwrap();
    let proofs = attributes(&root);
    let foreign_proofs = attributes(&foreign);
    let linter = crate::Linter::new();
    let mut context =
        NativeTemplateLintContext::for_test(linter.native_lint_policy(), &root, "Owned.vue");
    context.set_rule(RULE);
    context.set_callback(Some(0));
    assert_eq!(
        crate::rules::vue::NoDeprecatedVOnNumberModifiers.run_on_template(&mut context, &foreign),
        Err(NativeTemplateLintRefusal::SourceMismatch)
    );
    assert_eq!(
        context
            .event_modifiers(foreign_proofs.first().unwrap())
            .err()
            .unwrap(),
        NativeTemplateLintRefusal::SourceMismatch
    );
    let token = context
        .event_modifiers(proofs.first().unwrap())
        .unwrap()
        .next()
        .unwrap()
        .unwrap();
    context.set_callback(Some(1));
    assert_eq!(
        context.error_event_modifier_with_help(
            &token,
            MESSAGE,
            &[("keyCode", "13")],
            HELP,
            Some((FIX, "enter"))
        ),
        Err(NativeTemplateLintRefusal::SourceMismatch)
    );
    context.set_callback(Some(0));
    let sibling = token.forged(proofs.last().unwrap(), token.range());
    assert_eq!(
        context.error_event_modifier_with_help(
            &sibling,
            MESSAGE,
            &[("keyCode", "13")],
            HELP,
            Some((FIX, "enter"))
        ),
        Err(NativeTemplateLintRefusal::SourceMismatch)
    );
    let changed_range = token.forged(
        token.attribute(),
        Span::new(token.range().start, token.range().end + 1),
    );
    assert_eq!(
        context.error_event_modifier_with_help(
            &changed_range,
            MESSAGE,
            &[("keyCode", "13")],
            HELP,
            Some((FIX, "enter"))
        ),
        Err(NativeTemplateLintRefusal::SourceMismatch)
    );
    let other_linter = crate::Linter::new();
    let mut other =
        NativeTemplateLintContext::for_test(other_linter.native_lint_policy(), &root, "Other.vue");
    other.set_rule(RULE);
    other.set_callback(Some(0));
    assert_eq!(
        other.error_event_modifier_with_help(
            &token,
            MESSAGE,
            &[("keyCode", "13")],
            HELP,
            Some((FIX, "enter"))
        ),
        Err(NativeTemplateLintRefusal::SourceMismatch)
    );
    assert_eq!(
        format!("{:#?}", context.into_result()),
        format!(
            "{:#?}",
            crate::LintResult {
                filename: "Owned.vue".into(),
                diagnostics: vec![],
                error_count: 0,
                warning_count: 0
            }
        )
    );
    assert_eq!(
        format!("{:#?}", other.into_result()),
        format!(
            "{:#?}",
            crate::LintResult {
                filename: "Other.vue".into(),
                diagnostics: vec![],
                error_count: 0,
                warning_count: 0
            }
        )
    );
}
