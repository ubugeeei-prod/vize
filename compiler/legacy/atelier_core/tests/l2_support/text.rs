//! The text projection (P2-9 series 4): the merged text-unit surface
//! DOM codegen compiles — one unit per `createTextVNode` boundary, each
//! a sequence of static/dynamic parts.
//!
//! # The unit rule, lane-neutral
//!
//! The legacy lane condenses whitespace at parse and groups consecutive
//! text/interpolation children at codegen
//! (`compiler/legacy/atelier_core/src/codegen/children.rs`); L2 does both
//! at lowering (`next/l1_to_l2/src/lower/text.rs`), so its
//! remaining text-family ops *are* the units. The projections read each
//! lane's own tree — legacy runs re-grouped exactly as codegen groups
//! them ([`super::text_old`]), L2 ops one-to-one — and compare the
//! parts exactly: kind, then text (the legacy condensed content against
//! the L2 condensed content; the trimmed expression on both sides).
//!
//! # Counted classes, never silence
//!
//! - `vpre_templates` — **retired**, and kept at zero as the proof. It
//!   counted templates skipped because L2 lowered a `v-pre` subtree as
//!   ordinary content (`defer.v-pre`, the recorded P2-8 deferral) while
//!   the legacy parser froze it. The installment that owed `v-pre` an L2
//!   story has landed: the lowering now freezes the subtree the way Vue
//!   does, no `defer.v-pre` record is written, and these templates are
//!   compared like any other. A non-zero count here means the deferral
//!   came back.
//! - `entity_templates` — the legacy parser decodes entities in text
//!   and interpolation content; L1 v1 deliberately does not (the
//!   recorded deviation). A template whose L2 parts carry
//!   entity-shaped text skips as a counted class instead of averaging.
//! - `rawtext_excluded` — rawtext content (`script`/`style`/… — the
//!   `lower::text` exemption list) is another language's text; both
//!   projections exclude those subtrees, and the L2 side counts the
//!   ops it skipped so the blind spot has a number.
//! - `parts_compound` — a legacy interpolation whose content is a
//!   compound rebuild has no single source text; counted, not
//!   compared (never seen under default options).
//! - `parts_filter` — a lone interpolation whose legacy text is the
//!   authored pipe (`msg | cap`) and whose L2 text is the legalize wrap
//!   (`_filter_cap(msg)`). The comparator's legacy transform does not
//!   run `process_expression` (`prefix_identifiers` off), so it reports
//!   the pre-legalize spelling; L2 `legacy-sugar` always wraps. They
//!   agree when wrap(authored) equals the L2 text — one side was
//!   reading the earlier stage. Mixed runs that absorbed a pipe into a
//!   compound opaque are included once the legacy filter pass refreshes
//!   their dynamic text side-table entries.

use vize_ir_l2::expr::VueFilterExpr;
use vize_shared_lib::{Allocator, Span, String};

/// The comparator's text accounting, part of [`super::Counters`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TextCounters {
    /// Units compared (both lanes agreed on count and shape).
    pub units: u64,
    /// Static parts whose text compared equal.
    pub parts_static: u64,
    /// Dynamic parts whose expression text compared equal.
    pub parts_dynamic: u64,
    /// L2 units backed by a merged `opaque(compound)` op.
    pub compound_units: u64,
    /// Templates skipped: the legacy parse handles `v-pre`, L2 defers it.
    pub vpre_templates: u64,
    /// Templates skipped: entity-shaped text under the L1 no-decoding
    /// scope.
    pub entity_templates: u64,
    /// L2 text-family ops inside rawtext content, excluded on both
    /// sides.
    pub rawtext_excluded: u64,
    /// Legacy compound interpolation content: counted, not compared.
    pub parts_compound: u64,
    /// Dynamic parts that agreed after legalize-normalization: the
    /// legacy authored pipe wrap-equals the L2 `_filter_*` text.
    pub parts_filter: u64,
}

/// One part of a unit. `text: None` is the legacy compound-rebuild
/// escape (no single source text).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TPart {
    pub dynamic: bool,
    pub text: Option<String>,
}

/// One text unit — one `createTextVNode` boundary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TUnit {
    pub parts: Vec<TPart>,
    /// L2 side: the unit is a merged compound op.
    pub compound: bool,
}

/// Entity-shaped text under the L1 no-decoding scope: `&` followed by
/// an alphanumeric or `#` (`&amp;` `&#65;` — never `a && b`). Shared
/// with the surface projection (series 5), which applies it to
/// attribute and directive values.
pub fn entity_bearing(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.iter().enumerate().any(|(index, byte)| {
        *byte == b'&'
            && bytes
                .get(index + 1)
                .is_some_and(|next| next.is_ascii_alphanumeric() || *next == b'#')
    })
}

/// Compare the two lanes' unit lists for one template.
///
/// # Panics
///
/// Panics on any divergence inside the compared domain (TS-25).
pub fn check(name: &str, source: &str, old: &[TUnit], s2: &[TUnit], counters: &mut TextCounters) {
    // The entity class is a template-level predicate on the L2 parts
    // (where the authored `&` survives), decided before any comparison.
    let has_entities = s2.iter().any(|unit| {
        unit.parts
            .iter()
            .any(|part| part.text.as_deref().is_some_and(entity_bearing))
    });
    if has_entities {
        counters.entity_templates += 1;
        return;
    }

    macro_rules! diverged {
        ($($why:tt)+) => {
            panic!(
                "TS-25 text divergence [{}]: {}\ntemplate:\n{}\nlegacy units: {:#?}\ns2 units: {:#?}",
                name, format_args!($($why)+), source, old, s2
            )
        };
    }

    if old.len() != s2.len() {
        diverged!("unit count {} vs {}", old.len(), s2.len());
    }
    for (index, (old_unit, l2_unit)) in old.iter().zip(s2).enumerate() {
        if old_unit.parts.len() != l2_unit.parts.len() {
            diverged!(
                "unit {index} part count {} vs {}",
                old_unit.parts.len(),
                l2_unit.parts.len()
            );
        }
        for (old_part, l2_part) in old_unit.parts.iter().zip(&l2_unit.parts) {
            if old_part.dynamic != l2_part.dynamic {
                diverged!("unit {index} part kind {old_part:?} vs {l2_part:?}");
            }
            match (&old_part.text, &l2_part.text) {
                (None, Some(_)) => counters.parts_compound += 1,
                (Some(old_text), Some(l2_text)) if old_text == l2_text => {
                    if old_part.dynamic {
                        counters.parts_dynamic += 1;
                    } else {
                        counters.parts_static += 1;
                    }
                }
                (Some(old_text), Some(l2_text))
                    if old_part.dynamic
                        && legalized_filter(old_text).as_deref() == Some(l2_text.as_str()) =>
                {
                    counters.parts_dynamic += 1;
                    counters.parts_filter += 1;
                }
                _ => diverged!("unit {index} part text {old_part:?} vs {l2_part:?}"),
            }
        }
        if l2_unit.compound {
            counters.compound_units += 1;
        }
        counters.units += 1;
    }
}

/// Replay of `vize_ir_l1_to_l2::pass::legacy::filter` wrap: `a | f` →
/// `_filter_f(a)`, `a | f(b)` → `_filter_f(a,b)`. Admission is
/// [`VueFilterExpr::parse_in`] — the same splitter L2 lowering uses.
fn legalized_filter(authored: &str) -> Option<String> {
    let allocator = Allocator::new();
    let len = u32::try_from(authored.len()).ok()?;
    let filter = VueFilterExpr::parse_in(&allocator, authored, Span::new(0, len))?;
    let mut out = String::from(filter.base.source());
    for app in &filter.filters {
        out = wrap_one(out.as_str(), app.name, app.args);
    }
    Some(out)
}

fn wrap_one(exp: &str, name: &str, args: Option<&str>) -> String {
    let id = filter_id(name);
    match args {
        None | Some("") => {
            let mut out = String::with_capacity(id.len() + exp.len() + 2);
            out.push_str(id.as_str());
            out.push('(');
            out.push_str(exp);
            out.push(')');
            out
        }
        Some(args) => {
            let mut out = String::with_capacity(id.len() + exp.len() + args.len() + 3);
            out.push_str(id.as_str());
            out.push('(');
            out.push_str(exp);
            out.push(',');
            out.push_str(args);
            out.push(')');
            out
        }
    }
}

fn filter_id(name: &str) -> String {
    let mut id = String::with_capacity(8 + name.len());
    id.push_str("_filter_");
    for c in name.chars() {
        id.push(if c == '-' { '_' } else { c });
    }
    id
}
