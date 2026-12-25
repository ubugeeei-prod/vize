use super::{Allocator, ComponentTagAnalysis, NativeTemplateLintContext, SourceRoot, attributes};
use crate::rules::vue::NoDeprecatedVOnNativeModifier;
use crate::{LintResult, Linter, Rule, RuleMeta, RuleRegistry};
use vize_linter_rule::native::template::NativeTemplateLintRefusal as Refusal;

const RULE: &str = "vue/no-deprecated-v-on-native-modifier";
const MESSAGE: &str = "vue/no-deprecated-v-on-native-modifier.message";
const HELP: &str = "vue/no-deprecated-v-on-native-modifier.help";

#[test]
fn namesake_metadata_does_not_grant_the_actual_event_callback() {
    const ORIGINAL: &str = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/native-event-modifier-6848/Original.html.txt"
    ));
    struct Namesake;
    impl Rule for Namesake {
        fn meta(&self) -> &'static RuleMeta {
            Rule::meta(&NoDeprecatedVOnNativeModifier)
        }
    }
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(Namesake));
    let actual = Linter::with_registry(registry).lint_native_template(ORIGINAL, "Namesake.vue");
    println!("namesake_source:{ORIGINAL:?}\nnative:{actual:#?}");
    assert_eq!(
        actual.unwrap_err(),
        Refusal::UnprovidedRule { rule: RULE.into() }
    );
}

fn rejected(scenario: &str, verdict: Result<(), Refusal>, actual: LintResult) {
    println!("authority_case:{scenario}\nverdict:{verdict:#?}\nwhole_result:{actual:#?}");
    assert_eq!(verdict, Err(Refusal::SourceMismatch));
    assert_eq!(
        format!("{actual:#?}"),
        format!(
            "{:#?}",
            LintResult {
                filename: "Token.vue".into(),
                diagnostics: vec![],
                error_count: 0,
                warning_count: 0,
            }
        )
    );
}

#[test]
fn fix_none_preserves_owner_callback_linter_and_sibling_token_authority() {
    let arena = Allocator::new();
    let source = "<div @click.native=\"a\"/><div @keyup.native=\"b\"/>";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let root = ComponentTagAnalysis::parse_in(&arena, block).unwrap();
    let foreign = ComponentTagAnalysis::parse_in(&arena, block).unwrap();
    let proofs = attributes(&root);
    let foreign_proofs = attributes(&foreign);
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoDeprecatedVOnNativeModifier));
    let linter = Linter::with_registry(registry);
    let mut context =
        NativeTemplateLintContext::for_test(linter.native_lint_policy(), &root, "Token.vue");
    context.set_rule(RULE);
    context.set_callback(Some(0));
    let verdict = context
        .event_modifiers(foreign_proofs.first().unwrap())
        .map(|_| ());
    rejected("foreign-owner", verdict, context.into_result());
    let mut context =
        NativeTemplateLintContext::for_test(linter.native_lint_policy(), &root, "Token.vue");
    context.set_rule(RULE);
    context.set_callback(Some(0));
    let token = context
        .event_modifiers(proofs.first().unwrap())
        .unwrap()
        .next()
        .unwrap()
        .unwrap();
    context.set_callback(Some(1));
    let verdict = context.error_event_modifier_with_help(&token, MESSAGE, &[], HELP, None);
    rejected("foreign-callback", verdict, context.into_result());
    let mut context =
        NativeTemplateLintContext::for_test(linter.native_lint_policy(), &root, "Token.vue");
    context.set_rule(RULE);
    context.set_callback(Some(0));
    let forged = token.forged(proofs.last().unwrap(), token.range());
    let verdict = context.error_event_modifier_with_help(&forged, MESSAGE, &[], HELP, None);
    rejected("forged-sibling", verdict, context.into_result());
    let other_linter = Linter::new();
    let mut other =
        NativeTemplateLintContext::for_test(other_linter.native_lint_policy(), &root, "Token.vue");
    other.set_rule(RULE);
    other.set_callback(Some(0));
    let verdict = other.error_event_modifier_with_help(&token, MESSAGE, &[], HELP, None);
    rejected("foreign-linter", verdict, other.into_result());
    let mut context =
        NativeTemplateLintContext::for_test(linter.native_lint_policy(), &root, "Token.vue");
    context.set_rule(RULE);
    context.set_callback(Some(0));
    for attribute in &proofs {
        let modifier = context
            .event_modifiers(attribute)
            .unwrap()
            .next()
            .unwrap()
            .unwrap();
        context
            .error_event_modifier_with_help(&modifier, MESSAGE, &[], HELP, None)
            .unwrap();
    }
    let actual = context.into_result();
    let legacy = linter.lint_template(source, "Token.vue");
    println!("source:{source:?}\nlegacy:{legacy:#?}\nnative:{actual:#?}");
    assert_eq!(format!("{actual:#?}"), format!("{legacy:#?}"));
    assert!(
        actual
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.fix.is_none())
    );
}
