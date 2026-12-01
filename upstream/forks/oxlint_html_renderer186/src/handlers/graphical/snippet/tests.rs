//! Expected bytes are the OXC 0601085 (Oxlint 1.96.0) snippet snapshots; the
//! default handler keeps the uncollapsed 2ae2939 (Oxlint 1.86.0) layout.
use std::{error::Error, fmt};

use crate::{
    Diagnostic, GraphicalReportHandler, GraphicalTheme, LabeledSpan, Severity, SourceCode,
};

#[derive(Debug)]
struct LongSpan {
    source: String,
    labels: Vec<LabeledSpan>,
}

impl fmt::Display for LongSpan {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("long span")
    }
}

impl Error for LongSpan {}

impl Diagnostic for LongSpan {
    fn severity(&self) -> Option<Severity> {
        Some(Severity::Warning)
    }
    fn source_code(&self) -> Option<&dyn SourceCode> {
        Some(&self.source)
    }
    fn labels(&self) -> &[LabeledSpan] {
        &self.labels
    }
}

fn render(line_count: usize, inner_label: bool, handler: GraphicalReportHandler) -> String {
    use std::fmt::Write;
    let mut source = String::new();
    for line in 1..=line_count {
        writeln!(source, "line{line:04}();").unwrap();
    }
    let mut labels = vec![LabeledSpan::new(None, 0, source.len() - 1)];
    if inner_label {
        labels.push(LabeledSpan::new(None, 12 * 14, 4));
    }
    let mut output = String::new();
    handler
        .render_report(&mut output, &LongSpan { source, labels })
        .unwrap();
    output
}

fn collapsed(theme: GraphicalTheme) -> GraphicalReportHandler {
    GraphicalReportHandler::new_themed(theme).with_collapsed_long_spans(true)
}

fn rows(range: std::ops::RangeInclusive<usize>, width: usize) -> String {
    range
        .map(|line| format!(" {line:>width$} | |   line{line:04}();\n"))
        .collect()
}

#[test]
fn long_spans_collapse_like_oxlint_196() {
    let expected = "\n  ! long span\n      ,-[1:1]\n    1 | ,-> line0001();\n".to_owned()
        + &rows(2..=5, 4)
        + "  ... : |   \n"
        + &rows(996..=999, 4)
        + " 1000 | `-> line1000();\n      `----\n";
    assert_eq!(
        render(1000, false, collapsed(GraphicalTheme::none())),
        expected
    );
}

#[test]
fn collapse_threshold_matches_oxlint_196() {
    let at = "\n  ! long span\n    ,-[1:1]\n  1 | ,-> line0001();\n".to_owned()
        + &rows(2..=11, 2)
        + " 12 | `-> line0012();\n    `----\n";
    assert_eq!(render(12, false, collapsed(GraphicalTheme::none())), at);
    let above = "\n  ! long span\n    ,-[1:1]\n  1 | ,-> line0001();\n".to_owned()
        + &rows(2..=5, 2)
        + "... : |   \n"
        + &rows(9..=12, 2)
        + " 13 | `-> line0013();\n    `----\n";
    assert_eq!(render(13, false, collapsed(GraphicalTheme::none())), above);
}

#[test]
fn inner_labels_stay_visible_like_oxlint_196() {
    let expected = "\n  ! long span\n    ,-[1:1]\n  1 | ,-> line0001();\n".to_owned()
        + &rows(2..=5, 2)
        + "... : |   \n"
        + &rows(11..=15, 2)
        + "    : |   ^^^^\n"
        + &rows(16..=19, 2)
        + "... : |   \n"
        + &rows(36..=39, 2)
        + " 40 | `-> line0040();\n    `----\n";
    assert_eq!(
        render(40, true, collapsed(GraphicalTheme::none())),
        expected
    );
}

#[test]
fn colored_omission_uses_the_line_number_style() {
    let output = render(13, false, collapsed(GraphicalTheme::unicode()));
    assert!(output.contains("\u{1b}[2m...\u{1b}[0m · "));
    assert!(output.contains("\u{1b}[2m 1\u{1b}[0m"));
}

#[test]
fn the_186_kernel_default_never_collapses() {
    let output = render(
        1000,
        false,
        GraphicalReportHandler::new_themed(GraphicalTheme::none()),
    );
    assert!(!output.contains("..."));
    assert!(output.contains("line0500();"));
}
