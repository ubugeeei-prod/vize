//! Change only a proven authored slot name; retain its argument and value.

use super::VSlotStyleOption;
use vize_linter_rule::diagnostic::{Fix, TextEdit};
use vize_linter_rule::markup::MarkupDirective;

pub(super) fn slot_fix(
    source: &str,
    directive: &MarkupDirective<'_>,
    actual: VSlotStyleOption,
    expected: VSlotStyleOption,
    help: &str,
) -> Option<Fix> {
    let mut has_modifiers = false;
    directive.walk_modifier_ranges(&mut |_, _| has_modifiers = true);
    if !directive.name_eq("slot") || has_modifiers || actual == expected {
        return None;
    }
    let range = directive.range();
    let start = range.start;
    let end = range.end;
    let attribute = source.get(start as usize..end as usize)?;
    let (prefix, prefix_text) = match actual {
        VSlotStyleOption::Shorthand if directive.has_authored_prefix("#") => (1, "#"),
        VSlotStyleOption::Longform if directive.has_authored_prefix("v-slot") => (7, "v-slot:"),
        VSlotStyleOption::VSlot if directive.has_authored_prefix("v-slot") => (6, "v-slot"),
        _ => return None,
    };
    if !attribute.starts_with(prefix_text) {
        return None;
    }
    let argument = directive.argument_range();
    let (name_end, is_default) = match (argument, actual) {
        (None, VSlotStyleOption::VSlot) => (start.checked_add(prefix)?, true),
        (Some(argument), VSlotStyleOption::Shorthand | VSlotStyleOption::Longform) => {
            let content = directive.arg_name()?;
            if content.is_empty() {
                return None;
            }
            let prefix_end = start.checked_add(prefix)?;
            let bracket = u32::from(source.as_bytes().get(prefix_end as usize) == Some(&b'['));
            if argument.start != start.checked_add(prefix)?.checked_add(bracket)?
                || source.get(argument.start as usize..argument.end as usize)? != content
            {
                return None;
            }
            if bracket == 1
                && (source.as_bytes().get((argument.start - 1) as usize) != Some(&b'[')
                    || source.as_bytes().get(argument.end as usize) != Some(&b']'))
            {
                return None;
            }
            (
                argument.end.checked_add(bracket)?,
                bracket == 0 && directive.is_static_arg_exact("default"),
            )
        }
        _ => return None,
    };
    let value = source.get(name_end as usize..end as usize)?;
    if start
        .checked_sub(1)
        .and_then(|offset| source.as_bytes().get(offset as usize))
        .is_some_and(|previous| !separator(*previous))
        || source
            .as_bytes()
            .get(end as usize)
            .is_some_and(|next| !separator(*next))
        || (!value.is_empty()
            && !value
                .trim_start_matches([' ', '\t', '\r', '\n', '\u{c}'])
                .starts_with('='))
    {
        return None;
    }
    let (width, replacement) = match expected {
        VSlotStyleOption::Shorthand if argument.is_some() => (prefix, "#"),
        VSlotStyleOption::Shorthand => (prefix, "#default"),
        VSlotStyleOption::Longform if argument.is_some() => (prefix, "v-slot:"),
        VSlotStyleOption::Longform => (prefix, "v-slot:default"),
        // Dropping a named or dynamic argument would select a different slot.
        VSlotStyleOption::VSlot if is_default => (name_end - start, "v-slot"),
        _ => return None,
    };
    Some(Fix::new(
        help,
        TextEdit::replace(start, start + width, replacement),
    ))
}

fn separator(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\r' | b'\n' | 12 | b'/' | b'>')
}

#[cfg(test)]
mod tests {
    //! Complete configured diagnostics plus refusal of unproven source intervals.

    use super::super::{VSlotStyle, VSlotStyleOption};
    use super::slot_fix;
    use vize_ast::{DirectiveNode, ExpressionNode, SimpleExpressionNode, SourceLocation};
    use vize_linter::{Linter, RuleRegistry};
    use vize_linter_rule::diagnostic::{Fix, HelpLevel, LintDiagnostic, TextEdit};
    use vize_linter_rule::markup::MarkupDirective;
    use vize_shared_lib::{Allocator, Box as ArenaBox, cstr};

    const HELP: &str = "**Shorthand:** `<template #header>` (default)\n**Longform:** `<template v-slot:header>`\n\nChoose one style and be consistent.";

    #[test]
    fn configured_styles_retain_complete_diagnostics_and_slot_identity() {
        use VSlotStyleOption::{Longform, Shorthand, VSlot};
        let cases = [
            (
                Longform,
                "<Card><template #header=\"props\">H</template></Card>",
                "#header=\"props\"",
                "Expected 'v-slot:header' instead of '#header'",
                Some((1, "v-slot:")),
                "<Card><template v-slot:header=\"props\">H</template></Card>",
            ),
            (
                Longform,
                "<Card v-slot=\"{ item }\">H</Card>",
                "v-slot=\"{ item }\"",
                "Expected 'v-slot:default' instead of 'v-slot'",
                Some((6, "v-slot:default")),
                "<Card v-slot:default=\"{ item }\">H</Card>",
            ),
            (
                Shorthand,
                "<Card v-slot='props'>H</Card>",
                "v-slot='props'",
                "Expected '#default' instead of 'v-slot'",
                Some((6, "#default")),
                "<Card #default='props'>H</Card>",
            ),
            (
                VSlot,
                "<Card><template #default=\"props\">H</template></Card>",
                "#default=\"props\"",
                "Expected 'v-slot' instead of '#default'",
                Some((8, "v-slot")),
                "<Card><template v-slot=\"props\">H</template></Card>",
            ),
            (
                VSlot,
                "<Card><template #header=\"props\">H</template></Card>",
                "#header=\"props\"",
                "Expected 'v-slot' instead of '#header'",
                None,
                "<Card><template #header=\"props\">H</template></Card>",
            ),
            (
                VSlot,
                "<Card><template #[name]=\"props\">H</template></Card>",
                "#[name]=\"props\"",
                "Expected 'v-slot' instead of '#[name]'",
                None,
                "<Card><template #[name]=\"props\">H</template></Card>",
            ),
            (
                Longform,
                "<Card><template #header.foo>H</template></Card>",
                "#header.foo",
                "Expected 'v-slot:header.foo' instead of '#header.foo'",
                None,
                "<Card><template #header.foo>H</template></Card>",
            ),
        ];
        for (style, source, target, message, edit, fixed) in cases {
            let mut registry = RuleRegistry::new();
            registry.register(Box::new(VSlotStyle::uniform(style)));
            let checker = Linter::with_registry(registry).with_help_level(HelpLevel::Full);
            let actual = checker.lint_template(source, "Style.vue");
            let start = source.find(target).unwrap() as u32;
            let mut expected = LintDiagnostic::warn(
                "vue/v-slot-style",
                message,
                start,
                start + target.len() as u32,
            )
            .with_help(HELP);
            if let Some((width, replacement)) = edit {
                expected = expected.with_fix(Fix::new(
                    HELP,
                    TextEdit::replace(start, start + width, replacement),
                ));
            }
            assert_eq!(
                cstr!("{:?}", actual.diagnostics),
                cstr!("{:?}", vec![expected]),
                "{source}"
            );
            assert_eq!((actual.error_count, actual.warning_count), (0, 1));
            assert_eq!(actual.filename.as_str(), "Style.vue");
            let edits = actual
                .diagnostics
                .iter()
                .filter_map(|d| d.fix.as_ref())
                .flat_map(|fix| fix.edits.iter().cloned())
                .collect();
            assert_eq!(
                Fix::with_edits("authored", edits).apply(source).as_str(),
                fixed
            );
            let after = checker.lint_template(fixed, "Style.vue");
            if edit.is_some() {
                assert_eq!(cstr!("{:?}", after.diagnostics), "[]");
                assert_eq!((after.error_count, after.warning_count), (0, 0));
            } else {
                assert_eq!(cstr!("{after:?}"), cstr!("{actual:?}"));
            }
        }
    }

    #[test]
    fn unsafe_spans_and_recovered_heads_never_receive_an_edit() {
        use VSlotStyleOption::{Longform, Shorthand};
        let allocator = Allocator::new();
        let source = " v-slot:header=\"props\" ";
        let mut directive = DirectiveNode::new(&allocator, "slot", SourceLocation::new(1, 22));
        directive.raw_name = Some("v-slot");
        directive.arg = Some(ExpressionNode::Simple(ArenaBox::new_in(
            SimpleExpressionNode::new("header", true, SourceLocation::new(8, 14)),
            &&allocator,
        )));
        let fix = slot_fix(
            source,
            &MarkupDirective::from_relief(&directive),
            Longform,
            Shorthand,
            HELP,
        )
        .unwrap();
        assert_eq!(
            cstr!("{fix:?}"),
            cstr!("{:?}", Fix::new(HELP, TextEdit::replace(1, 8, "#")))
        );
        assert_eq!(fix.apply(source).as_str(), " #header=\"props\" ");
        for (raw, start, end) in [
            (None, 1, 22),
            (Some("#"), 1, 22),
            (Some("v-slot"), 2, 22),
            (Some("v-slot"), 1, 100),
            (Some("v-slot"), 1, 13),
        ] {
            directive.raw_name = raw;
            directive.loc = SourceLocation::new(start, end);
            assert!(
                slot_fix(
                    source,
                    &MarkupDirective::from_relief(&directive),
                    Longform,
                    Shorthand,
                    HELP,
                )
                .is_none()
            );
        }
        directive.raw_name = Some("v-slot");
        directive.loc = SourceLocation::new(1, 22);
        assert!(
            slot_fix(
                "xv-slot:header=\"props\" ",
                &MarkupDirective::from_relief(&directive),
                Longform,
                Shorthand,
                HELP
            )
            .is_none()
        );
        assert!(
            slot_fix(
                " v-slot:header=\"props\"x",
                &MarkupDirective::from_relief(&directive),
                Longform,
                Shorthand,
                HELP
            )
            .is_none()
        );
        directive.arg = Some(ExpressionNode::Simple(ArenaBox::new_in(
            SimpleExpressionNode::new("name", false, SourceLocation::new(9, 13)),
            &&allocator,
        )));
        let malformed = " v-slot:[name=\"props\" ";
        directive.loc = SourceLocation::new(1, malformed.len() as u32 - 1);
        assert!(
            slot_fix(
                malformed,
                &MarkupDirective::from_relief(&directive),
                Longform,
                Shorthand,
                HELP,
            )
            .is_none()
        );
        directive.loc = SourceLocation::new(0, 6);
        directive.arg = None;
        assert_eq!(
            slot_fix(
                "v-slot",
                &MarkupDirective::from_relief(&directive),
                VSlotStyleOption::VSlot,
                Shorthand,
                HELP
            )
            .unwrap()
            .apply("v-slot")
            .as_str(),
            "#default"
        );
    }
}
