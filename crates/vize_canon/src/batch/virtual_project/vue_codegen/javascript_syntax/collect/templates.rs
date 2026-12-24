//! Literal types that a one-line comment cannot hold.

use oxc_ast::ast::{Program, StringLiteral, TemplateElement};
use oxc_ast_visit::Visit;

use super::super::super::tsx_syntax::rewrite::Part;
use super::{Collector, range};

const LINE_BREAKS: [char; 2] = ['\n', '\r'];

impl Collector<'_> {
    /// Whether a moved type has a line break in a template literal, or an
    /// escaped one in a string literal. A comment holds the type on one line,
    /// and there the break is part of its value.
    pub(super) fn moves_multiline_template(&self, program: &Program<'_>) -> bool {
        let moved = self
            .splices
            .iter()
            .flat_map(|splice| &splice.parts)
            .filter_map(|part| match part {
                Part::Type(moved) | Part::Copy(moved) => Some(moved),
                Part::Text(_) | Part::Tag(_) => None,
            })
            .filter(|moved| {
                self.code.get((*moved).clone()).is_some_and(|text| {
                    (text.contains('`') || text.contains('\\')) && text.contains(LINE_BREAKS)
                })
            })
            .cloned()
            .collect::<Vec<_>>();
        if moved.is_empty() {
            return false;
        }
        let mut finder = Finder {
            code: self.code,
            moved,
            found: false,
        };
        finder.visit_program(program);
        finder.found
    }
}

struct Finder<'s> {
    code: &'s str,
    moved: Vec<std::ops::Range<usize>>,
    found: bool,
}

impl Finder<'_> {
    fn breaks_moved_line(&mut self, literal: std::ops::Range<usize>) {
        self.found |= self
            .moved
            .iter()
            .any(|moved| moved.start <= literal.start && literal.end <= moved.end)
            && self
                .code
                .get(literal)
                .is_some_and(|text| text.contains(LINE_BREAKS));
    }
}

impl<'a> Visit<'a> for Finder<'_> {
    fn visit_template_element(&mut self, it: &TemplateElement<'a>) {
        self.breaks_moved_line(range(it.span));
    }

    fn visit_string_literal(&mut self, it: &StringLiteral<'a>) {
        self.breaks_moved_line(range(it.span));
    }
}
