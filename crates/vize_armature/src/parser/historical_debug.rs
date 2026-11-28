//! Debug dumps compared with witnesses recorded before OXC numbered nodes.
//!
//! OXC 0.154 started assigning node ids while parsing, so a retained
//! expression's `node_id` now prints its number. The frozen witnesses were
//! recorded when every id was zero; every other byte stays exact.

use vize_l0::String;

/// `text` with every `NodeId(n)` spelled `NodeId(0)`.
pub(super) fn without_node_ids(text: &str) -> String {
    const MARKER: &str = "NodeId(";
    let mut output = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(index) = rest.find(MARKER) {
        let (before, after) = rest.split_at(index + MARKER.len());
        output.push_str(before);
        let digits = after.bytes().take_while(u8::is_ascii_digit).count();
        output.push('0');
        rest = after.get(digits..).unwrap_or_default();
    }
    output.push_str(rest);
    output
}
