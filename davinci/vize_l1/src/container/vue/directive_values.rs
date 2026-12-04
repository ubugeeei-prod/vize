//! Requested opening-header geometry from the original Component lexer.

use crate::markup::{
    entity::DecodedEntity,
    htmlish::lex::{LexOptions, Lexer},
    profile::Component,
    token::{LexErrorCode, QuoteType, Sink},
};
use vize_l0::Span;

pub(super) fn any(header: &str, name: &str, matches: impl FnMut(Span) -> bool) -> bool {
    let sink = Values {
        header,
        name,
        matches,
        current: Current::default(),
        opened: false,
        complete: false,
        incomplete: false,
        frozen: false,
        found: false,
    };
    let mut lexer = Lexer::<Component, _>::new(header, sink, LexOptions::default());
    lexer.run();
    let sink = lexer.into_sink();
    sink.opened && sink.complete && !sink.incomplete && !sink.frozen && sink.found
}

#[derive(Default)]
struct Current {
    selected: bool,
    pre: bool,
    qualified: bool,
    value: Option<(usize, usize)>,
}

struct Values<'a, F> {
    header: &'a str,
    name: &'a str,
    matches: F,
    current: Current,
    opened: bool,
    complete: bool,
    incomplete: bool,
    frozen: bool,
    found: bool,
}

impl<F: FnMut(Span) -> bool> Values<'_, F> {
    fn value(&mut self, start: usize, end: usize) {
        if let Some(value) = &mut self.current.value {
            value.1 = end;
        } else {
            self.current.value = Some((start, end));
        }
    }

    fn complete(&mut self, end: usize) {
        self.complete = end.checked_add(1) == Some(self.header.len());
    }
}

impl<F: FnMut(Span) -> bool> Sink for Values<'_, F> {
    fn on_open_tag_name(&mut self, start: usize, _end: usize) {
        self.opened = !self.opened && start == 1;
    }

    fn on_open_tag_end(&mut self, end: usize) {
        self.complete(end);
    }

    fn on_self_closing_tag(&mut self, end: usize) {
        self.complete(end);
    }

    fn on_attrib_name(&mut self, _start: usize, _end: usize) {
        self.current = Current::default();
    }

    fn on_dir_name(&mut self, start: usize, end: usize) {
        let name = self
            .header
            .get(start..end)
            .and_then(|raw| raw.strip_prefix("v-"));
        self.current = Current {
            selected: name == Some(self.name),
            pre: name == Some("pre"),
            ..Current::default()
        };
    }

    fn on_dir_arg(&mut self, _start: usize, _end: usize) {
        self.current.qualified = true;
    }

    fn on_dir_modifier(&mut self, start: usize, end: usize) {
        // The existing parser diagnoses an empty modifier without retaining one.
        self.current.qualified |= start < end;
    }

    fn on_attrib_data(&mut self, start: usize, end: usize) {
        self.value(start, end);
    }

    fn on_attrib_entity(&mut self, _ch: char, start: usize, end: usize) {
        self.value(start, end);
    }

    fn on_attrib_entity_value(&mut self, value: DecodedEntity, start: usize, end: usize) {
        if !matches!(value, DecodedEntity::Named("")) {
            self.value(start, end);
        }
    }

    fn on_missing_attribute_value_at_eof(&mut self, end: usize) {
        self.on_attrib_end(QuoteType::Unquoted, end);
    }

    fn on_attrib_end(&mut self, quote: QuoteType, end: usize) {
        let current = core::mem::take(&mut self.current);
        self.frozen |= current.pre;
        if !current.selected || current.qualified {
            return;
        }
        let value = current
            .value
            .or_else(|| (!matches!(quote, QuoteType::NoValue)).then_some((end, end)));
        if !self.found
            && let Some((start, end)) = value
            && let (Ok(start), Ok(end)) = (u32::try_from(start), u32::try_from(end))
        {
            self.found = (self.matches)(Span::new(start, end));
        }
    }

    fn on_text(&mut self, _start: usize, _end: usize) {}
    fn on_text_entity(&mut self, _ch: char, _start: usize, _end: usize) {}
    fn on_interpolation(&mut self, _start: usize, _end: usize) {}
    fn on_close_tag(&mut self, _start: usize, _end: usize) {}
    fn on_attrib_name_end(&mut self, _end: usize) {}
    fn on_comment(&mut self, _start: usize, _end: usize) {}
    fn on_cdata(&mut self, _start: usize, _end: usize) {}
    fn on_processing_instruction(&mut self, _start: usize, _end: usize) {}
    fn on_end(&mut self) {}
    fn on_error(&mut self, code: LexErrorCode, _index: usize) {
        // EOF recovery also emits a synthetic opening end and resets the
        // driver to Text. Only the original error distinguishes that frame.
        self.incomplete |= code == LexErrorCode::EofInTag;
    }
}
