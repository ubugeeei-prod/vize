use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_ir_l2::file::{Namespace, ReferenceTarget};
use vize_ir_l2::lang::js::{JsxL2Ir, JsxL2IrProducer};
use vize_ir_l2::resolution::{SyntaxKind as Syntax, Usage};
use vize_ir_l3::jsx::{JsxDecisionKind as Kind, JsxIssueKind as Issue, build_jsx_decisions};
use vize_shared_lib::{Allocator, SourceRoot, cstr};

fn lower<'a>(
    arena: &'a Allocator,
    source: &'a str,
    profile: SourceType,
) -> Result<JsxL2Ir<'a>, &'static str> {
    let block = SourceRoot::new(source).map_err(|_| "source")?.whole_block();
    let original = Parser::new(arena, source, profile).parse_observed();
    let mut producer =
        JsxL2IrProducer::new(arena, original, block, 0).map_err(|_| "original producer")?;
    producer.walk().map_err(|_| "sole walk")?;
    producer.finish().map_err(|_| "completed File")
}

#[test]
fn scalar_attributes_keep_actual_values_and_read_binding_after_owner_movement() {
    let source = "function render(message) { return <div id={message} class={'one\\t two'} title={'A\\u0026amp;B'} disabled={true} data-count={0x10} aria-hidden={false} data-null={null}/>; }";
    for profile in [SourceType::jsx(), SourceType::tsx().with_module(true)] {
        let arena = Allocator::default();
        let owner = lower(&arena, source, profile).expect("original owner");
        let body = owner
            .observation()
            .admitted()
            .expect("original")
            .program()
            .body
            .as_ptr();
        let mut moved = vec![
            build_jsx_decisions(owner)
                .map_err(|_| "view")
                .expect("view"),
        ];
        moved.reserve(256);
        let analysis = moved.pop().expect("moved");
        assert_eq!(
            analysis
                .owner()
                .observation()
                .admitted()
                .expect("original")
                .program()
                .body
                .as_ptr(),
            body
        );
        assert!(core::ptr::eq(
            analysis.owner().l2ir().artifact().source(),
            source
        ));
        let mut names = Vec::new();
        for row in analysis.decisions() {
            assert!(core::ptr::eq(row.node().owner(), analysis.owner()));
            assert_eq!(
                analysis.decision_for(row.node()).expect("own query").kind(),
                row.kind()
            );
            if let Kind::ExpressionAttribute { name } = row.kind() {
                names.push(name);
                let mut children = row.node().children();
                assert_eq!(
                    children.next().and_then(|node| node.kind()),
                    Some(Syntax::AttributeName(name))
                );
                let value = children.next().expect("actual container");
                assert!(children.next().is_none());
                assert_eq!(value.kind(), Some(Syntax::Container));
                assert_eq!(
                    analysis.decision_for(value).expect("own value").kind(),
                    Kind::ExpressionContainer
                );
                assert!(row.node().same_owner(value));
            }
        }
        assert_eq!(
            names,
            [
                "id",
                "class",
                "title",
                "disabled",
                "data-count",
                "aria-hidden",
                "data-null"
            ]
        );
        let literals: Vec<_> = analysis
            .decisions()
            .filter_map(|row| match row.kind() {
                kind @ (Kind::String(_) | Kind::Number(_) | Kind::Boolean(_) | Kind::Null) => {
                    Some(kind)
                }
                _ => None,
            })
            .collect();
        assert_eq!(
            literals,
            [
                Kind::String("one\t two"),
                Kind::String("A&amp;B"),
                Kind::Boolean(true),
                Kind::Number(16.0_f64.to_bits()),
                Kind::Boolean(false),
                Kind::Null
            ]
        );
        let read = analysis
            .decisions()
            .find(|row| matches!(row.kind(), Kind::Read { .. }))
            .expect("read");
        let Kind::Read { name, binding } = read.kind() else {
            panic!("read role");
        };
        let [reference] = read.node().references().expect("references") else {
            panic!("one read");
        };
        assert_eq!(name, "message");
        assert_eq!(reference.usage, Usage::Read);
        assert_eq!(reference.target, ReferenceTarget::Resolved(binding));
        assert_eq!(
            analysis
                .owner()
                .l2ir()
                .lookup(reference.scope, name, Namespace::Value)
                .expect("same File binding")
                .id(),
            binding
        );
        assert_ne!(reference.scope, analysis.owner().l2ir().units()[0].scope);
    }
}

#[test]
fn exact_former_attribute_refusals_and_escaped_shadow_reads_have_original_custody() {
    for (source, name, spelling) in [
        ("const x = 1; const view = <div id={x}/>;", "x", "x"),
        ("function render(x) { return <div id={x}/>; }", "x", "x"),
        (
            "const value = 7; function render(value) { return <div title={value}/>; }",
            "value",
            "value",
        ),
        (
            "function render(\\u6d88\\u606f) { return <div title={\\u6d88\\u606f}/>; }",
            "消息",
            "\\u6d88\\u606f",
        ),
    ] {
        let arena = Allocator::default();
        let owner = lower(&arena, source, SourceType::jsx()).expect("original owner");
        let analysis = build_jsx_decisions(owner)
            .map_err(|_| "owned view")
            .expect("owned view");
        assert_eq!(
            analysis
                .decisions()
                .filter(|row| matches!(row.kind(), Kind::ExpressionAttribute { .. }))
                .count(),
            1
        );
        let read = analysis
            .decisions()
            .find(|row| matches!(row.kind(), Kind::Read { .. }))
            .expect("read");
        let Kind::Read {
            name: actual,
            binding,
        } = read.kind()
        else {
            panic!("read role");
        };
        assert_eq!(actual, name);
        assert_eq!(read.node().source(), Some(spelling));
        let [reference] = read.node().references().expect("reference") else {
            panic!("one read");
        };
        assert_eq!(reference.target, ReferenceTarget::Resolved(binding));
        assert_eq!(
            analysis
                .owner()
                .l2ir()
                .lookup(reference.scope, name, Namespace::Value)
                .expect("genuine scope")
                .id(),
            binding
        );
        if name == "value" {
            assert_ne!(
                analysis
                    .owner()
                    .l2ir()
                    .lookup(
                        analysis.owner().l2ir().units()[0].scope,
                        name,
                        Namespace::Value,
                    )
                    .expect("original outer binding")
                    .id(),
                binding,
            );
        }
        let foreign =
            build_jsx_decisions(lower(&arena, source, SourceType::jsx()).expect("original owner"))
                .map_err(|_| "second owner")
                .expect("second owner");
        assert!(foreign.decision_for(read.node()).is_none());
    }
}

#[test]
fn complex_or_non_whitelisted_attributes_refuse_the_complete_view() {
    for (attribute, expected) in [
        ("id={x + 1}", Issue::Attribute),
        ("id={-1}", Issue::Attribute),
        ("id={(x)}", Issue::Attribute),
        ("id={x.value}", Issue::Attribute),
        ("id={x()}", Issue::Attribute),
        ("id={{value: x}}", Issue::Attribute),
        ("id={[x]}", Issue::Attribute),
        ("id={`value`}", Issue::Attribute),
        ("style={x}", Issue::Attribute),
        ("onClick={x}", Issue::Attribute),
        ("v-show={x}", Issue::DirectiveOrSlot),
        ("v-slots={x}", Issue::DirectiveOrSlot),
        ("{...x}", Issue::SpreadAttribute),
    ] {
        let arena = Allocator::default();
        let source = cstr!("function render(x) {{ return <div {attribute}/>; }}");
        let owner = lower(&arena, &source, SourceType::jsx()).expect("original owner");
        let body = owner
            .observation()
            .admitted()
            .expect("original")
            .program()
            .body
            .as_ptr();
        let rejected = build_jsx_decisions(owner).err().expect("whole refusal");
        assert_eq!(
            rejected
                .owner()
                .observation()
                .admitted()
                .expect("original")
                .program()
                .body
                .as_ptr(),
            body
        );
        assert!(rejected.owner().l2ir().is_complete());
        assert!(
            rejected.issues().iter().any(|issue| issue.kind == expected),
            "{attribute}"
        );
    }
}

#[test]
fn unbound_or_empty_attribute_values_never_reach_upper_admission() {
    let arena = Allocator::default();
    for source in [
        "function render() { return <div title={missing}/>; }",
        "function render() { return <div title={}/>; }",
        "function render() { return <div title={/*empty*/}/>; }",
    ] {
        assert!(lower(&arena, source, SourceType::jsx()).is_err());
    }
}
