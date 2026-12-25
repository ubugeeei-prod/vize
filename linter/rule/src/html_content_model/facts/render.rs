//! Generates `tables.rs` from the parsed `whatwg.tsv`, and checks the
//! committed tables against the parser over every row, element and tag.
//!
//! Regenerate after editing the TSV:
//! `VIZE_BLESS_CONTENT_MODEL_TABLES=1 cargo test -p vize_linter_rule --lib html_content_model::facts`.

#![expect(
    clippy::disallowed_types,
    clippy::disallowed_macros,
    reason = "test-only generator: formats Rust source and panics on stale tables"
)]

use std::collections::BTreeMap;
use std::fmt::Write as _;

use super::load::{Parsed, ParsedFacts};
use super::{Attr, Bits, Cond, ElemId, Members, Ns, WHATWG_TSV, facts, ids};
use crate::html_content_model::rows::ROWS;

const NAMESPACES: [Ns; 3] = [Ns::Html, Ns::Svg, Ns::MathMl];

const TABLES_PATH: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/src/html_content_model/facts/tables.rs"
);

/// Every table name, ASCII-lowercased, to [`ParsedFacts::id`] of that
/// lowercase tag in each namespace, in one pass over the universe.
///
/// A lowercase tag only matches names that lowercase to it, so each slot is
/// decided among the names sharing its key, with the parser's precedence: the
/// name equal to the key (an exact hit) wins, and otherwise the first
/// uppercase-bearing name in id order.
fn by_tag(table: &ParsedFacts) -> BTreeMap<String, [Option<ElemId>; 3]> {
    let mut map: BTreeMap<String, [Option<ElemId>; 3]> = BTreeMap::new();
    for (id, ns, name) in table.universe() {
        let exact = !name.bytes().any(|byte| byte.is_ascii_uppercase());
        let [html, svg, math] = map.entry(name.to_ascii_lowercase()).or_default();
        let slot = match ns {
            Ns::Html => html,
            Ns::Svg => svg,
            Ns::MathMl => math,
        };
        if exact || slot.is_none() {
            *slot = Some(id);
        }
    }
    map
}

fn ns_src(ns: Ns) -> &'static str {
    match ns {
        Ns::Html => "Ns::Html",
        Ns::Svg => "Ns::Svg",
        Ns::MathMl => "Ns::MathMl",
    }
}

fn attr_src(attr: Attr) -> &'static str {
    match attr {
        Attr::Href => "Attr::Href",
        Attr::Controls => "Attr::Controls",
        Attr::Usemap => "Attr::Usemap",
        Attr::Itemprop => "Attr::Itemprop",
        Attr::Tabindex => "Attr::Tabindex",
        Attr::TypeHidden => "Attr::TypeHidden",
        Attr::FontPresentational => "Attr::FontPresentational",
        Attr::EncodingHtml => "Attr::EncodingHtml",
    }
}

fn cond_src(cond: Cond) -> String {
    match cond {
        Cond::Has(attr) => format!("Cond::Has({})", attr_src(attr)),
        Cond::Lacks(attr) => format!("Cond::Lacks({})", attr_src(attr)),
        Cond::InMap => "Cond::InMap".to_string(),
        Cond::BodyOk => "Cond::BodyOk".to_string(),
    }
}

fn id_src(id: Option<ElemId>) -> String {
    id.map_or_else(|| "None".to_string(), |id| format!("Some({id})"))
}

fn members_src(row: &Parsed) -> String {
    let Bits(words) = row.always;
    let words: Vec<String> = words.iter().map(|word| format!("{word:#018x}")).collect();
    let conditional: Vec<String> = row
        .conditional
        .iter()
        .map(|(id, cond)| format!("({id}, {})", cond_src(*cond)))
        .collect();
    format!(
        "Members {{ always: Bits([{}]), conditional: &[{}], text: {}, anchor: {:?} }},",
        words.join(", "),
        conditional.join(", "),
        row.text,
        row.anchor
    )
}

/// `tables.rs` for `table`. Panics on a table the static lookup cannot
/// represent: two names of one namespace that lowercase alike.
fn render(table: &ParsedFacts) -> String {
    let names: Vec<(ElemId, Ns, &str)> = table.universe().collect();
    let lowered = by_tag(table);
    let mut keyed = BTreeMap::new();
    for (_, ns, name) in &names {
        let key = (ns_src(*ns), name.to_ascii_lowercase());
        assert!(keyed.insert(key, *name).is_none(), "`{name}` collides");
    }
    let longest = names
        .iter()
        .map(|(_, _, name)| name.len())
        .max()
        .unwrap_or(0);
    let children: Vec<(ElemId, &Parsed)> = names
        .iter()
        .filter_map(|(id, _, _)| table.children(*id).map(|row| (*id, row)))
        .collect();
    assert!(
        children.len() < usize::from(u8::MAX),
        "children slots overflow"
    );

    let mut out = String::new();
    out.push_str(
        "// Generated from whatwg.tsv by html_content_model/facts/render.rs; do not edit.\n\
         // Regenerate: VIZE_BLESS_CONTENT_MODEL_TABLES=1 cargo test -p vize_linter_rule --lib html_content_model::facts\n\
         use super::{Attr, Bits, Cond, ElemId, Members, Ns};\n\n",
    );
    let _ = writeln!(out, "/// The longest table name, in bytes.");
    let _ = writeln!(out, "pub(super) const LONGEST_NAME: usize = {longest};\n");

    let _ = writeln!(out, "/// Every element, by id.");
    let _ = writeln!(
        out,
        "pub(super) static NAMES: [(Ns, &str); {}] = [",
        names.len()
    );
    for chunk in names.chunks(4) {
        let line: Vec<String> = chunk
            .iter()
            .map(|(_, ns, name)| format!("({}, {name:?}),", ns_src(*ns)))
            .collect();
        let _ = writeln!(out, "    {}", line.join(" "));
    }
    out.push_str("];\n\n");

    let _ = writeln!(out, "/// Every checker row, by [`super::Row`].");
    let _ = writeln!(out, "pub(super) static ROWS: [Members; {}] = [", ROWS.len());
    for (row, kind, name) in ROWS {
        let _ = writeln!(out, "    // {kind} {name}");
        let _ = writeln!(out, "    {}", members_src(table.row(row)));
    }
    out.push_str("];\n\n");

    let _ = writeln!(
        out,
        "/// Each element's index into [`CHILDREN`]; `u8::MAX` when it has none."
    );
    let _ = writeln!(
        out,
        "pub(super) static CHILD_SLOTS: [u8; {}] = [",
        names.len()
    );
    let slots: Vec<String> = names
        .iter()
        .map(|(id, _, _)| {
            children
                .iter()
                .position(|(child, _)| child == id)
                .map_or_else(|| "255".to_string(), |slot| slot.to_string())
        })
        .collect();
    for chunk in slots.chunks(16) {
        let _ = writeln!(out, "    {},", chunk.join(", "));
    }
    out.push_str("];\n\n");

    let _ = writeln!(out, "/// The `children` rows, in element id order.");
    let _ = writeln!(
        out,
        "pub(super) static CHILDREN: [Members; {}] = [",
        children.len()
    );
    for (id, row) in &children {
        let _ = writeln!(out, "    // children {}", names_at(&names, *id));
        let _ = writeln!(out, "    {}", members_src(row));
    }
    out.push_str("];\n\n");

    out.push_str(
        "/// The ids of a lowercase tag in `[Html, Svg, MathMl]`.\n\
         #[inline(never)]\n\
         pub(super) fn lower_ids(tag: &[u8]) -> [Option<ElemId>; 3] {\n    \
         match tag {\n",
    );
    for (key, ids) in &lowered {
        let ids: Vec<String> = ids.iter().map(|id| id_src(*id)).collect();
        let _ = writeln!(out, "        b{key:?} => [{}],", ids.join(", "));
    }
    out.push_str("        _ => [None; 3],\n    }\n}\n");
    out
}

fn names_at(names: &[(ElemId, Ns, &str)], id: ElemId) -> String {
    names
        .iter()
        .find(|(name_id, _, _)| *name_id == id)
        .map_or_else(String::new, |(_, _, name)| (*name).to_string())
}

fn same(members: &Members, parsed: &Parsed) -> bool {
    members.always == parsed.always
        && members.conditional == parsed.conditional.as_slice()
        && members.text == parsed.text
        && members.anchor == parsed.anchor
}

#[test]
fn tables_are_generated_from_whatwg_tsv() {
    let rendered = render(&ParsedFacts::parse(WHATWG_TSV));
    if std::env::var_os("VIZE_BLESS_CONTENT_MODEL_TABLES").is_some() {
        std::fs::write(TABLES_PATH, &rendered).expect("write tables.rs");
    }
    let committed = std::fs::read_to_string(TABLES_PATH).expect("read tables.rs");
    assert_eq!(
        committed, rendered,
        "tables.rs is stale: rerun with VIZE_BLESS_CONTENT_MODEL_TABLES=1"
    );
}

#[test]
fn static_rows_and_children_match_the_parser() {
    let parsed = ParsedFacts::parse(WHATWG_TSV);
    let names: Vec<_> = facts().universe().collect();
    let parsed_names: Vec<_> = parsed.universe().collect();
    assert_eq!(names, parsed_names);
    for (row, _, _) in ROWS {
        assert!(same(facts().row(row), parsed.row(row)), "{row:?}");
    }
    for (id, ns, name) in parsed.universe() {
        assert_eq!(facts().name(id), (ns, name));
        match (facts().children(id), parsed.children(id)) {
            (Some(members), Some(parsed)) => assert!(same(members, parsed), "{name}"),
            (None, None) => {}
            (members, parsed) => panic!("{name}: {members:?} vs {parsed:?}"),
        }
    }
    let past = ElemId::try_from(names.len()).expect("universe fits ElemId");
    assert_eq!(facts().name(past), (Ns::Html, ""));
    assert_eq!(facts().children(past), None);
}

#[test]
fn static_lookup_matches_the_parser_for_every_tag() {
    let parsed = ParsedFacts::parse(WHATWG_TSV);
    let mut probes: Vec<String> = Vec::new();
    for (_, _, name) in parsed.universe() {
        let mut capitalized = name.to_string();
        if let Some(first) = capitalized.get_mut(..1) {
            first.make_ascii_uppercase();
        }
        probes.extend([
            name.to_string(),
            name.to_ascii_lowercase(),
            name.to_ascii_uppercase(),
            capitalized,
            format!("{name}x"),
            format!("x{name}"),
        ]);
        probes.push(name.get(..name.len() - 1).unwrap_or_default().to_string());
    }
    probes.extend(
        [
            "foreignobject",
            "FOREIGNOBJECT",
            "Div",
            "my-card",
            "MyCard",
            "x",
            "",
            "é",
            "DIVé",
            "feComponentTransferX",
            "FECOMPONENTTRANSFERXX",
        ]
        .map(str::to_string),
    );
    for probe in &probes {
        let expected = NAMESPACES.map(|ns| parsed.id(ns, probe));
        assert_eq!(ids(probe), expected, "{probe:?}");
        assert_eq!(
            NAMESPACES.map(|ns| facts().id(ns, probe)),
            expected,
            "{probe:?}"
        );
    }
}

/// Names that collide after lowercasing, which the committed table does
/// not have: an exact name beats an earlier or later cased one, the first
/// cased name beats later ones, and namespaces never mix.
#[test]
fn one_pass_build_keeps_lookup_precedence() {
    let table = ParsedFacts::parse(
        "set\tspecial\tx\tsvg:fooBar svg:foobar svg:FOObar math:Mx math:mX svg:mx b math:q math:Q \
         svg:Zed svg:zED svg:zed math:Zed\n",
    );
    let map = by_tag(&table);
    let keys: Vec<&str> = map.keys().map(String::as_str).collect();
    assert_eq!(keys, ["b", "foobar", "mx", "q", "zed"]);
    for (key, ids) in &map {
        assert_eq!(*ids, NAMESPACES.map(|ns| table.id(ns, key)), "{key:?}");
    }
    let id = |ns, name| {
        table
            .universe()
            .find(|(_, name_ns, table_name)| *name_ns == ns && *table_name == name)
            .map(|(id, _, _)| id)
    };
    let get = |key: &str| map.get(key).copied();
    assert_eq!(get("foobar"), Some([None, id(Ns::Svg, "foobar"), None]));
    assert_eq!(
        get("mx"),
        Some([None, id(Ns::Svg, "mx"), id(Ns::MathMl, "Mx")])
    );
    assert_eq!(
        get("zed"),
        Some([None, id(Ns::Svg, "zed"), id(Ns::MathMl, "Zed")])
    );
    assert_eq!(get("q"), Some([None, None, id(Ns::MathMl, "q")]));
    assert_eq!(get("b"), Some([id(Ns::Html, "b"), None, None]));
}
