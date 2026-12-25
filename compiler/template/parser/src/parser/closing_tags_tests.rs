use super::Parser;
use vize_ast::options::{ParseMode, ParserOptions};
use vize_shared_lib::{Allocator, Span};

#[test]
fn closing_tag_capture_preserves_ordinary_tree_and_diagnostics() {
    let source = r#"<MyCard :title="'</MyCard>'"><!-- </MyCard> -->{{ '</MyCard>' }}<MyCard /><MyCard>x</MyCard></MyCard>"#;
    let arena = Allocator::new();
    let parser = || {
        Parser::with_options(
            &arena,
            source,
            ParserOptions {
                mode: ParseMode::Sfc,
                ..Default::default()
            },
        )
    };
    let (root, errors, tags) = parser().parse_with_component_closing_tags();
    let (ordinary, ordinary_errors, _, _, ordinary_tags) = parser().parse_inner();
    assert!(errors.is_empty(), "{errors:?}");
    assert!(ordinary_errors.is_empty(), "{ordinary_errors:?}");
    assert!(
        ordinary_tags.is_none(),
        "ordinary parsing must not allocate this capture"
    );
    assert_eq!(
        vize_shared_lib::cstr!("{root:?}"),
        vize_shared_lib::cstr!("{ordinary:?}")
    );
    assert_eq!(
        tags.len(),
        2,
        "comments, strings and self-closing tags have no matching pair"
    );
    let outer = source.rfind("</MyCard>").unwrap() + 2;
    assert_eq!(
        tags.get(&0),
        Some(&Span::new(outer as u32, (outer + 6) as u32))
    );
    let inner = source.find("<MyCard>x").unwrap();
    let close = source.find("</MyCard></MyCard>").unwrap() + 2;
    assert_eq!(
        tags.get(&(inner as u32)),
        Some(&Span::new(close as u32, (close + 6) as u32))
    );
}
