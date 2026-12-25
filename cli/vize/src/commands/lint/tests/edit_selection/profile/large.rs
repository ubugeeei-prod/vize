use super::{fixture, profile};
use vize_l0::String;
use vize_patina::TextEdit;

#[test]
#[ignore = "paired optimized one/two edit comparison on large retained sources"]
fn paired_fix_batches_large_source() {
    for (label, bytes) in [("128KiB", 128 * 1024), ("1MiB", 1024 * 1024)] {
        let mut source = String::from("one short source\n");
        while source.len() < bytes {
            source.push_str("0123456789α🙂\n");
        }
        profile(
            &vize_l0::cstr!("{label} one"),
            &source,
            fixture(vec![TextEdit::replace(0, 3, "a")]),
        );
        profile(
            &vize_l0::cstr!("{label} two"),
            &source,
            fixture(vec![
                TextEdit::insert(0, "!"),
                TextEdit::replace(4, 9, "longer"),
            ]),
        );
    }
}
