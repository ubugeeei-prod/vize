//! Host expressions retain control flow and own only their maximal JSX roots.

use vize_l0::{
    Allocator, Box, Span, Vec,
    dump::{Dump, Mode},
};
use vize_l2::{
    artifact::{Builder, L2Template, L2TemplateParts, LoweringFeatures, OpFamily},
    dump::{Op as OwnedOp, Page},
    expr::{ExprRef, JsExpr},
    op::{Op, Region, RenderExprOp, RenderExprRegion},
    verify::{self, Rigor},
};

fn at(source: &str, text: &str) -> Span {
    let start = source.find(text).unwrap() as u32;
    Span::new(start, start + text.len() as u32)
}

fn parts<'a>(a: &'a Allocator, source: &'a str, spans: &[Span]) -> L2TemplateParts<'a> {
    let expression = JsExpr::parse_render_in(a, source, Span::new(0, source.len() as u32)).unwrap();
    let regions = Vec::from_iter_in(
        spans.iter().map(|&span| RenderExprRegion {
            span,
            region: Region {
                ops: Vec::new_in(&a),
            },
        }),
        &a,
    );
    let op = Op::RenderExpr(Box::new_in(
        RenderExprOp {
            expression: ExprRef::Js(expression),
            regions,
            span: expression.span,
        },
        &a,
    ));
    L2TemplateParts::new(
        source,
        Region {
            ops: Vec::from_iter_in([op], &a),
        },
    )
}

#[test]
fn rejects_missing_extra_reordered_overlapping_and_non_jsx_regions() {
    let a = &Allocator::default();
    let source = "xs.map((x, i, all) => { effect(i, all); return x ? <A/> : <B/>; })";
    let first = at(source, "<A/>");
    let second = at(source, "<B/>");
    assert!(L2Template::try_new(parts(a, source, &[first, second])).is_ok());
    for spans in [
        vec![],
        vec![first],
        vec![second, first],
        vec![first, first, second],
        vec![Span::new(first.start, second.end), second],
        vec![at(source, "effect(i, all)"), second],
    ] {
        assert!(
            L2Template::try_new(parts(a, source, &spans)).is_err(),
            "{spans:?}"
        );
    }
}

#[test]
fn rejects_utf8_cuts_and_nested_replacements() {
    let a = &Allocator::default();
    let source = "f('é', <A><B/></A>)";
    let root = at(source, "<A><B/></A>");
    assert!(L2Template::try_new(parts(a, source, &[root])).is_ok());
    for spans in [vec![root, at(source, "<B/>")], vec![Span::new(4, 5)]] {
        assert!(L2Template::try_new(parts(a, source, &spans)).is_err());
    }
    assert!(JsExpr::parse_in(a, source, Span::new(0, source.len() as u32)).is_err());
    for malformed in ["<A/>; sideEffect()", "f(<A/>", "x => { return <A/>;"] {
        assert!(
            JsExpr::parse_render_in(a, malformed, Span::new(0, malformed.len() as u32)).is_err()
        );
    }
}

#[test]
fn builder_roundtrip_keeps_host_bytes_and_dense_region_ids() {
    let a = &Allocator::default();
    let source = "xs.map((x, i, all) => { effect(i, all); return x ? <A/> : <B/>; })";
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(a, source, whole).unwrap());
    let mut builder = Builder::new(a, source).unwrap();
    builder
        .region()
        .render_expr(host, whole, |regions, owner| {
            assert_eq!(owner.index(), 0);
            for (text, id) in [("<A/>", 1), ("<B/>", 2)] {
                regions
                    .region(at(source, text), |children, same_owner| {
                        assert_eq!(same_owner, owner);
                        assert_eq!(children.text(text, at(source, text)).unwrap().index(), id);
                    })
                    .unwrap();
            }
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    assert_eq!(artifact.node_count(), 3);
    assert!(artifact.parts().features.has_child_values());
    assert!(artifact.parts().features.has_render_exprs());
    assert_eq!(
        artifact.parts().features,
        LoweringFeatures::EMPTY.observing(OpFamily::RenderExpr)
    );
    let mut ids = vec![];
    artifact
        .visit_nodes(&mut |id, _| ids.push(id.index()))
        .unwrap();
    assert_eq!(ids, [0, 1, 2]);
    let page = Page::of(&artifact.root().ops);
    let printed = page.print_to_string(Mode::Full);
    assert_eq!(
        printed,
        r#"[l2-dump-v2]
ops=3

[l2-dump-v2.ops]
ui.render-expr js("xs.map((x, i, all) => { effect(i, all); return x ? <A/> : <B/>; })" @0:66) @0:66
  region @51:55
    ui.text "<A/>" @51:55
  region @58:62
    ui.text "<B/>" @58:62

"#
    );
    assert_eq!(Page::parse(&printed).unwrap(), page);
    let legacy = vize_l2::dump::historical::v1::Page::from_current(page.clone());
    assert!(
        legacy
            .print(&mut vize_l0::String::default(), Mode::Full)
            .is_err()
    );
    assert!(verify::verify(&page, Rigor::Canonical).is_empty());
    let OwnedOp::RenderExpr(host) = &page.ops[0] else {
        panic!("render expression")
    };
    let loaded = host.load_expression_in(a).unwrap();
    assert_eq!(loaded.source, source);
    assert_eq!(loaded.span, whole);
    drop(page);
    assert_eq!(loaded.source, source);
}

#[test]
fn retained_render_roots_are_never_self_bound_constants() {
    use vize_l2::analysis::constant_expression::is_self_bound_constant;
    let a = &Allocator::default();
    for source in ["<div/>", "() => <div/>", "() => <></>"] {
        let js = JsExpr::parse_render_in(a, source, Span::new(0, source.len() as u32)).unwrap();
        assert!(!is_self_bound_constant(&ExprRef::Js(js)));
    }
}

#[test]
fn forged_partial_host_and_plain_value_are_not_render_expressions() {
    let a = &Allocator::default();
    let whole = Span::new(0, 5);
    let mut builder = Builder::new(a, "value").unwrap();
    let js = JsExpr::parse_in(a, "value", whole).unwrap();
    assert!(
        builder
            .region()
            .render_expr(ExprRef::Js(js), whole, |_, _| {})
            .is_err()
    );
    assert!(builder.finish().is_err());

    let source = "<A/>; sideEffect()";
    let mut invalid = parts(a, "<A/>", &[Span::new(0, 4)]);
    let Op::RenderExpr(host) = &mut invalid.root.ops[0] else {
        panic!("host")
    };
    let ExprRef::Js(js) = host.expression else {
        panic!("JS")
    };
    host.expression = ExprRef::Js(a.alloc(JsExpr {
        ast: js.ast,
        source,
        span: Span::new(0, source.len() as u32),
        coordinates: None,
    }));
    host.span = host.expression.span();
    invalid.source = source;
    assert!(L2Template::try_new(invalid).is_err());
}

#[test]
fn unwinding_a_lazy_region_retains_its_partial_tree_without_sealing_it() {
    let a = &Allocator::default();
    let source = "f(<A/>)";
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(a, source, whole).unwrap());
    let mut builder = Builder::new(a, source).unwrap();
    let unwound = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _ = builder.region().render_expr(host, whole, |regions, _| {
            let _ = regions.region(at(source, "<A/>"), |children, _| {
                children.text("partial", at(source, "<A/>")).unwrap();
                panic!("producer interrupted");
            });
        });
    }));
    assert!(unwound.is_err());
    let rejected = builder.finish().unwrap_err();
    let Op::RenderExpr(host) = &rejected.parts.root.ops[0] else {
        panic!("partial host")
    };
    assert_eq!(host.regions.len(), 1);
    assert_eq!(host.regions[0].region.ops.len(), 1);
}

#[test]
fn retained_wrapper_coordinates_keep_nonzero_authored_roots() {
    use oxc_ast::ast::Expression;
    use oxc_span::SourceType;
    use vize_l2::expr::js::JsCoordinates;

    let a = &Allocator::default();
    let source = "call(<><A/>{n}</>)";
    let file = "前call(<><A/>{n}</>)後";
    let span = at(file, source);
    let parsed = a.alloc(
        oxc_parser::Parser::new(a.as_oxc(), "(\ncall(<><A/>{n}</>)\n)", SourceType::tsx())
            .parse_expression()
            .unwrap(),
    );
    let Expression::ParenthesizedExpression(wrapper) = parsed else {
        panic!("wrapper")
    };
    let coordinates = JsCoordinates::checked(file, source, span, 2, &[]).unwrap();
    let js = JsExpr::from_retained_in(a, &wrapper.expression, source, span, coordinates).unwrap();
    let replacement = at(file, "<><A/>{n}</>");
    let mut builder = Builder::new(a, file).unwrap();
    builder
        .region()
        .render_expr(ExprRef::Js(js), span, |regions, _| {
            regions.region(replacement, |_, _| {}).unwrap();
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    let page = Page::of(&artifact.root().ops);
    assert_eq!(
        Page::parse(&page.print_to_string(Mode::Full)).unwrap(),
        page
    );
    assert!(verify::verify(&page, Rigor::Canonical).is_empty());
    let mut wrong = artifact.into_parts();
    wrong.source = "前call(<><B/>{n}</>)後";
    assert!(L2Template::try_new(wrong).is_err());
}

#[test]
fn region_children_cannot_escape_to_a_sibling_replacement() {
    let a = &Allocator::default();
    let source = "f(<A/>, <B/>)";
    let mut invalid = parts(a, source, &[at(source, "<A/>"), at(source, "<B/>")]);
    let Op::RenderExpr(host) = &mut invalid.root.ops[0] else {
        panic!("host")
    };
    host.regions[0].region.ops.push(Op::Text(Box::new_in(
        vize_l2::op::TextOp {
            content: "bad owner",
            span: at(source, "<B/>"),
        },
        &a,
    )));
    assert!(L2Template::try_new(invalid).is_err());

    let mut builder = Builder::new(a, source).unwrap();
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(a, source, whole).unwrap());
    builder
        .region()
        .render_expr(host, whole, |regions, _| {
            regions
                .region(at(source, "<A/>"), |children, _| {
                    assert!(children.text("bad owner", at(source, "<B/>")).is_err());
                })
                .unwrap();
            regions.region(at(source, "<B/>"), |_, _| {}).unwrap();
        })
        .unwrap();
    assert_eq!(builder.finish().unwrap().node_count(), 1);
}

#[test]
fn malformed_folio_regions_fail_load_and_verification() {
    let a = &Allocator::default();
    let source = "f(<A/>, <B/>)";
    let artifact =
        L2Template::try_new(parts(a, source, &[at(source, "<A/>"), at(source, "<B/>")])).unwrap();
    let page = Page::of(&artifact.root().ops);
    for mutate in 0..5 {
        let mut changed = page.clone();
        let OwnedOp::RenderExpr(host) = &mut changed.ops[0] else {
            panic!("host")
        };
        match mutate {
            0 => {
                host.regions.clear();
            }
            1 => {
                host.regions.swap(0, 1);
            }
            2 => {
                host.regions[1].span = host.regions[0].span;
            }
            3 => {
                host.regions[0].span.end += 1;
            }
            4 => {
                host.expression = vize_l2::dump::Expr::Js {
                    source: "f(<A/>, <B/>); sideEffect()".into(),
                    span: Span::new(0, 26),
                };
            }
            _ => unreachable!(),
        }
        assert!(host.load_expression_in(a).is_err());
        assert!(
            verify::verify(&changed, Rigor::Canonical)
                .iter()
                .any(|violation| violation.code == verify::ViolationCode::RenderRegions)
        );
        // Owned parsing retains malformed data for the verifier; it cannot authorize an AST.
        assert_eq!(
            Page::parse(&changed.print_to_string(Mode::Full)).unwrap(),
            changed
        );
    }
    for ops in [
        "region @2:6\n",
        "ui.render-expr js(\"f(<A/>)\" @0:7) @0:7\n  ui.text \"bad\" @2:6\n",
        "ui.render-expr js(\"f(<A/>)\" @0:7) @0:7\n  region @2:6\n    branch @2:6\n",
    ] {
        let printed = vize_l0::cstr!("[l2-dump-v2]\nops=1\n\n[l2-dump-v2.ops]\n{ops}");
        assert!(Page::parse(&printed).is_err());
    }
}

#[cfg(feature = "composed-template-analysis")]
#[test]
fn lazy_host_barrier_prevents_all_descendant_hoists_in_both_analyses() {
    use vize_l0::{id::NodeId, pass::NoRemarks};
    use vize_l2::{
        analysis::{static_facts, template, template_complexity},
        op::{Attribute, Namespace},
        provenance::NoProvenance,
    };

    let a = &Allocator::default();
    let source = "flag ? <div title='x'><b/></div> : <span/>";
    let whole = Span::new(0, source.len() as u32);
    let host = ExprRef::Js(JsExpr::parse_render_in(a, source, whole).unwrap());
    let mut builder = Builder::new(a, source).unwrap();
    builder
        .region()
        .render_expr(host, whole, |regions, _| {
            regions
                .region(at(source, "<div title='x'><b/></div>"), |children, _| {
                    children
                        .element(
                            "div",
                            Namespace::Html,
                            Vec::from_iter_in(
                                [Attribute {
                                    name: "title",
                                    value: Some("x"),
                                    span: at(source, "title='x'"),
                                }],
                                &a,
                            ),
                            at(source, "<div title='x'><b/></div>"),
                            |children, _| {
                                children
                                    .element(
                                        "b",
                                        Namespace::Html,
                                        Vec::new_in(&a),
                                        at(source, "<b/>"),
                                        |_, _| {},
                                    )
                                    .unwrap();
                            },
                        )
                        .unwrap();
                })
                .unwrap();
            regions
                .region(at(source, "<span/>"), |children, _| {
                    children
                        .element(
                            "span",
                            Namespace::Html,
                            Vec::new_in(&a),
                            at(source, "<span/>"),
                            |_, _| {},
                        )
                        .unwrap();
                })
                .unwrap();
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    let static_facts = static_facts::run(artifact.root(), artifact.node_count(), &mut NoProvenance);
    let joint = template::run(
        artifact.root(),
        artifact.node_count(),
        &mut NoProvenance,
        &mut NoRemarks,
    );
    assert_eq!(joint.op_visits, 4);
    assert_eq!(
        joint.static_facts.sorted_entries(),
        static_facts.sorted_entries()
    );
    assert_eq!(
        joint.complexity,
        template_complexity::run(artifact.root(), artifact.node_count())
    );
    for id in 1..=3 {
        let fact = static_facts.get(NodeId::from_index(id).unwrap()).unwrap();
        assert_eq!(fact.level, static_facts::StaticLevel::NotStatic);
        assert!(!fact.props_hoistable && !fact.nested_static && !fact.native_descendants);
    }
}
