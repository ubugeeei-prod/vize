//! A valid externally built tree need not fit the parser's nesting profile.

use super::*;
use vize_l0::{Box, Span, Vec};
use vize_l2::{
    artifact::L2TemplateParts,
    op::{ElementOp, Namespace, Op, Region, TextOp},
};

#[test]
#[cfg(not(target_arch = "wasm32"))]
fn static_only_and_original_analyses_keep_deep_external_trees_on_small_stacks() {
    std::thread::Builder::new()
        .stack_size(128 * 1024)
        .spawn(|| {
            for depth in [128, 4096] {
                let arena = Allocator::default();
                let source = "x";
                let span = Span::new(0, 1);
                let leaf = Op::Text(Box::new_in(
                    TextOp {
                        content: source,
                        span,
                    },
                    &&arena,
                ));
                let mut root = Region {
                    ops: Vec::from_iter_in([leaf], &&arena),
                };
                for _ in 0..depth {
                    let element = ElementOp {
                        tag: source,
                        namespace: Namespace::Html,
                        attributes: Vec::new_in(&&arena),
                        bindings: Vec::new_in(&&arena),
                        children: root,
                        span,
                    };
                    root = Region {
                        ops: Vec::from_iter_in(
                            [Op::Element(Box::new_in(element, &&arena))],
                            &&arena,
                        ),
                    };
                }
                let artifact = L2Template::try_new(L2TemplateParts::new(source, root))
                    .expect("valid external L2 tree");
                assert_eq!(artifact.node_count(), depth + 1);
                let old =
                    static_facts::run(artifact.root(), artifact.node_count(), &mut NoProvenance);
                let actual = vize_l3::decision::build_static_owner_decisions(artifact.root())
                    .expect("same deep-tree boundary");
                assert_eq!(actual.node_count(), artifact.node_count());
                assert_eq!(actual.owners().len(), depth as usize);
                assert_eq!(old.len(), actual.owners().len());
                for (id, before) in old.iter() {
                    let after = actual.owners().get(id).expect("original deep owner id");
                    assert_eq!(after.static_level, StaticLevel::Static);
                    assert!(after.hoist.subtree());
                    assert_eq!(after.hoist.props(), before.props_hoistable);
                    assert_eq!(after.nested_static, before.nested_static);
                    assert_eq!(after.native_descendants, before.native_descendants);
                    assert_eq!(after.foreign, before.foreign);
                }
            }
        })
        .expect("small-stack worker")
        .join()
        .expect("deep analyses complete without overflow");
}
