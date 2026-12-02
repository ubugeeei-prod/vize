//! Compare the shared edit authority with the former CLI/native splice policy.

use super::*;
use crate::{Fix, JsxLang, LintDiagnostic, LintPreset, Linter, TextEdit};
use vize_l0::ToCompactString;

fn result(edits: &[TextEdit]) -> LintResult {
    LintResult {
        filename: "fixture.vue".into(),
        diagnostics: edits
            .iter()
            .enumerate()
            .map(|(index, edit)| {
                let diagnostic = LintDiagnostic::warn("test/fix", "fixture", 0, 0);
                if index % 2 == 0 {
                    diagnostic.with_fix(Fix::new("fixture", edit.clone()))
                } else {
                    diagnostic.with_fix(Fix::with_edits("fixture", vec![edit.clone()]))
                }
            })
            .collect(),
        error_count: 0,
        warning_count: edits.len(),
    }
}

// Frozen pre-migration CLI/native implementation, deliberately independent of L1.
fn splice_oracle(source: &str, result: &LintResult) -> Option<String> {
    let mut edits: Vec<_> = result
        .diagnostics
        .iter()
        .filter_map(|diagnostic| diagnostic.fix.as_ref())
        .flat_map(|fix| &fix.edits)
        .filter(|edit| {
            edit.start <= edit.end
                && edit.end as usize <= source.len()
                && source.is_char_boundary(edit.start as usize)
                && source.is_char_boundary(edit.end as usize)
        })
        .collect();
    edits.sort_by_key(|edit| (edit.start, edit.end));
    let mut last_end = 0;
    let selected: Vec<_> = edits
        .into_iter()
        .filter(|edit| {
            if edit.start < last_end {
                return false;
            }
            last_end = edit.end;
            true
        })
        .collect();
    if selected.is_empty() {
        return None;
    }
    let mut output = source.to_compact_string();
    for edit in selected.into_iter().rev() {
        output.replace_range(edit.start as usize..edit.end as usize, &edit.new_text);
    }
    Some(output)
}

#[test]
fn every_pair_of_byte_ranges_preserves_the_previous_selection_policy() {
    for source in ["", "abcd", "aé🦀z", "\r\n"] {
        let candidates: Vec<_> = (0..=source.len() as u32 + 1)
            .flat_map(|start| {
                (0..=source.len() as u32 + 1).map(move |end| {
                    TextEdit::new(start, end, if start % 2 == 0 { "é" } else { "" })
                })
            })
            .collect();
        for first in &candidates {
            for second in &candidates {
                let result = result(&[first.clone(), second.clone()]);
                assert_eq!(result.apply_fixes(source), splice_oracle(source, &result));
            }
        }
        assert_eq!(result(&[]).apply_fixes(source), None);
    }
}

#[test]
fn three_and_four_candidate_batches_match_independent_selection_and_splicing() {
    for source in ["", "abcd", "αβz", "\r\n"] {
        let end = source.len() as u32;
        let candidates = [
            TextEdit::insert(0, "first"),
            TextEdit::insert(0, "second"),
            TextEdit::replace(0, 1, "é"),
            TextEdit::replace(0, end.min(2), "α"),
            TextEdit::delete(1, end),
            TextEdit::insert(end, "tail"),
            TextEdit::new(1, 0, "reversed"),
            TextEdit::replace(0, end + 1, "outside"),
            TextEdit::insert(1, "boundary"),
        ];
        for first in &candidates {
            for second in &candidates {
                for third in &candidates {
                    let selected = result(&[first.clone(), second.clone(), third.clone()]);
                    assert_eq!(
                        selected.apply_fixes(source),
                        splice_oracle(source, &selected)
                    );
                    for fourth in &candidates {
                        let selected =
                            result(&[first.clone(), second.clone(), third.clone(), fourth.clone()]);
                        assert_eq!(
                            selected.apply_fixes(source),
                            splice_oracle(source, &selected)
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn equal_position_inserts_overlaps_and_adjacent_replacements_keep_report_order() {
    let result = result(&[
        TextEdit::insert(1, "first"),
        TextEdit::replace(1, 3, "replacement"),
        TextEdit::insert(1, "second"),
        TextEdit::delete(2, 4),
        TextEdit::insert(3, "third"),
        TextEdit::replace(3, 4, "last"),
    ]);
    assert_eq!(
        result.apply_fixes("abcd").as_deref(),
        Some("afirstsecondreplacementthirdlast")
    );
    assert_eq!(result.apply_fixes("abcd"), splice_oracle("abcd", &result));
}

#[test]
fn authentic_rule_batches_keep_fixed_bytes() {
    let linter = Linter::with_preset(LintPreset::Opinionated);
    for (filename, source) in [
        (
            "component.vue",
            "<script setup>let value = 1</script><template><div v-bind:id=\"value\"></div><img /></template>",
        ),
        (
            "component.vue",
            "<template><button :disabled=\"true\">é🦀</button><div class=\"one\" class=\"two\" /></template>",
        ),
        (
            "component.jsx",
            "export default () => <div v-bind:id=\"name\"><img /></div>",
        ),
        ("component.tsx", "export default () => <div>{'é🦀'}</div>"),
        ("script.ts", "let count = 1; debugger; console.log(count)"),
        (
            "component.html",
            "<button disabled=\"disabled\">é🦀</button>",
        ),
    ] {
        let result = if filename.ends_with(".jsx") {
            linter.lint_jsx(source, filename, JsxLang::Jsx)
        } else if filename.ends_with(".tsx") {
            linter.lint_jsx(source, filename, JsxLang::Tsx)
        } else if filename.ends_with(".ts") {
            linter.lint_script(source, filename)
        } else if filename.ends_with(".html") {
            linter.lint_standalone_html(source, filename)
        } else {
            linter.lint_sfc(source, filename)
        };
        assert_eq!(
            result.apply_fixes(source),
            splice_oracle(source, &result),
            "{filename}"
        );
    }
}

#[test]
fn compact_capacity_boundaries_preserve_intermediate_growth_and_insert_order() {
    let source = "abcdefghijklmnopqrstuvwx";
    for edits in [
        vec![TextEdit::delete(0, 12), TextEdit::insert(24, "abcdef")],
        vec![TextEdit::insert(0, "first"), TextEdit::delete(8, 24)],
        vec![TextEdit::insert(0, ""), TextEdit::replace(1, 2, "z")],
        vec![
            TextEdit::insert(24, "first"),
            TextEdit::insert(24, "second"),
        ],
        vec![
            TextEdit::delete(0, 8),
            TextEdit::delete(8, 16),
            TextEdit::insert(24, "0123456789"),
        ],
        vec![
            TextEdit::delete(0, 4),
            TextEdit::delete(4, 12),
            TextEdit::delete(12, 20),
            TextEdit::insert(24, "0123456789"),
        ],
    ] {
        let result = result(&edits);
        assert_eq!(result.apply_fixes(source), splice_oracle(source, &result));
    }
}
