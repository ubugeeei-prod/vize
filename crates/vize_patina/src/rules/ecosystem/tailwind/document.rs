//! One template's class lists and the design-system facts for their classes.

use super::class_lists::{self, ClassList};
use super::design_system::{self, Answer, Facts};
use super::settings::{EntryLookup, TailwindConfig};
use crate::context::LintContext;
use crate::diagnostic::LintDiagnostic;
use crate::markup::MarkupDocument;
use vize_l0::{FxHashMap, String, cstr};

const NOTICE_HELP: &str = "The Tailwind rules that need Tailwind's design system report nothing until this is fixed. The other Tailwind rules keep running.";

/// Every class list the template writes, in element order.
pub(super) fn class_lists<'a>(
    source: &'a str,
    document: &MarkupDocument<'a>,
    config: &TailwindConfig,
) -> Vec<ClassList<'a>> {
    let mut lists = Vec::new();
    document.walk_elements(&mut |element| {
        class_lists::collect(source, &element, &config.callees, &mut lists);
    });
    lists
}

/// Tailwind's facts for every whole class in `lists`, or `None` when the
/// design system is unavailable for this file. The first file that meets an
/// unavailable design system carries one notice explaining why.
pub(super) fn facts(
    ctx: &mut LintContext<'_>,
    config: &TailwindConfig,
    lists: &[ClassList<'_>],
    canonical: bool,
) -> Option<FxHashMap<String, Facts>> {
    let mut first = None;
    let mut classes = Vec::new();
    for list in lists {
        for (start, class) in list.complete_classes() {
            first.get_or_insert_with(|| list.range(start, start + class.len()));
            classes.push(class);
        }
    }
    let anchor = first?;
    let notice = match config.entry_for(ctx.filename) {
        EntryLookup::Found(entry) => match design_system::ask(&entry, &classes, canonical) {
            Answer::Facts(facts) => return Some(facts),
            Answer::Unavailable { message, first } => first.then_some(message),
        },
        EntryLookup::Unmatched => None,
        EntryLookup::Unset => design_system::first_notice("unset").then(|| {
            String::from(
                "set `linter.tailwind.entry` to the CSS file that imports Tailwind (for example \"./src/app.css\")",
            )
        }),
        EntryLookup::Missing(path) => design_system::first_notice(&path)
            .then(|| cstr!("the Tailwind CSS entry `{path}` was not found above this file")),
    };
    if let Some(message) = notice {
        let mut diagnostic = LintDiagnostic::warn(
            ctx.current_rule,
            cstr!("Tailwind CSS checks are skipped: {message}"),
            anchor.start,
            anchor.end,
        );
        if let Some(help) = ctx.help_level().process(NOTICE_HELP) {
            diagnostic = diagnostic.with_help(help);
        }
        ctx.report(diagnostic);
    }
    None
}
