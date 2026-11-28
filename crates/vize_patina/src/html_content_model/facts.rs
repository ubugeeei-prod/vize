//! The committed WHATWG fact table (`whatwg.tsv`), compiled into static data.
//!
//! The table is the single source of truth: this module owns no element
//! lists of its own. Every row the checker consults is named by a [`Row`]
//! variant, and the crate's unit tests fail if the table has a row the
//! checker does not know, lacks one it needs, or repeats one — so data and
//! checker cannot drift silently.
//!
//! `tables.rs` is the table compiled ahead of time, so the first lint parses
//! and allocates nothing. The test-only loader (`load.rs`) still parses the
//! TSV: `render.rs` regenerates `tables.rs` from it and fails when the
//! committed file is stale, and checks every lookup below against it.

pub use super::rows::Row;
use super::tri::Tri;

#[cfg(test)]
pub(super) mod load;
#[cfg(test)]
mod render;
#[rustfmt::skip]
mod tables;

/// The committed fact table.
pub const WHATWG_TSV: &str = include_str!("whatwg.tsv");

/// Element namespace.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Ns {
    /// HTML namespace.
    Html,
    /// SVG namespace.
    Svg,
    /// MathML namespace.
    MathMl,
}

/// Index of an element in the fact table's universe.
pub type ElemId = u16;

/// Attribute predicates the table's conditional members reference.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Attr {
    /// `href`.
    Href,
    /// `controls`.
    Controls,
    /// `usemap`.
    Usemap,
    /// `itemprop`.
    Itemprop,
    /// `tabindex`.
    Tabindex,
    /// `type` in the Hidden state (ASCII case-insensitive `hidden`).
    TypeHidden,
    /// `color`, `face` or `size` (the `<font>` foreign-content breakout).
    FontPresentational,
    /// `encoding` of `text/html` or `application/xhtml+xml`.
    EncodingHtml,
}

/// A conditional membership predicate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cond {
    /// The attribute is present.
    Has(Attr),
    /// The attribute is absent (`input?type-not-hidden`).
    Lacks(Attr),
    /// The element has a `map` ancestor.
    InMap,
    /// `link` is allowed in the body: decided by `rel` keyword semantics the
    /// checker does not model, so always unknown.
    BodyOk,
}

/// A bitset over [`ElemId`]s.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Bits([u64; 4]);

impl Bits {
    #[cfg(test)]
    fn insert(&mut self, id: ElemId) {
        if let Some(word) = self.0.get_mut(usize::from(id / 64)) {
            *word |= 1 << (id % 64);
        }
    }

    /// Whether `id` is a member.
    pub fn has(&self, id: ElemId) -> bool {
        self.0
            .get(usize::from(id / 64))
            .is_some_and(|word| word & (1 << (id % 64)) != 0)
    }

    #[cfg(test)]
    fn union(&mut self, other: &Self) {
        for (left, right) in self.0.iter_mut().zip(other.0) {
            *left |= right;
        }
    }
}

/// One row: unconditional members, conditional members, and whether
/// non-whitespace text is a member.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Members {
    /// Unconditional members.
    pub always: Bits,
    /// Conditional members.
    pub conditional: &'static [(ElemId, Cond)],
    /// Whether `#text` is a member.
    pub text: bool,
    /// The row's spec anchor.
    pub anchor: &'static str,
}

impl Members {
    /// The membership condition for `id`: `None` when never a member.
    pub fn condition(&self, id: ElemId) -> Option<Option<Cond>> {
        if self.always.has(id) {
            return Some(None);
        }
        self.conditional
            .iter()
            .find(|(member, _)| *member == id)
            .map(|(_, cond)| Some(*cond))
    }
}

/// The fact table: a handle on the static data in `tables.rs`.
#[derive(Debug)]
pub struct Facts {
    _static: (),
}

static FACTS: Facts = Facts { _static: () };

/// Returned for a row the table does not provide (the tests prove none).
static EMPTY: Members = Members {
    always: Bits([0; 4]),
    conditional: &[],
    text: false,
    anchor: "",
};

/// The process-wide fact table.
pub fn facts() -> &'static Facts {
    &FACTS
}

impl Facts {
    /// Look up an element. HTML and MathML names are matched ASCII
    /// case-insensitively (the tokenizer lowercases tag names); SVG names are
    /// matched after the §13.2.6.5 case adjustment, which is also
    /// case-insensitive for every SVG name the table lists.
    pub fn id(&self, ns: Ns, tag: &str) -> Option<ElemId> {
        let [html, svg, math] = ids(tag);
        match ns {
            Ns::Html => html,
            Ns::Svg => svg,
            Ns::MathMl => math,
        }
    }

    /// The `(namespace, local name)` of an element id.
    pub fn name(&self, id: ElemId) -> (Ns, &'static str) {
        // Ids only come from the table; an unknown one names nothing.
        tables::NAMES
            .get(usize::from(id))
            .copied()
            .unwrap_or((Ns::Html, ""))
    }

    /// A row's members.
    pub fn row(&self, row: Row) -> &'static Members {
        tables::ROWS.get(row as usize).unwrap_or(&EMPTY)
    }

    /// Unconditional membership of `id` in `row` (`None` ids are ordinary
    /// elements the table does not list: never a member).
    pub fn is(&self, row: Row, id: Option<ElemId>) -> bool {
        id.is_some_and(|id| self.row(row).always.has(id))
    }

    /// The content-model row of an HTML element, when the table records one.
    pub fn children(&self, id: ElemId) -> Option<&'static Members> {
        let slot = tables::CHILD_SLOTS.get(usize::from(id))?;
        tables::CHILDREN.get(usize::from(*slot))
    }

    /// Every element the table names.
    pub fn universe(&self) -> impl Iterator<Item = (ElemId, Ns, &'static str)> {
        tables::NAMES
            .iter()
            .enumerate()
            .map(|(index, (ns, name))| (index as ElemId, *ns, *name))
    }
}

/// [`Facts::id`] in all three namespaces (`[Html, Svg, MathMl]`) with one
/// lookup. No two names of one namespace lowercase alike (`render.rs` refuses
/// such a table), so a tag matches, exactly or ASCII case-insensitively,
/// exactly the names its lowercase spelling keys.
#[inline]
pub(super) fn ids(tag: &str) -> [Option<ElemId>; 3] {
    let bytes = tag.as_bytes();
    if !bytes.iter().any(u8::is_ascii_uppercase) {
        return tables::lower_ids(bytes);
    }
    let mut buffer = [0_u8; tables::LONGEST_NAME];
    let Some(lower) = buffer.get_mut(..bytes.len()) else {
        return [None; 3];
    };
    lower.copy_from_slice(bytes);
    lower.make_ascii_lowercase();
    tables::lower_ids(lower)
}

/// Evaluate a membership condition for an element with the given attribute
/// facts; structural conditions are supplied by the caller.
pub fn eval_attr_cond(cond: Cond, attr: impl Fn(Attr) -> Tri) -> Option<Tri> {
    match cond {
        Cond::Has(name) => Some(attr(name)),
        Cond::Lacks(name) => Some(attr(name).not()),
        Cond::BodyOk => Some(Tri::Maybe),
        Cond::InMap => None,
    }
}
