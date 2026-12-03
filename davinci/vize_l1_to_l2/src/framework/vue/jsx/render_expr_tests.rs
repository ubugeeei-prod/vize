//! The source parse arena does not own a lowered lazy host or its descendants.

use oxc_ast::ast::{Expression, Statement};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use vize_l0::Allocator;
use vize_l2::component::{ComponentDef, Exec};
use vize_l2::expr::ExprRef;
use vize_l2::op::{Op, RenderExprOp};

use super::{BooleanBindings, JsxComponent, JsxL2Ir, JsxRoot, VIZE, lower_component};

fn lower<'a>(output: &'a Allocator, source: &str) -> ComponentDef<'a> {
    let source = output.alloc_str(source);
    let parse = Allocator::new();
    let parsed = Parser::new(parse.as_oxc(), source, SourceType::tsx()).parse();
    assert!(parsed.diagnostics.is_empty(), "{source}");
    let semantic = SemanticBuilder::new().build(&parsed.program);
    let scoping = semantic.semantic.into_scoping();
    let booleans = BooleanBindings::collect(&parsed.program, Some(&scoping));
    let [Statement::ExpressionStatement(statement)] = parsed.program.body.as_slice() else {
        panic!("one JSX expression root");
    };
    let Expression::JSXElement(root) = &statement.expression else {
        panic!("an intrinsic outer root");
    };
    lower_component(
        output,
        &JsxL2Ir {
            source,
            scoping: Some(&scoping),
            booleans: &booleans,
        },
        &VIZE,
        JsxComponent {
            name: None,
            exec: Exec::ReRender,
        },
        JsxRoot::Element(root),
    )
    .unwrap()
}

fn host<'a>(component: &'a ComponentDef<'a>) -> &'a RenderExprOp<'a> {
    let [Op::Element(element)] = component.body.root.ops.as_slice() else {
        panic!("outer element");
    };
    let [Op::RenderExpr(host)] = element.children.ops.as_slice() else {
        panic!("complete host expression");
    };
    host
}

#[test]
fn nontrivial_callbacks_keep_exact_host_syntax_after_the_parse_arena_drops() {
    for expression in [
        "items.map((item) => { record(item); return <li>{item}</li>; })",
        "items.map((item, index, array) => <li>{array[index]}</li>)",
        "items.map((...args) => <li>{args[0]}</li>)",
        "items.map(function(item) { record(this); return <li>{item}</li>; }, receiver)",
        "items.map(item => { if (!item) return null; return <li>{item}</li>; })",
        "render(items, item => <li>{item}</li>)",
        "items.map?.(item => <li>{item}</li>)",
        "items.flatMap(item => [<i>{item}</i>, <b>{item}</b>])",
        "items.map(async item => <li>{item}</li>)",
        "items.map(function*(item) { return <li>{item}</li>; })",
    ] {
        let output = Allocator::new();
        let component = lower(&output, &vize_l0::cstr!("<ul>{{{expression}}}</ul>"));
        let retained = host(&component);
        let ExprRef::Js(js) = retained.expression else {
            panic!("retained AST");
        };
        assert_eq!(js.source, expression);
        let mut walk = vize_l2::walk::PageWalk::new();
        vize_l2::walk::visit_nodes(&mut walk, &component.body.root.ops, &mut |_, _| {}).unwrap();
        assert_eq!(walk.minted(), component.op_count);
        assert!(component.body.features.has_render_exprs());
        assert!(component.body.features.has_child_values());
        vize_l2::op::render_expr::validate_render_regions(
            retained.expression,
            retained.regions.iter().map(|part| part.span),
        )
        .unwrap();
        assert!(js.matches_authored_source(component.body.source));
    }
}

#[test]
fn maximal_fragment_regions_own_nested_markup_once_in_original_order() {
    let output = Allocator::new();
    let component = lower(
        &output,
        "<ul>{visit(() => <><i/><b>{again(() => <u/>)}</b></>, () => <s/>)}</ul>",
    );
    let outer = host(&component);
    assert_eq!(outer.regions.len(), 2);
    assert_eq!(outer.regions[0].region.ops.len(), 2);
    assert_eq!(outer.regions[1].region.ops.len(), 1);
    let Op::Element(bold) = &outer.regions[0].region.ops[1] else {
        panic!("bold");
    };
    assert!(matches!(bold.children.ops.as_slice(), [Op::RenderExpr(_)]));
    assert!(outer.regions[0].span.end < outer.regions[1].span.start);
}

#[test]
fn the_existing_single_return_map_remains_structural() {
    let output = Allocator::new();
    let component = lower(
        &output,
        "<ul>{items.map((item, index) => <li>{item}</li>)}</ul>",
    );
    let Op::Element(element) = &component.body.root.ops[0] else {
        panic!("outer");
    };
    assert!(matches!(element.children.ops.as_slice(), [Op::For(_)]));
    assert!(!component.body.features.has_render_exprs());
}

#[test]
fn lazy_vnode_children_keep_fragment_and_literal_expression_values() {
    let output = Allocator::new();
    let component = lower(
        &output,
        "<ul>{visit(() => <li>{'x'}{'y'}<><i/></></li>)}</ul>",
    );
    let Op::Element(item) = &host(&component).regions[0].region.ops[0] else {
        panic!("item");
    };
    assert!(matches!(
        item.children.ops.as_slice(),
        [Op::ChildValue(_), Op::ChildValue(_), Op::RenderExpr(_)]
    ));
    let Op::RenderExpr(fragment) = &item.children.ops[2] else {
        panic!("fragment");
    };
    let ExprRef::Js(js) = fragment.expression else {
        panic!("retained fragment");
    };
    assert!(matches!(js.ast, Expression::JSXFragment(_)));
    assert_eq!(js.source, "<><i/></>");
}

#[test]
fn lazy_context_does_not_change_the_next_structural_sibling() {
    let output = Allocator::new();
    let component = lower(
        &output,
        "<ul>{visit(() => <li>{xs.map(x => <i/>)}</li>)}{xs.map(x => <b/>)}</ul>",
    );
    let Op::Element(outer) = &component.body.root.ops[0] else {
        panic!("outer");
    };
    assert!(matches!(
        outer.children.ops.as_slice(),
        [Op::RenderExpr(_), Op::For(_)]
    ));
    let Op::RenderExpr(host) = &outer.children.ops[0] else {
        panic!("host");
    };
    let Op::Element(item) = &host.regions[0].region.ops[0] else {
        panic!("item");
    };
    assert!(matches!(item.children.ops.as_slice(), [Op::RenderExpr(_)]));
}

#[test]
fn formerly_refused_map_shapes_are_positive_original_host_contracts() {
    for expression in [
        "xs.map(x => { const y = x; return <li>{y}</li>; })",
        "xs.map((x, i, all) => <li>{all}</li>)",
        "xs.map?.(x => <li />)",
    ] {
        let output = Allocator::new();
        let component = lower(&output, &vize_l0::cstr!("<ul>{{{expression}}}</ul>"));
        assert_eq!(host(&component).expression.source(), expression);
        assert_eq!(host(&component).regions.len(), 1);
    }
}

#[test]
fn ordinarily_nested_calls_and_statements_keep_their_original_host_and_region() {
    let mut body = vize_l0::String::from("return <li>{item}</li>;");
    for _ in 0..16 {
        body = vize_l0::cstr!("if (item) {{ {body} }}");
    }
    let mut expression = vize_l0::cstr!("items.map(item => {{ {body} return null; }})");
    for _ in 0..16 {
        expression = vize_l0::cstr!("identity({expression})");
    }
    let output = Allocator::new();
    let component = lower(&output, &vize_l0::cstr!("<ul>{{{expression}}}</ul>"));
    let host = host(&component);
    assert_eq!(host.expression.source(), expression);
    assert_eq!(host.regions.len(), 1);
    assert!(matches!(
        host.regions[0].region.ops.as_slice(),
        [Op::Element(_)]
    ));
}
