//! Current-IR controls behind the separately pinned original Babel packets.

use super::{BooleanBindings, JsxComponent, JsxL2Ir, JsxRoot, VIZE, lower_component};
use oxc_ast::ast::{Expression, Statement};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use vize_l0::Allocator;
use vize_l2::{
    artifact::validate_current,
    component::{ComponentDef, Exec},
    expr::ExprRef,
    op::{ComponentCallee, ComponentChildren, ComponentOp, ComponentRuntimeValue, Op},
};

fn lower<'a>(arena: &'a Allocator, source: &str) -> ComponentDef<'a> {
    let source = arena.alloc_str(source);
    let parse = Allocator::default();
    let parsed = Parser::new(parse.as_oxc(), source, SourceType::tsx()).parse();
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    let scopes = SemanticBuilder::new()
        .build(&parsed.program)
        .semantic
        .into_scoping();
    let root = parsed
        .program
        .body
        .iter()
        .rev()
        .find_map(|statement| {
            let Statement::VariableDeclaration(declaration) = statement else {
                return None;
            };
            declaration.declarations.iter().find_map(|declarator| {
                match declarator.init.as_ref()? {
                    Expression::JSXElement(root) => Some(root),
                    _ => None,
                }
            })
        })
        .unwrap();
    let booleans = BooleanBindings::collect(&parsed.program, Some(&scopes));
    let def = lower_component(
        arena,
        &JsxL2Ir {
            source,
            scoping: Some(&scopes),
            booleans: &booleans,
        },
        &VIZE,
        JsxComponent {
            name: Some("A"),
            exec: Exec::ReRender,
        },
        JsxRoot::Element(root),
    )
    .unwrap();
    assert_eq!(validate_current(&def.body).unwrap(), def.op_count);
    def
}
fn component<'s, 'a>(def: &'s ComponentDef<'a>) -> &'s ComponentOp<'a> {
    let [Op::Component(component)] = def.body.root.ops.as_slice() else {
        panic!("component");
    };
    component
}

#[test]
fn original_binding_ids_and_exact_final_tag_grammar_select_explicit_callee_roles() {
    let arena = Allocator::default();
    for (prefix, tag, children, direct) in [
        ("const Local = C;", "Local", ComponentChildren::Slots, true),
        (
            "const KeepAlive = C;",
            "KeepAlive",
            ComponentChildren::Array,
            true,
        ),
        ("", "Free", ComponentChildren::Slots, false),
        ("", "KeepAlive", ComponentChildren::Array, false),
        ("", "Fragment0", ComponentChildren::Array, false),
        ("", "_Fragment27", ComponentChildren::Array, false),
        (
            "const Fragment0 = C;",
            "Fragment0",
            ComponentChildren::Array,
            true,
        ),
        ("", "types.KeepAlive", ComponentChildren::Array, true),
        ("", "types._Fragment12", ComponentChildren::Array, true),
        ("", "types.FragmentName", ComponentChildren::Slots, true),
        ("", "FragmentName", ComponentChildren::Slots, false),
        ("", "_Fragment12tail", ComponentChildren::Slots, false),
    ] {
        let def = lower(&arena, &vize_l0::cstr!("{prefix} const A = <{tag}/>;"));
        let owner = component(&def);
        assert_eq!(owner.callee.children_policy(), Some(children), "{tag}");
        assert_eq!(owner.callee.attached_count(), usize::from(direct), "{tag}");
        match &owner.callee {
            ComponentCallee::DirectValue(value, _) if direct => {
                assert_eq!(value.expression.source(), tag)
            }
            ComponentCallee::ResolvedAssetSlots(name)
                if !direct && children == ComponentChildren::Slots =>
            {
                assert_eq!(*name, tag)
            }
            ComponentCallee::ResolvedAssetArray(name)
                if !direct && children == ComponentChildren::Array =>
            {
                assert_eq!(*name, tag)
            }
            _ => panic!("explicit callee for {tag}"),
        }
    }
    for prefix in ["", "const Fragment = C;"] {
        let def = lower(&arena, &vize_l0::cstr!("{prefix} const A = <Fragment/>;"));
        let owner = component(&def);
        assert!(matches!(
            owner.callee,
            ComponentCallee::RuntimeValue(
                ComponentRuntimeValue::Fragment,
                ComponentChildren::Array
            )
        ));
        assert_eq!(owner.callee.attached_count(), 0);
        assert_eq!(def.op_count, 1);
    }
}

#[test]
fn sole_identifier_and_authored_calls_probe_but_members_and_sequences_remain_deferred() {
    let arena = Allocator::default();
    for (value, mnemonic) in [
        ("slots", "ui.slot-probe-late"),
        ("getSlots()", "ui.slot-probe-once"),
        ("source.slots", "ui.jsx-child"),
        ("(effect(), slots)", "ui.jsx-child"),
    ] {
        let def = lower(
            &arena,
            &vize_l0::cstr!("const A = <Free>{{{value}}}</Free>;"),
        );
        let [child] = component(&def).children.ops.as_slice() else {
            panic!("one child");
        };
        assert_eq!(child.mnemonic(), mnemonic, "{value}");
        if let Op::SlotProbeLate(probe) | Op::SlotProbeOnce(probe) = child {
            let ExprRef::Js(js) = probe.expression else {
                panic!("original JS");
            };
            let reference = match js.ast.get_inner_expression() {
                Expression::Identifier(reference) => reference.as_ref(),
                Expression::CallExpression(call) => {
                    let Expression::Identifier(reference) = &call.callee else {
                        panic!("original callee");
                    };
                    reference.as_ref()
                }
                _ => panic!("probe operand"),
            };
            assert!(
                reference.reference_id.get().is_some(),
                "original semantic ID retained"
            );
        }
        let mut walk = vize_l2::walk::PageWalk::new();
        let mut values = Vec::new();
        vize_l2::walk::visit_nodes(&mut walk, &def.body.root.ops, &mut |_, node| {
            node.for_each_expression(&mut |expr| values.push(expr.source()))
        })
        .unwrap();
        assert_eq!(values, [value]);
    }
}

#[test]
fn empty_comments_and_folded_indentation_do_not_count_but_single_line_space_and_nbsp_do() {
    let arena = Allocator::default();
    for (children, probe) in [
        ("{/* before */}{getSlots()}{/* after */}", true),
        ("\n  {getSlots()}\n", true),
        ("\r  {getSlots()}\r", true),
        (" {getSlots()}", false),
        ("\u{a0}{getSlots()}", false),
    ] {
        let def = lower(
            &arena,
            &vize_l0::cstr!("const A = <Free>{children}</Free>;"),
        );
        let owner = component(&def);
        assert_eq!(
            matches!(owner.children.ops.as_slice(), [Op::SlotProbeOnce(_)]),
            probe,
            "{children:?}"
        );
        if !probe {
            assert!(matches!(owner.children.ops.first(), Some(Op::Text(_))));
        }
    }
}

#[test]
fn sole_original_map_call_retains_receiver_arguments_species_and_nested_scope() {
    let arena = Allocator::default();
    let expression = "rows.map(function named(value) { tap(this, arguments, named); return <i>{value}</i>; }, receiver)";
    for tag in ["Free", "types.KeepAlive"] {
        let def = lower(
            &arena,
            &vize_l0::cstr!("const A = <{tag} id={{read()}}>{{{expression}}}</{tag}>;"),
        );
        let owner = component(&def);
        let [host] = owner.children.ops.as_slice() else {
            panic!("one original host");
        };
        let host = match host {
            Op::RenderSlotProbeOnce(host) if tag == "Free" => host,
            Op::RenderExpr(host) if tag == "types.KeepAlive" => host,
            _ => panic!("whole original call, never extracted ui.for"),
        };
        assert_eq!(host.expression.source(), expression);
        let ExprRef::Js(js) = host.expression else {
            panic!("JS");
        };
        let Expression::CallExpression(call) = js.ast else {
            panic!("original call");
        };
        let Expression::StaticMemberExpression(member) = &call.callee else {
            panic!("original member");
        };
        let Expression::Identifier(rows) = &member.object else {
            panic!("original receiver");
        };
        assert!(
            rows.reference_id.get().is_some(),
            "original semantic ID retained"
        );
        assert_eq!(host.regions.len(), 1);
    }
}

mod retained;
