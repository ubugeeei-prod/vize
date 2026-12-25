//! Compile as a downstream crate: exhaustive variants and public literals stay valid.

use vize_ast::{
    CompoundExpressionChild, CompoundExpressionNode, ConstantType, SimpleExpressionNode,
    SourceLocation, TemplateChildNode,
};
use vize_compiler_jsx::{JsxLang, LowerOutput, LoweredRoot, lower_source};
use vize_shared_lib::{Allocator, Box, Vec};

fn compound_kind(child: &CompoundExpressionChild<'_>) -> &'static str {
    match child {
        CompoundExpressionChild::Simple(_) => "simple",
        CompoundExpressionChild::Compound(_) => "compound",
        CompoundExpressionChild::Interpolation(_) => "interpolation",
        CompoundExpressionChild::Text(_) => "text",
        CompoundExpressionChild::String(_) => "string",
        CompoundExpressionChild::Symbol(_) => "symbol",
    }
}

#[test]
fn downstream_expression_variants_and_public_literals_remain_source_compatible() {
    let arena = Allocator::new();
    let simple = SimpleExpressionNode {
        content: "value",
        is_static: false,
        const_type: ConstantType::NotConstant,
        loc: SourceLocation::STUB,
        js_ast: None,
        hoisted: None,
        identifiers: None,
        is_handler_key: false,
        is_ref_transformed: false,
    };
    let mut compound = CompoundExpressionNode {
        children: Vec::new_in(&&arena),
        loc: SourceLocation::STUB,
        identifiers: None,
        is_handler_key: false,
        is_jsx_child_value: false,
        jsx_child_needs_grouping: false,
    };
    compound
        .children
        .push(CompoundExpressionChild::Simple(Box::new_in(
            simple, &&arena,
        )));
    let child = CompoundExpressionChild::Compound(Box::new_in(compound, &&arena));
    assert_eq!(compound_kind(&child), "compound");
}

#[test]
fn downstream_lowering_literals_keep_the_ordinary_public_projection() {
    let arena = Allocator::new();
    let parse = oxc_allocator::Allocator::default();
    let source = "const App = () => <ul>{rows.map(function(value) { return <li>{arguments[1]}</li>; })}</ul>;";
    let LowerOutput {
        mut roots,
        analysis,
        diagnostics,
    } = lower_source(&arena, &parse, source, JsxLang::Jsx);
    assert!(diagnostics.is_empty(), "{diagnostics:?}");
    assert_eq!(roots.len(), 1);
    let LoweredRoot {
        root,
        l2,
        vdom_value_children,
        mode,
        component_name,
        component_setup,
        scoped_css,
        scoped_style_exprs,
    } = roots.pop().expect("one ordinary root");
    let root = LoweredRoot {
        root,
        l2,
        vdom_value_children,
        mode,
        component_name,
        component_setup,
        scoped_css,
        scoped_style_exprs,
    };
    let [TemplateChildNode::Element(parent)] = root.root.children.as_slice() else {
        panic!("one authored ul");
    };
    assert!(matches!(
        parent.children.as_slice(),
        [TemplateChildNode::For(_)]
    ));
    roots.push(root);
    let rebuilt = LowerOutput {
        roots,
        analysis,
        diagnostics,
    };
    assert_eq!(rebuilt.roots.len(), 1);
}
