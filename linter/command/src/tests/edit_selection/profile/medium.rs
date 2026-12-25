use super::{fixture, profile};
use vize_linter::TextEdit;

#[test]
#[ignore = "paired optimized comparison across inline edit storage spill boundaries"]
fn paired_fix_batches_medium_source() {
    let medium = "0123456789abcdef".repeat(32);
    for (label, source, counts, stride) in [
        ("24B", "012345678901234567890123", [3, 4], 2),
        ("512B", medium.as_str(), [8, 9], 16),
    ] {
        for count in counts {
            let edits = (0..count)
                .map(|index| TextEdit::replace(index * stride, index * stride + 1, "x"))
                .collect();
            profile(
                &vize_shared_lib::cstr!("{label} {count}"),
                source,
                fixture(edits),
            );
        }
    }
}
