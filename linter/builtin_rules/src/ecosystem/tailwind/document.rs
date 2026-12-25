//! One template's class lists and what Tailwind's design system says about them.

use super::class_lists::{self, ClassList};
use super::design_system::{self, Facts, Reply};
use super::settings::{EntryLookup, TailwindConfig};
use std::path::PathBuf;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_linter_rule::ir::ByteRange;
use vize_linter_rule::markup::MarkupDocument;
use vize_shared_lib::{FxHashMap, String, cstr};

const NOTICE_HELP: &str = "The Tailwind rules that need Tailwind's design system report nothing until this is fixed. The other Tailwind rules keep running.";

/// Every class list the template writes, in element order.
pub(super) fn class_lists<'a>(
    source: &'a str,
    document: &MarkupDocument<'a>,
    config: &TailwindConfig,
) -> Vec<ClassList<'a>> {
    let mut lists = Vec::new();
    document.walk_elements(&mut |element| {
        class_lists::collect(source, &element, &config.callees, false, &mut lists);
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
    let mut anchor = None;
    let mut classes = Vec::new();
    for list in lists {
        for (start, class) in list.complete_classes() {
            anchor.get_or_insert_with(|| list.range(start, start + class.len()));
            classes.push(class);
        }
    }
    let anchor = anchor?;
    let entry = entry(ctx, config, anchor)?;
    match design_system::ask(&entry, &classes, canonical) {
        Reply::Ready((facts, note)) => {
            if let Some(note) = note {
                notice(ctx, anchor, &note);
            }
            Some(facts)
        }
        Reply::Unavailable { message, first } => {
            if first {
                notice(ctx, anchor, &message);
            }
            None
        }
    }
}

/// Each of `lists` in Tailwind's order, or `None` when the design system is
/// unavailable for this file.
pub(super) fn sorted(
    ctx: &mut LintContext<'_>,
    config: &TailwindConfig,
    lists: &[Vec<&str>],
    anchor: ByteRange,
) -> Option<Vec<Vec<String>>> {
    let entry = entry(ctx, config, anchor)?;
    match design_system::sort(&entry, lists) {
        Reply::Ready(sorted) => Some(sorted),
        Reply::Unavailable { message, first } => {
            if first {
                notice(ctx, anchor, &message);
            }
            None
        }
    }
}

/// The file's CSS entry; a missing setting or file is noted once.
fn entry(ctx: &mut LintContext<'_>, config: &TailwindConfig, anchor: ByteRange) -> Option<PathBuf> {
    let message = match config.entry_for(ctx.filename) {
        EntryLookup::Found(entry) => return Some(entry),
        // Without an entry the project has not opted into these checks, as
        // when every rule is enabled at once: skip without a notice.
        EntryLookup::Unmatched | EntryLookup::Unset => None,
        EntryLookup::Missing(path) => design_system::first_notice(&path)
            .then(|| cstr!("the Tailwind CSS entry `{path}` was not found above this file")),
    };
    if let Some(message) = message {
        notice(ctx, anchor, &message);
    }
    None
}

fn notice(ctx: &mut LintContext<'_>, anchor: ByteRange, message: &str) {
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
