//! A tag's fact-table ids in all three namespaces with one lookup — the
//! skeleton builder asks this for every element.

use super::facts::{ElemId, ids};

/// `[Html, Svg, MathMl].map(|ns| facts().id(ns, tag))`, in one lookup.
#[inline]
pub fn tag_ids(tag: &str) -> [Option<ElemId>; 3] {
    ids(tag)
}
