//! Coordinate conventions and replacement ownership at the LSP boundary.

use tower_lsp::lsp_types::{AnnotatedTextEdit, OneOf, Position, Range, TextEdit};
use vize_l0::Span;
use vize_l0::diag::TextEdit as AuthoredEdit;
use vize_l0::line_index::{LineBreaks, offset_to_line_col};

type LspEdits = Vec<OneOf<TextEdit, AnnotatedTextEdit>>;

pub(super) trait Coordinates {
    fn position(source: &str, offset: usize) -> Position;
}

pub(super) struct LfCoordinates;
impl Coordinates for LfCoordinates {
    fn position(source: &str, offset: usize) -> Position {
        let (line, character) = offset_to_line_col(source, offset);
        Position::new(line, character)
    }
}

pub(super) struct LspCoordinates;
impl Coordinates for LspCoordinates {
    fn position(source: &str, offset: usize) -> Position {
        let (line, character) = LineBreaks::Lsp.offset_to_position(source, offset);
        Position::new(line, character)
    }
}

pub(super) trait EditPayload {
    fn as_edits(&self) -> &[AuthoredEdit];

    fn attach_replacements(self, output: &mut [OneOf<TextEdit, AnnotatedTextEdit>]) -> Option<()>;
}

impl EditPayload for &[AuthoredEdit] {
    fn as_edits(&self) -> &[AuthoredEdit] {
        self
    }

    fn attach_replacements(self, output: &mut [OneOf<TextEdit, AnnotatedTextEdit>]) -> Option<()> {
        attach(output, self.iter().map(|edit| edit.new_text.as_str()))
    }
}

impl EditPayload for Vec<AuthoredEdit> {
    fn as_edits(&self) -> &[AuthoredEdit] {
        self
    }

    fn attach_replacements(self, output: &mut [OneOf<TextEdit, AnnotatedTextEdit>]) -> Option<()> {
        attach(
            output,
            self.into_iter().map(|edit| edit.new_text.into_string()),
        )
    }
}

pub(super) fn positioned<C: Coordinates>(
    source: &str,
    checked_spans: impl Iterator<Item = Span>,
) -> LspEdits {
    checked_spans
        .map(|span| {
            OneOf::Left(TextEdit {
                range: Range::new(
                    C::position(source, span.start as usize),
                    C::position(source, span.end as usize),
                ),
                new_text: String::new(),
            })
        })
        .collect()
}

fn attach<T: Into<String>>(
    output: &mut [OneOf<TextEdit, AnnotatedTextEdit>],
    replacements: impl ExactSizeIterator<Item = T>,
) -> Option<()> {
    if output.len() != replacements.len() {
        return None;
    }
    for (edit, text) in output.iter_mut().zip(replacements) {
        let OneOf::Left(edit) = edit else {
            return None;
        };
        edit.new_text = text.into();
    }
    Some(())
}
