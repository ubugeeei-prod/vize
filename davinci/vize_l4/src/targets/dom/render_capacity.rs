//! Capacity for the existing 64-bit ordinary CompactString render assembly.

use vize_l0::String;

use crate::targets::dom::artifact::DomEmitSections;

pub(crate) fn reserve(render: &mut String, code: &str, sections: &DomEmitSections) {
    let assets = code
        .get(sections.assets_start..sections.assets_end)
        .unwrap_or_default()
        .len();
    let returned = code
        .get(sections.return_expr_start..sections.return_expr_end)
        .unwrap_or_default()
        .len();
    if let Some(additional) = assets
        .checked_add(returned)
        .and_then(|len| len.checked_add("\n  return ".len()))
        .and_then(|len| len.checked_add("\n}".len()))
        .filter(|additional| render.len().checked_add(*additional).is_some())
    {
        render.reserve(additional);
    }
}
