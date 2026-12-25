use super::{fixture, profile};
use vize_patina::TextEdit;

#[test]
#[ignore = "paired optimized comparison of dense, long, Unicode and repeated-insert batches"]
fn paired_fix_batches_emission() {
    let dense = "x".repeat(512);
    profile(
        "dense 512B byte",
        &dense,
        fixture(
            (0..512)
                .map(|index| TextEdit::replace(index, index + 1, "y"))
                .collect(),
        ),
    );
    let long = "x".repeat(1024 * 1024);
    let first = 349_525;
    let second = 699_050;
    profile(
        "dense 1MiB long",
        &long,
        fixture(vec![
            TextEdit::replace(0, first, "y".repeat(first as usize)),
            TextEdit::replace(first, second, "y".repeat((second - first) as usize)),
            TextEdit::replace(
                second,
                long.len() as u32,
                "y".repeat(long.len() - second as usize),
            ),
        ]),
    );
    let unicode = "αβγδ".repeat(64);
    profile(
        "Unicode 3",
        &unicode,
        fixture(vec![
            TextEdit::replace(0, 2, "Ω"),
            TextEdit::replace(128, 130, "Ω"),
            TextEdit::replace(510, 512, "Ω"),
        ]),
    );
    profile(
        "empty insertions 128",
        "0123456789abcdef01234567",
        fixture((0..128).map(|_| TextEdit::insert(0, "")).collect()),
    );
}
