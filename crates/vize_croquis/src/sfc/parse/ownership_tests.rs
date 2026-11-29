#[test]
fn descriptor_adapter_cannot_reintroduce_a_croquis_container_walk() {
    let source = include_str!("parse_sfc.rs");
    // One walk, written once in `walk_blocks!` and expanded by both entries.
    assert_eq!(source.matches("split_blocks(").count(), 1);
    assert_eq!(source.matches("memchr(").count(), 0);
    assert_eq!(source.matches("parse_block_fast(").count(), 0);
}
