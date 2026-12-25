//! Catalog of L3 verifier codes (`vize_ir_l3::verify::ViolationCode`).
//!
//! Each code has `s3/<code>.message` and `s3/<code>.help` in en (here) and
//! in the ja and zh catalogs (`i18n/<code>.json`). The verifier still prints its call-site message; these entries name
//! the invariant. `tests/tooling/davinci-diagnostic-catalog.test.ts` reads
//! `as_str()` from source and fails when a code lacks either entry.

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every L3 verifier entry into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for &(key, en) in ENTRIES {
        messages.insert(key, en);
    }
}

/// `(key, en)` for `ViolationCode::as_str`.
static ENTRIES: &[(&str, &str)] = &[
    (
        "s3/L3V001.message",
        "An op, region, or effect id is repeated.",
    ),
    (
        "s3/L3V001.help",
        "Give every op, region, and effect its own id.",
    ),
    (
        "s3/L3V002.message",
        "The program has no root region, or the root names a parent or owner.",
    ),
    (
        "s3/L3V002.help",
        "Region r#0 must exist and must not name a parent or an owner.",
    ),
    (
        "s3/L3V003.message",
        "An op names a region that does not exist.",
    ),
    (
        "s3/L3V003.help",
        "Point the op at a region in this program.",
    ),
    (
        "s3/L3V004.message",
        "A state edge names an endpoint that does not resolve.",
    ),
    (
        "s3/L3V004.help",
        "Both ends of a state edge must be ops in this program.",
    ),
    (
        "s3/L3V005.message",
        "A region names a parent or owner that does not resolve, or a non-root region omits them.",
    ),
    (
        "s3/L3V005.help",
        "Every region except r#0 must name a parent region and an owner op that exist.",
    ),
    (
        "s3/L3V006.message",
        "A region, op, or effect escapes the region that contains it, or regions form a parent cycle.",
    ),
    (
        "s3/L3V006.help",
        "Keep each span inside its parent and owner, and do not cycle parent links.",
    ),
    (
        "s3/L3V007.message",
        "An effect names a missing scope, owner, or region, or a state edge leaves its effect scope.",
    ),
    (
        "s3/L3V007.help",
        "Keep the effect and its edges inside the region and effect scope it names.",
    ),
    (
        "s3/L3V008.message",
        "A scheduled edge points backward or at itself.",
    ),
    ("s3/L3V008.help", "Schedule edges toward a later op."),
    ("s3/L3V009.message", "An operand is not valid for its op."),
    (
        "s3/L3V009.help",
        "Use an operand the op's verifier accepts.",
    ),
    (
        "s3/L3V010.message",
        "A placement alternative or committed choice does not match the placement rules.",
    ),
    (
        "s3/L3V010.help",
        "Re-derive the placement; a hoist must not nest, and a group must stay contiguous.",
    ),
];
