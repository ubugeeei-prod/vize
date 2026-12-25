//! The fact-table parser: the oracle `tables.rs` is generated from and
//! checked against (test-only; lints read the generated tables).

use vize_shared_lib::{FxHashMap, String, cstr};

use super::{Attr, Bits, Cond, ElemId, Ns, Row};
use crate::html_content_model::rows::ROWS;

/// One parsed row (the owned form of [`super::Members`]).
#[derive(Debug, Clone, Default)]
pub(in crate::html_content_model) struct Parsed {
    /// Unconditional members.
    pub always: Bits,
    /// Conditional members.
    pub conditional: Vec<(ElemId, Cond)>,
    /// Whether `#text` is a member.
    pub text: bool,
    /// The row's spec anchor.
    pub anchor: &'static str,
}

impl Parsed {
    fn absorb(&mut self, other: &Self) {
        self.always.union(&other.always);
        self.conditional.extend(other.conditional.iter().copied());
        self.text |= other.text;
    }
}

/// A parsed fact table, with the hashed lookups the generated tables replace.
#[derive(Debug)]
pub(in crate::html_content_model) struct ParsedFacts {
    names: Vec<(Ns, &'static str)>,
    ids: FxHashMap<(Ns, &'static str), ElemId>,
    /// Names with ASCII uppercase (SVG camelCase): the only names a
    /// lowercase tag can match without matching exactly.
    cased: Vec<(Ns, &'static str, ElemId)>,
    rows: Vec<Parsed>,
    children: FxHashMap<ElemId, Parsed>,
    /// Returned for a row the table failed to provide.
    empty: Parsed,
}

/// The element universe's width: [`super::Bits`] holds 256 ids.
const UNIVERSE: usize = 256;

/// Upper bound on `children` rows in the committed table.
const CHILDREN_ROWS: usize = 64;

impl ParsedFacts {
    /// Parse a fact table, skipping malformed, unknown or duplicate rows. The
    /// table is committed data, so the unit tests assert that
    /// the internal `parse_reporting` path finds no defect before any lint runs.
    pub(in crate::html_content_model) fn parse(tsv: &'static str) -> Self {
        Self::parse_reporting(tsv, &mut Vec::new())
    }

    /// [`Self::parse`], recording every table defect in `defects`.
    pub(in crate::html_content_model) fn parse_reporting(
        tsv: &'static str,
        defects: &mut Vec<String>,
    ) -> Self {
        // Sized up front: the table loads once per process, cold, and growing
        // these maps rehashes every interned name several times.
        let mut facts = Self {
            names: Vec::with_capacity(UNIVERSE),
            ids: FxHashMap::with_capacity_and_hasher(UNIVERSE, Default::default()),
            cased: Vec::new(),
            rows: vec![Parsed::default(); ROWS.len()],
            children: FxHashMap::with_capacity_and_hasher(CHILDREN_ROWS, Default::default()),
            empty: Parsed::default(),
        };
        let mut seen = [false; ROWS.len()];
        let mut categories: FxHashMap<&'static str, Parsed> =
            FxHashMap::with_capacity_and_hasher(ROWS.len(), Default::default());
        for line in tsv
            .lines()
            .filter(|line| !line.is_empty() && !line.starts_with('#'))
        {
            let mut columns = line.split('\t');
            let (Some(kind), Some(name), Some(anchor), Some(members), None) = (
                columns.next(),
                columns.next(),
                columns.next(),
                columns.next(),
                columns.next(),
            ) else {
                defects.push(cstr!("malformed row `{line}`"));
                continue;
            };
            let mut row = Parsed {
                anchor,
                ..Parsed::default()
            };
            for member in members.split(' ') {
                if let Err(defect) = facts.add_member(&mut row, member, &categories) {
                    defects.push(defect);
                }
            }
            if kind == "children" {
                let Some(id) = facts.intern(Ns::Html, name) else {
                    defects.push(cstr!("element universe overflow at `{name}`"));
                    continue;
                };
                if facts.children.insert(id, row).is_some() {
                    defects.push(cstr!("duplicate children row `{name}`"));
                }
                continue;
            }
            let Some((index, seen)) = ROWS
                .iter()
                .zip(seen.iter_mut())
                .enumerate()
                .find(|(_, ((_, row_kind, row_name), _))| *row_kind == kind && *row_name == name)
                .map(|(index, (_, seen))| (index, seen))
            else {
                defects.push(cstr!("unknown row `{kind} {name}`"));
                continue;
            };
            if std::mem::replace(seen, true) {
                defects.push(cstr!("duplicate row `{kind} {name}`"));
                continue;
            }
            if kind == "category" {
                categories.insert(name, row.clone());
            }
            if let Some(slot) = facts.rows.get_mut(index) {
                *slot = row;
            }
        }
        for ((_, kind, name), seen) in ROWS.iter().zip(seen) {
            if !seen {
                defects.push(cstr!("missing row `{kind} {name}`"));
            }
        }
        facts
    }

    fn add_member(
        &mut self,
        row: &mut Parsed,
        member: &'static str,
        categories: &FxHashMap<&'static str, Parsed>,
    ) -> Result<(), String> {
        if member == "#text" {
            row.text = true;
            return Ok(());
        }
        if let Some(category) = member.strip_prefix('@') {
            let category = categories
                .get(category)
                .ok_or_else(|| cstr!("`@{category}` used before its row"))?;
            row.absorb(category);
            return Ok(());
        }
        let (name, cond) = match member.split_once('?') {
            Some((name, cond)) => (
                name,
                Some(parse_cond(cond).ok_or_else(|| cstr!("unknown condition `{cond}`"))?),
            ),
            None => (member, None),
        };
        let (ns, local) = if let Some(local) = name.strip_prefix("svg:") {
            (Ns::Svg, local)
        } else if let Some(local) = name.strip_prefix("math:") {
            (Ns::MathMl, local)
        } else {
            (Ns::Html, name)
        };
        let id = self
            .intern(ns, local)
            .ok_or_else(|| cstr!("element universe overflow at `{name}`"))?;
        match cond {
            Some(cond) => row.conditional.push((id, cond)),
            None => row.always.insert(id),
        }
        Ok(())
    }

    /// The id of `(ns, local)`, allocating one; `None` once the universe
    /// outgrows the 256-bit set width.
    fn intern(&mut self, ns: Ns, local: &'static str) -> Option<ElemId> {
        if let Some(id) = self.ids.get(&(ns, local)) {
            return Some(*id);
        }
        let id = ElemId::try_from(self.names.len())
            .ok()
            .filter(|id| *id < 256)?;
        self.names.push((ns, local));
        self.ids.insert((ns, local), id);
        if local.bytes().any(|byte| byte.is_ascii_uppercase()) {
            self.cased.push((ns, local, id));
        }
        Some(id)
    }
}

impl ParsedFacts {
    /// The hashed lookup [`super::Facts::id`] replaced: an exact hit, then an
    /// ASCII case-insensitive one.
    pub(in crate::html_content_model) fn id(&self, ns: Ns, tag: &str) -> Option<ElemId> {
        if let Some(id) = self.ids.get(&(ns, tag)) {
            return Some(*id);
        }
        if !tag.bytes().any(|byte| byte.is_ascii_uppercase()) {
            return self
                .cased
                .iter()
                .find(|(name_ns, name, _)| *name_ns == ns && name.eq_ignore_ascii_case(tag))
                .map(|(_, _, id)| *id);
        }
        self.names
            .iter()
            .position(|(name_ns, name)| *name_ns == ns && name.eq_ignore_ascii_case(tag))
            .map(|index| index as ElemId)
    }

    /// A row's members.
    pub(in crate::html_content_model) fn row(&self, row: Row) -> &Parsed {
        self.rows.get(row as usize).unwrap_or(&self.empty)
    }

    /// The content-model row of an HTML element, when the table records one.
    pub(in crate::html_content_model) fn children(&self, id: ElemId) -> Option<&Parsed> {
        self.children.get(&id)
    }

    /// Every element the table names, in id order.
    pub(in crate::html_content_model) fn universe(
        &self,
    ) -> impl Iterator<Item = (ElemId, Ns, &'static str)> + '_ {
        self.names
            .iter()
            .enumerate()
            .map(|(index, (ns, name))| (index as ElemId, *ns, *name))
    }
}

fn parse_cond(text: &str) -> Option<Cond> {
    Some(match text {
        "href" => Cond::Has(Attr::Href),
        "controls" => Cond::Has(Attr::Controls),
        "usemap" => Cond::Has(Attr::Usemap),
        "itemprop" => Cond::Has(Attr::Itemprop),
        "type-hidden" => Cond::Has(Attr::TypeHidden),
        "type-not-hidden" => Cond::Lacks(Attr::TypeHidden),
        "font-presentational" => Cond::Has(Attr::FontPresentational),
        "encoding-html" => Cond::Has(Attr::EncodingHtml),
        "in-map" => Cond::InMap,
        "body-ok" => Cond::BodyOk,
        _ => return None,
    })
}
