//! Exact sizing of the existing 64-bit CompactString preamble chunks.

use vize_l0::String;

use crate::targets::dom::artifact::{
    helper::Helper,
    options::{DomEmitMode, DomEmitOptions},
};

pub(super) fn preamble(
    listed: &[Helper],
    hoists: &[String],
    options: &DomEmitOptions<'_>,
) -> Option<usize> {
    if listed.is_empty() {
        return Some(0);
    }
    let (head, separator, tail) = match options.mode {
        DomEmitMode::Function => ("const { ", ": ", " } = "),
        DomEmitMode::Module => ("import { ", " as ", " } from "),
    };
    let mut len = head.len();
    for (index, helper) in listed.iter().enumerate() {
        if index > 0 {
            len = len.checked_add(", ".len())?;
        }
        len = len
            .checked_add(helper.name().len())?
            .checked_add(separator.len())?
            .checked_add(helper.alias().len())?;
    }
    len = len.checked_add(tail.len())?;
    let runtime = match options.mode {
        DomEmitMode::Function => options.runtime_global_name.len(),
        DomEmitMode::Module => quoted_len(options.runtime_module_name)?,
    };
    len = len.checked_add(runtime)?.checked_add("\n".len())?;
    if !hoists.is_empty() {
        len = len.checked_add("\n".len())?;
    }
    for (index, rhs) in hoists.iter().enumerate() {
        len = len
            .checked_add("const _hoisted_".len())?
            .checked_add(decimal_len(index.checked_add(1)?))?
            .checked_add(" = ".len())?
            .checked_add(rhs.len())?
            .checked_add("\n".len())?;
    }
    Some(len)
}

fn quoted_len(value: &str) -> Option<usize> {
    value.chars().try_fold(2usize, |len, character| {
        let extra = match character {
            '"' | '\\' | '\n' | '\r' | '\t' | '\u{08}' | '\u{0c}' => 2,
            '\u{00}'..='\u{1f}' => 6,
            _ => character.len_utf8(),
        };
        len.checked_add(extra)
    })
}

fn decimal_len(mut ordinal: usize) -> usize {
    let mut len = 1;
    while ordinal >= 10 {
        ordinal /= 10;
        len += 1;
    }
    len
}
