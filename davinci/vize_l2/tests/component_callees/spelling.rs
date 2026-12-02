use super::*;
use vize_l2::op::ComponentTransportSpelling;

const LOWER: &str = "\
[l2-dump-v2]
ops=2

[l2-dump-v2.ops]
ui.component component @0:6
  ui.bind name=\"is\" value=js(\"Chosen\" @0:6) @0:6

";
const UPPER: &str = "\
[l2-dump-v2]
ops=2

[l2-dump-v2.ops]
ui.component Component @0:6
  ui.bind name=\"is\" value=js(\"Chosen\" @0:6) @0:6

";

#[test]
fn former_lower_and_upper_wire_spellings_are_explicit_transport_metadata() {
    let arena = Allocator::default();
    let value = expression(&arena, "Chosen", "Chosen");
    let mut pages = std::vec::Vec::new();
    for (spelling, expected) in [
        (ComponentTransportSpelling::Lowercase, LOWER),
        (ComponentTransportSpelling::Capitalized, UPPER),
    ] {
        let bindings = Vec::from_iter_in([binding(&arena, value)], &&arena);
        let selection = FrameworkSelection::binding(&bindings, 0)
            .unwrap()
            .with_transport_spelling(spelling);
        let tree = L2Template::try_new(L2TemplateParts::new(
            "Chosen",
            Region {
                ops: Vec::from_iter_in(
                    [component(
                        &arena,
                        ComponentCallee::FrameworkSelection(selection),
                        bindings,
                        value.span(),
                    )],
                    &&arena,
                ),
            },
        ))
        .unwrap();
        let view = tree
            .callee_root()
            .root()
            .ops()
            .next()
            .unwrap()
            .component()
            .unwrap();
        assert_eq!(
            view.binding()
                .unwrap()
                .unwrap()
                .value_binding()
                .unwrap()
                .value
                .unwrap()
                .span(),
            value.span()
        );
        assert_eq!(selection.index(), 0);
        assert_eq!(
            selection.kind(),
            vize_l2::op::FrameworkSelectorKind::Binding
        );
        let page = Page::of(&tree.root().ops);
        assert_eq!(page.print_to_string(Mode::Full).as_str(), expected);
        assert_eq!(Page::parse(expected).unwrap(), page);
        pages.push(page);
    }
    let mut pages = pages.into_iter();
    let lower = pages.next().unwrap();
    let upper = pages.next().unwrap();
    assert_ne!(lower, upper);
    assert_ne!(ArtifactKey::of(&lower, 0), ArtifactKey::of(&upper, 0));
}
