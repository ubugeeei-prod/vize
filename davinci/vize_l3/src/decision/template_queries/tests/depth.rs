//! Externally constructed valid trees retain the original guarded depth contract.
use super::*;
use vize_l0::{Box, Vec};
use vize_l2::{
    artifact::{L2Template, L2TemplateParts},
    op::{ElementOp, TextOp},
};

#[test]
#[cfg(not(target_arch = "wasm32"))]
fn deep_external_queries_keep_the_original_small_stack_boundary() {
    std::thread::Builder::new()
        .stack_size(128 * 1024)
        .spawn(|| {
            for depth in [128, 4096] {
                let arena = Allocator::default();
                let source = "x";
                let span = Span::new(0, 1);
                let mut root = Region {
                    ops: Vec::from_iter_in(
                        [Op::Text(Box::new_in(
                            TextOp {
                                content: source,
                                span,
                            },
                            &&arena,
                        ))],
                        &&arena,
                    ),
                };
                for _ in 0..depth {
                    root = Region {
                        ops: Vec::from_iter_in(
                            [Op::Element(Box::new_in(
                                ElementOp {
                                    tag: source,
                                    namespace: Namespace::Html,
                                    attributes: Vec::new_in(&&arena),
                                    bindings: Vec::new_in(&&arena),
                                    children: root,
                                    span,
                                },
                                &&arena,
                            ))],
                            &&arena,
                        ),
                    };
                }
                let artifact = L2Template::try_new(L2TemplateParts::new(source, root)).unwrap();
                assert_eq!(artifact.node_count(), depth + 1);
                let facts = compare(artifact.root(), artifact.node_count());
                assert_eq!(facts.static_facts.len(), depth as usize);
            }
        })
        .unwrap()
        .join()
        .unwrap();
}
