//! Additive source-factory result; historical output/tuple fields stay exact.

use super::RuntimeAliases;
use crate::source::{self, LowerParts};
use crate::syntax::{PlainRoots, RootProjection};
use crate::{JsxLang, LowerOutput, LoweringOptions};
use vize_l0::Allocator;

pub(crate) struct AliasLowerOutput<'a> {
    pub(crate) output: LowerOutput<'a>,
    pub(crate) custom_element_spans: Vec<(u32, u32)>,
    pub(crate) aliases: RuntimeAliases,
}

/// Request naming facts only when produced roots actually use canonical VDOM.
/// No source scan, new parse, whole-scope copy or ordinary public API change.
pub(crate) fn lower_source_with_alias_candidates<'a>(
    bump: &'a Allocator,
    allocator: &oxc_allocator::Allocator,
    source: &'a str,
    lang: JsxLang,
    options: LoweringOptions<'_>,
    candidates: &[(&str, &str)],
) -> AliasLowerOutput<'a> {
    let default_mode = options.default_mode;
    let (parts, aliases) = source::lower_parts_observing::<PlainRoots, _>(
        bump,
        allocator,
        source,
        lang,
        options,
        |roots, scoping| {
            if candidates.is_empty()
                || !roots
                    .iter()
                    .any(|root| PlainRoots::uses_canonical_vdom(root, default_mode))
            {
                return RuntimeAliases::default();
            }
            scoping.map_or_else(RuntimeAliases::default, |scoping| {
                RuntimeAliases::allocate(scoping, candidates)
            })
        },
    );
    from_parts(parts, aliases)
}

fn from_parts<'a>(
    parts: LowerParts<'a, PlainRoots>,
    aliases: RuntimeAliases,
) -> AliasLowerOutput<'a> {
    AliasLowerOutput {
        output: LowerOutput {
            roots: parts.roots,
            analysis: parts.analysis,
            diagnostics: parts.diagnostics,
        },
        custom_element_spans: parts.custom_element_spans,
        aliases,
    }
}
