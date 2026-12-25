use super::TailwindNoUnnecessaryWhitespace;
use crate::linter::{LintResult, Linter};
use crate::rule::RuleRegistry;

fn linter(rule: TailwindNoUnnecessaryWhitespace) -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(rule));
    Linter::with_registry(registry)
}

/// Each finding as the reported source text and its fix replacement.
fn found<'s>(source: &'s str, result: &LintResult) -> Vec<(&'s str, std::string::String)> {
    result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            let fix = diagnostic.fix.as_ref().expect("every finding has a fix");
            assert_eq!(fix.edits.len(), 1);
            (
                &source[diagnostic.start as usize..diagnostic.end as usize],
                fix.edits[0].new_text.as_str().into(),
            )
        })
        .collect()
}

/// The source after applying every fix.
fn fixed(source: &str, result: &LintResult) -> std::string::String {
    let mut edits = result
        .diagnostics
        .iter()
        .flat_map(|diagnostic| diagnostic.fix.as_ref().expect("fix").edits.iter())
        .collect::<Vec<_>>();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.start));
    let mut text: std::string::String = source.into();
    for edit in edits {
        text.replace_range(edit.start as usize..edit.end as usize, &edit.new_text);
    }
    text
}

fn check(source: &str) -> (Vec<(&str, std::string::String)>, std::string::String) {
    let result =
        linter(TailwindNoUnnecessaryWhitespace::default()).lint_template(source, "test.vue");
    (found(source, &result), fixed(source, &result))
}

#[test]
fn single_spaced_lists_are_valid() {
    for source in [
        r#"<div class="flex items-center">x</div>"#,
        r#"<div class="flex">x</div>"#,
        r#"<div class="">x</div>"#,
        r#"<div :class="['flex p-2', { 'font-bold': bold }]">x</div>"#,
        r#"<div :class="`p-${size} flex`">x</div>"#,
        r#"<div :class="'p-2 ' + extra">x</div>"#,
        r#"<div :class="cn('flex', active && 'font-bold')">x</div>"#,
        "<div class=\"\n  flex\n  items-center\n\">x</div>",
    ] {
        assert_eq!(check(source).0, [], "{source}");
    }
}

#[test]
fn static_class_edges_and_gaps_are_reported_and_fixed() {
    let (found, fixed) = check(r#"<div class=" flex  items-center	p-2 ">x</div>"#);
    assert_eq!(
        found,
        [
            (" ", "".into()),
            ("  ", " ".into()),
            ("\t", " ".into()),
            (" ", "".into()),
        ]
    );
    assert_eq!(fixed, r#"<div class="flex items-center p-2">x</div>"#);
}

#[test]
fn object_keys_keep_whitespace_diagnostics_without_colliding_fixes() {
    for source in [
        r#"<div :class="{ ' flex ': on, flex: false }" />"#,
        r#"<div :class="{ ...{ ' flex ': on, flex: false } }" />"#,
        r#"<div :class="{ ' flex ': on, ['flex']: false }" />"#,
        r#"<div :class="{ ' flex ': on, [dynamic]: false }" />"#,
        r#"<div :class="{ ' flex ': on, ...other }" />"#,
        r#"<div :class="{ ' flex ': on, 'flex  ': false }" />"#,
        r#"<div :class="{ ' __proto__ ': on }" />"#,
    ] {
        let result =
            linter(TailwindNoUnnecessaryWhitespace::default()).lint_template(source, "test.vue");
        let actual = result
            .diagnostics
            .iter()
            .map(|d| {
                (
                    &source[d.start as usize..d.end as usize],
                    d.message.as_str(),
                    d.fix.is_some(),
                )
            })
            .collect::<Vec<_>>();
        let mut expected = vec![(" ", "Unnecessary whitespace in class list", false); 2];
        if source.contains("'flex  '") {
            expected.push(("  ", "Unnecessary whitespace in class list", false));
        }
        assert_eq!(actual, expected, "{source}");
    }
}

#[test]
fn noncolliding_object_keys_keep_their_whitespace_fixes() {
    let source = r#"<div :class="{ ' flex ': on, hidden: false }" />"#;
    let (found, fixed) = check(source);
    assert_eq!(found, [(" ", "".into()), (" ", "".into())]);
    assert_eq!(fixed, r#"<div :class="{ 'flex': on, hidden: false }" />"#);
}

#[test]
fn helper_condition_values_are_not_class_strings() {
    for source in [
        r#"<div :class="clsx({ 'p-2': ' ' })" />"#,
        r#"<div :class="clsx({ ...{ 'p-2': ' ' } })" />"#,
        r#"<div :class="cn({ 'p-2': on ? ' ' : '  ', 'p-4': [' x '] })" />"#,
        r#"<div :class="{ ...[' flex  p-2 '], ...' flex  p-2 ' }" />"#,
    ] {
        assert_eq!(check(source), (vec![], source.into()), "{source}");
    }
}

#[test]
fn tv_variant_values_remain_class_lists() {
    let source = r#"<div :class="tv({ base: ' flex ', variants: { size: { sm: ' p-2 ' } }, defaultVariants: { size: ' sm ' }, compoundVariants: [{ size: ' sm ', class: ' x ' }] })()" />"#;
    let (_, fixed) = check(source);
    assert_eq!(
        fixed,
        r#"<div :class="tv({ base: 'flex', variants: { size: { sm: 'p-2' } }, defaultVariants: { size: ' sm ' }, compoundVariants: [{ size: ' sm ', class: 'x' }] })()" />"#
    );
}

#[test]
fn class_binding_strings_keys_arrays_and_branches_are_checked() {
    let source = r#"<div :class="[' a', { 'b  c': on }, on ? 'd  e' : 'f ', `g  ${h}`]">x</div>"#;
    let (found, fixed) = check(source);
    assert_eq!(found.len(), 5, "{found:?}");
    assert_eq!(
        fixed,
        r#"<div :class="['a', { 'b c': on }, on ? 'd e' : 'f', `g ${h}`]">x</div>"#
    );
}

#[test]
fn helper_calls_in_any_binding_are_checked() {
    let source = r#"<Button :class="cn('a  b', c)" :icon-class="clsx(' d')" :title="t(' x ')" />"#;
    let (found, fixed) = check(source);
    assert_eq!(found.len(), 2, "{found:?}");
    assert_eq!(
        fixed,
        r#"<Button :class="cn('a b', c)" :icon-class="clsx('d')" :title="t(' x ')" />"#
    );
}

#[test]
fn cva_variants_are_checked_and_variant_selectors_are_not() {
    let source = r#"<div :class="cva('base  x', { variants: { size: { sm: 'p-1  m-1' } }, compoundVariants: [{ size: 'sm ', class: ' y' }], defaultVariants: { size: 'sm ' } })()">x</div>"#;
    let (_, fixed) = check(source);
    assert_eq!(
        fixed,
        r#"<div :class="cva('base x', { variants: { size: { sm: 'p-1 m-1' } }, compoundVariants: [{ size: 'sm ', class: 'y' }], defaultVariants: { size: 'sm ' } })()">x</div>"#
    );
}

#[test]
fn a_space_next_to_an_interpolation_or_operand_is_kept() {
    let (found, fixed) = check(r#"<div :class="` a  ${b}  c ` + ' d'">x</div>"#);
    assert_eq!(found, [("  ", " ".into()), ("  ", " ".into())]);
    assert_eq!(fixed, r#"<div :class="` a ${b} c ` + ' d'">x</div>"#);
}

#[test]
fn line_breaks_are_kept_but_trailing_spaces_are_removed() {
    let source = "<div class=\"flex  \n  p-2\">x</div>";
    let (found, fixed) = check(source);
    assert_eq!(found, [("  \n  ", "\n  ".into())]);
    assert_eq!(fixed, "<div class=\"flex\n  p-2\">x</div>");
}

#[test]
fn single_line_option_collapses_line_breaks() {
    let source = "<div class=\"\n  flex\n  p-2\n\">x</div>";
    let result =
        linter(TailwindNoUnnecessaryWhitespace::new(None, false)).lint_template(source, "test.vue");
    assert_eq!(fixed(source, &result), r#"<div class="flex p-2">x</div>"#);
}

#[test]
fn configured_callees_replace_the_built_in_list() {
    let source = r#"<div :a="cn('x  y')" :b="tw('x  y')">z</div>"#;
    let result = linter(TailwindNoUnnecessaryWhitespace::new(
        Some(vec!["tw".into()]),
        true,
    ))
    .lint_template(source, "test.vue");
    assert_eq!(
        fixed(source, &result),
        r#"<div :a="cn('x  y')" :b="tw('x y')">z</div>"#
    );
}

#[test]
fn escaped_and_non_class_text_is_left_alone() {
    for source in [
        r#"<div :class="'a\t b'">x</div>"#,
        r#"<div :class="`a\n  b`">x</div>"#,
        r#"<div :title="' a '">x</div>"#,
        r#"<div title=" a  b ">x</div>"#,
        r#"<p>{{ cn(' a ') }}</p>"#,
    ] {
        assert_eq!(check(source).0, [], "{source}");
    }
}

#[test]
fn sfc_templates_report_at_file_offsets() {
    let source = "<script setup lang=\"ts\">\nconst on = true\n</script>\n\n<template>\n  <div :class=\"{ 'a  b': on }\" class=\"c \">x</div>\n</template>\n";
    let result = linter(TailwindNoUnnecessaryWhitespace::default()).lint_sfc(source, "App.vue");
    assert_eq!(
        found(source, &result),
        [("  ", " ".into()), (" ", "".into())]
    );
}
