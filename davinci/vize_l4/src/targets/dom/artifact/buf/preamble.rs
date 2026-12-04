//! The helper preamble: the function-mode destructure or the module-mode
//! import, then the hoist block.

use vize_l0::{String, ToCompactString};

use super::super::helper::{Helper, RuntimeHelpers};
use super::super::options::{DomEmitMode, DomEmitOptions};
use super::Buf;

pub(in crate::targets::dom::artifact) struct FinishedBuf {
    pub(in crate::targets::dom::artifact) preamble: String,
    pub(in crate::targets::dom::artifact) imports_len: usize,
    pub(in crate::targets::dom::artifact) code: String,
    pub(in crate::targets::dom::artifact) helpers: RuntimeHelpers,
}

impl Buf {
    /// Preamble, helpers in import-rank order — the function-mode
    /// destructure or the module-mode import, per `options.mode` — then
    /// any root static-props hoist (the shipped codegen appends hoists to
    /// the helper preamble in both modes).
    #[cfg(test)]
    pub(in crate::targets::dom::artifact) fn preamble(
        &self,
        options: &DomEmitOptions<'_>,
    ) -> String {
        preamble(&self.ordered_helpers(), &self.hoists, options).0
    }

    pub(in crate::targets::dom::artifact) fn finish(
        self,
        options: &DomEmitOptions<'_>,
    ) -> FinishedBuf {
        let listed = self.ordered_helpers();
        let helpers = self.helpers();
        let Self {
            code,
            hoists,
            preferred,
            preferred_visits,
            used_order,
            ..
        } = self;
        drop(preferred);
        drop(preferred_visits);
        drop(used_order);
        let (preamble, imports_len) = preamble(&listed, &hoists, options);
        FinishedBuf {
            preamble,
            imports_len,
            code: code.into_compact(),
            helpers,
        }
    }
}

fn preamble(listed: &[Helper], hoists: &[String], options: &DomEmitOptions<'_>) -> (String, usize) {
    if listed.is_empty() {
        return (String::default(), 0);
    }
    let mut preamble = String::with_capacity(preamble_capacity(listed, hoists, options));
    match options.mode {
        DomEmitMode::Function => {
            preamble.push_str("const { ");
            for (i, helper) in listed.iter().enumerate() {
                if i > 0 {
                    preamble.push_str(", ");
                }
                preamble.push_str(helper.name());
                preamble.push_str(": ");
                preamble.push_str(helper.alias());
            }
            preamble.push_str(" } = ");
            preamble.push_str(options.runtime_global_name);
            preamble.push('\n');
        }
        DomEmitMode::Module => {
            preamble.push_str("import { ");
            for (i, helper) in listed.iter().enumerate() {
                if i > 0 {
                    preamble.push_str(", ");
                }
                preamble.push_str(helper.name());
                preamble.push_str(" as ");
                preamble.push_str(helper.alias());
            }
            preamble.push_str(" } from ");
            vize_l0::js_string::push_js_string_literal(&mut preamble, options.runtime_module_name);
            preamble.push('\n');
        }
    }
    let imports_len = preamble.len();
    if !hoists.is_empty() {
        preamble.push('\n');
        for (i, rhs) in hoists.iter().enumerate() {
            preamble.push_str("const _hoisted_");
            preamble.push_str((i + 1).to_compact_string().as_str());
            preamble.push_str(" = ");
            preamble.push_str(rhs.as_str());
            preamble.push('\n');
        }
    }
    (preamble, imports_len)
}

fn preamble_capacity(listed: &[Helper], hoists: &[String], options: &DomEmitOptions<'_>) -> usize {
    let mut capacity = match options.mode {
        DomEmitMode::Function => "const { "
            .len()
            .saturating_add(" } = ".len())
            .saturating_add(options.runtime_global_name.len())
            .saturating_add(1),
        DomEmitMode::Module => "import { "
            .len()
            .saturating_add(" } from ".len())
            .saturating_add(quoted_len(options.runtime_module_name))
            .saturating_add(1),
    };
    let join = match options.mode {
        DomEmitMode::Function => ": ",
        DomEmitMode::Module => " as ",
    };
    for (index, helper) in listed.iter().enumerate() {
        capacity = capacity
            .saturating_add(if index == 0 { 0 } else { 2 })
            .saturating_add(helper.name().len())
            .saturating_add(join.len())
            .saturating_add(helper.alias().len());
    }
    if !hoists.is_empty() {
        capacity = capacity.saturating_add(1);
        for (index, rhs) in hoists.iter().enumerate() {
            capacity = capacity
                .saturating_add("const _hoisted_".len())
                .saturating_add((index + 1).ilog10() as usize + 1)
                .saturating_add(" = ".len())
                .saturating_add(rhs.len())
                .saturating_add(1);
        }
    }
    capacity
}

fn quoted_len(value: &str) -> usize {
    value.bytes().fold(2usize, |length, byte| {
        length.saturating_add(match byte {
            b'"' | b'\\' | b'\n' | b'\r' | b'\t' | 8 | 12 => 2,
            0..=31 => 6,
            _ => 1,
        })
    })
}
