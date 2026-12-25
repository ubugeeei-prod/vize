//! Where a template compile that cannot continue reports its first fatal
//! error: in the authored Pug when the template was derived from it.

use vize_ir_l1_to_l2::lower::pug::PugSourceMap;

use crate::types::{BlockLocation, SfcTemplateBlock};

pub(super) fn fatal_location(
    errors: &[vize_atelier_core::CompilerError],
    template: &SfcTemplateBlock<'_>,
    authored_source: Option<&str>,
    pug_source_map: Option<&PugSourceMap>,
) -> BlockLocation {
    let Some(pug_source_map) = pug_source_map else {
        return template.loc.clone();
    };
    let Some(source) = authored_source else {
        return template.loc.clone();
    };
    let Some(span) = errors
        .iter()
        .find(|error| !error.is_recoverable())
        .and_then(|error| error.loc.as_ref())
        .map(|location| location.span)
    else {
        return template.loc.clone();
    };
    let span = pug_source_map.to_pug(span);
    block_location(
        source,
        template.loc.start + span.start as usize,
        template.loc.start + span.end as usize,
    )
}

fn block_location(source: &str, start: usize, end: usize) -> BlockLocation {
    fn line_column(source: &str, offset: usize) -> (usize, usize) {
        let target = offset.min(source.len());
        let mut line = 1;
        let mut column = 1;
        for (index, ch) in source.char_indices() {
            if index >= target {
                break;
            }
            if ch == '\n' {
                line += 1;
                column = 1;
            } else {
                column += ch.len_utf8();
            }
        }
        (line, column)
    }

    let start = start.min(source.len());
    let end = end.clamp(start, source.len());
    let (start_line, start_column) = line_column(source, start);
    let (end_line, end_column) = line_column(source, end);
    BlockLocation {
        start,
        end,
        tag_start: start,
        tag_end: end,
        start_line,
        start_column,
        end_line,
        end_column,
    }
}
