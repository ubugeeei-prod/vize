//! Lossless wire for the untransformed public DOM roots in the frozen S cells.
//!
//! This is deliberately a closed serializer, not an AST printer or digest.
//! Relief patterns are exhaustive. External OXC node structs are non-exhaustive:
//! their patterns require `..`, while every public field at the exact pinned
//! fc702c1fa9f0412d06ec6908b58cd395b826cf7f revision is explicitly retained.
//! Span's private zero-sized alignment marker is outside the public wire.
//! An unfamiliar retained-JS kind,
//! slot error/type/decorator, transformed node, or transformed owner field is a
//! hard refusal: it cannot silently compare equal to an omitted payload. No oxc
//! serialization features are enabled by this external observation helper.
use oxc_ast::ast as js;
use serde_json::{Value, json};
use std::cell::Cell;
use vize_l0::directive::DirectiveKind;
use vize_relief as ast;

pub fn root(root: &vize_atelier_core::RootNode<'_>) -> Value {
    // Absence of `..` also makes accidental legacy-feature expansion a compile
    // error: these S cells intentionally use the ordinary Vue 3 public graph.
    let ast::RootNode {
        children,
        comments,
        helpers,
        components,
        directives,
        hoists,
        imports,
        cached,
        temps,
        source,
        loc,
        transformed,
    } = root;
    assert!(
        !transformed,
        "S root wire requires the actual untransformed parsed root"
    );
    assert!(helpers.is_empty(), "unexpected parsed-root helpers");
    assert!(
        components.is_empty(),
        "unexpected parsed-root component assets"
    );
    assert!(
        directives.is_empty(),
        "unexpected parsed-root directive assets"
    );
    assert!(hoists.is_empty(), "unexpected parsed-root hoists");
    assert!(imports.is_empty(), "unexpected parsed-root imports");
    assert!(
        cached.is_empty(),
        "unexpected parsed-root cached expressions"
    );
    assert_eq!(*temps, 0, "unexpected parsed-root temporary variables");
    json!({"kind":"RootNode", "children":children.iter().map(child).collect::<Vec<_>>(),
        "comments":comments.iter().map(comment).collect::<Vec<_>>(),
        "helpers":[],"components":[],"directives":[],"hoists":[],"imports":[],"cached":[],
        "temps":temps,"source":source,"loc":location(loc),"transformed":transformed})
}

fn location(loc: &ast::SourceLocation) -> Value {
    let ast::SourceLocation { span } = loc;
    let vize_l0::Span { start, end } = span;
    json!({"span":{"start":start,"end":end}})
}
fn child(node: &ast::TemplateChildNode<'_>) -> Value {
    match node {
        ast::TemplateChildNode::Element(node) => element(node),
        ast::TemplateChildNode::Text(node) => text(node),
        ast::TemplateChildNode::Comment(node) => comment(node),
        ast::TemplateChildNode::Interpolation(node) => interpolation(node),
        ast::TemplateChildNode::If(_)
        | ast::TemplateChildNode::IfBranch(_)
        | ast::TemplateChildNode::For(_)
        | ast::TemplateChildNode::TextCall(_)
        | ast::TemplateChildNode::CompoundExpression(_)
        | ast::TemplateChildNode::Hoisted(_) => panic!("S root wire refuses transformed children"),
    }
}
fn element(node: &ast::ElementNode<'_>) -> Value {
    let ast::ElementNode {
        ns,
        tag,
        tag_type,
        props,
        children,
        is_self_closing,
        loc,
        inner_loc,
        hoisted_props_index,
    } = node;
    assert!(
        hoisted_props_index.is_none(),
        "S root wire refuses hoisted element props"
    );
    let ns = match ns {
        ast::Namespace::Html => "Html",
        ast::Namespace::Svg => "Svg",
        ast::Namespace::MathMl => "MathMl",
    };
    let tag_type = match tag_type {
        ast::ElementType::Element => "Element",
        ast::ElementType::Component => "Component",
        ast::ElementType::Slot => "Slot",
        ast::ElementType::Template => "Template",
    };
    json!({"kind":"ElementNode","ns":ns,"tag":tag,"tag_type":tag_type,
        "props":props.iter().map(prop).collect::<Vec<_>>(),
        "children":children.iter().map(child).collect::<Vec<_>>(),
        "is_self_closing":is_self_closing,"loc":location(loc),
        "inner_loc":inner_loc.as_ref().map(location),"hoisted_props_index":null})
}
fn prop(node: &ast::PropNode<'_>) -> Value {
    match node {
        ast::PropNode::Attribute(node) => {
            let ast::AttributeNode {
                name,
                name_loc,
                value,
                loc,
            } = &**node;
            json!({"kind":"AttributeNode","name":name,"name_loc":location(name_loc),
                "value":value.as_ref().map(text),"loc":location(loc)})
        }
        ast::PropNode::Directive(node) => {
            let ast::DirectiveNode {
                name,
                raw_name,
                exp,
                arg,
                modifiers,
                for_parse_result,
                shorthand,
                loc,
            } = &**node;
            json!({"kind":"DirectiveNode","name":name,"raw_name":raw_name,
                "exp":exp.as_ref().map(expression),"arg":arg.as_ref().map(expression),
                "modifiers":modifiers.iter().map(simple).collect::<Vec<_>>(),
                "for_parse_result":for_parse_result.as_ref().map(for_parse),
                "shorthand":shorthand,"loc":location(loc)})
        }
    }
}
fn text(node: &ast::TextNode<'_>) -> Value {
    let ast::TextNode { content, loc } = node;
    json!({"kind":"TextNode","content":content,"loc":location(loc)})
}
fn comment(node: &ast::CommentNode<'_>) -> Value {
    let ast::CommentNode {
        content,
        loc,
        kind,
        directive,
    } = node;
    let kind = match kind {
        ast::CommentKind::Html => "Html",
        ast::CommentKind::InTag => "InTag",
    };
    let directive = directive.map(|kind| match kind {
        DirectiveKind::Todo => "Todo",
        DirectiveKind::Fixme => "Fixme",
        DirectiveKind::Expected => "Expected",
        DirectiveKind::Docs => "Docs",
        DirectiveKind::IgnoreStart => "IgnoreStart",
        DirectiveKind::IgnoreEnd => "IgnoreEnd",
        DirectiveKind::Level => "Level",
        DirectiveKind::Deprecated => "Deprecated",
        DirectiveKind::DevOnly => "DevOnly",
        DirectiveKind::Forget => "Forget",
        DirectiveKind::Unknown => "Unknown",
    });
    json!({"kind":"CommentNode","content":content,"loc":location(loc),
        "comment_kind":kind,"directive":directive})
}
fn interpolation(node: &ast::InterpolationNode<'_>) -> Value {
    let ast::InterpolationNode { content, loc } = node;
    json!({"kind":"InterpolationNode","content":expression(content),"loc":location(loc)})
}
fn expression(node: &ast::ExpressionNode<'_>) -> Value {
    match node {
        ast::ExpressionNode::Simple(node) => simple(node),
        ast::ExpressionNode::Compound(_) => {
            panic!("S root wire refuses transformed compound expressions")
        }
    }
}
fn simple(node: &ast::SimpleExpressionNode<'_>) -> Value {
    let ast::SimpleExpressionNode {
        content,
        is_static,
        const_type,
        loc,
        js_ast,
        hoisted,
        identifiers,
        is_handler_key,
        is_ref_transformed,
    } = node;
    assert!(
        hoisted.is_none(),
        "S root wire refuses a hoisted expression"
    );
    let const_type = match const_type {
        ast::ConstantType::NotConstant => "NotConstant",
        ast::ConstantType::CanSkipPatch => "CanSkipPatch",
        ast::ConstantType::CanCache => "CanCache",
        ast::ConstantType::CanStringify => "CanStringify",
    };
    let retained = js_ast.as_ref().map(|retained| {
        let ast::RetainedJsAst { ast, raw } = retained;
        assert_eq!(
            *raw, *content,
            "retained JS bytes no longer describe the returned expression"
        );
        let payload = match ast {
            ast::RetainedJsAstKind::Expression(node) => {
                json!({"kind":"Expression","ast":js_expression(node)})
            }
            ast::RetainedJsAstKind::SlotBindings(Ok(node)) => {
                json!({"kind":"SlotBindings","result":{"kind":"Ok","parameters":parameters(node)}})
            }
            ast::RetainedJsAstKind::SlotBindings(Err(_)) => panic!(
                "S root wire refuses retained slot diagnostics outside the frozen valid cells"
            ),
        };
        json!({"raw":raw,"payload":payload})
    });
    json!({"kind":"SimpleExpressionNode","content":content,"is_static":is_static,
        "const_type":const_type,"loc":location(loc),"js_ast":retained,"hoisted":null,
        "identifiers":identifiers.as_ref().map(|names| names.iter().copied().collect::<Vec<_>>()),
        "is_handler_key":is_handler_key,"is_ref_transformed":is_ref_transformed})
}
fn for_parse(node: &ast::ForParseResult<'_>) -> Value {
    let ast::ForParseResult {
        source,
        value,
        key,
        index,
        finalized,
        match_scope,
    } = node;
    json!({"source":expression(source),"value":value.as_ref().map(expression),
        "key":key.as_ref().map(expression),"index":index.as_ref().map(expression),
        "finalized":finalized,"match_scope":match_scope})
}

fn js_node(
    kind: &str,
    node_id: &Cell<oxc_syntax::node::NodeId>,
    span: &oxc_span::Span,
    fields: Value,
) -> Value {
    let oxc_span::Span { start, end, .. } = span;
    let mut result = fields.as_object().expect("typed JS field object").clone();
    assert!(result.insert("kind".into(), json!(kind)).is_none());
    assert!(
        result
            .insert("node_id".into(), json!(node_id.get().index()))
            .is_none()
    );
    assert!(
        result
            .insert("span".into(), json!({"start":start,"end":end}))
            .is_none()
    );
    Value::Object(result)
}
fn identifier_name(node: &js::IdentifierName<'_>) -> Value {
    let js::IdentifierName {
        node_id,
        span,
        name,
        ..
    } = node;
    js_node(
        "IdentifierName",
        node_id,
        span,
        json!({"name":name.as_str()}),
    )
}
fn binding_identifier(node: &js::BindingIdentifier<'_>) -> Value {
    let js::BindingIdentifier {
        node_id,
        span,
        name,
        symbol_id,
        ..
    } = node;
    js_node(
        "BindingIdentifier",
        node_id,
        span,
        json!({"name":name.as_str(),
        "symbol_id":symbol_id.get().map(|id| id.index())}),
    )
}
fn js_expression(node: &js::Expression<'_>) -> Value {
    match node {
        js::Expression::Identifier(node) => {
            let js::IdentifierReference {
                node_id,
                span,
                name,
                reference_id,
                ..
            } = &**node;
            js_node(
                "IdentifierReference",
                node_id,
                span,
                json!({"name":name.as_str(),
                "reference_id":reference_id.get().map(|id| id.index())}),
            )
        }
        js::Expression::NumericLiteral(node) => {
            let js::NumericLiteral {
                node_id,
                span,
                value,
                raw,
                base,
                ..
            } = &**node;
            let base = match base {
                oxc_syntax::number::NumberBase::Float => "Float",
                oxc_syntax::number::NumberBase::Decimal => "Decimal",
                oxc_syntax::number::NumberBase::Binary => "Binary",
                oxc_syntax::number::NumberBase::Octal => "Octal",
                oxc_syntax::number::NumberBase::Hex => "Hex",
            };
            // Preserve every f64 bit, including -0 and nonfinite encodings,
            // without a JSON float or a text-format rounding comparison.
            js_node(
                "NumericLiteral",
                node_id,
                span,
                json!({"value_bits_u64":value.to_bits().to_string(),
                "raw":raw.as_ref().map(|raw| raw.as_str()),"base":base}),
            )
        }
        js::Expression::BooleanLiteral(node) => {
            let js::BooleanLiteral {
                node_id,
                span,
                value,
                ..
            } = &**node;
            js_node("BooleanLiteral", node_id, span, json!({"value":value}))
        }
        js::Expression::NullLiteral(node) => {
            let js::NullLiteral { node_id, span, .. } = &**node;
            js_node("NullLiteral", node_id, span, json!({}))
        }
        js::Expression::StringLiteral(node) => {
            let js::StringLiteral {
                node_id,
                span,
                value,
                raw,
                lone_surrogates,
                ..
            } = &**node;
            js_node(
                "StringLiteral",
                node_id,
                span,
                json!({"value":value.as_str(),
                "raw":raw.as_ref().map(|raw| raw.as_str()),"lone_surrogates":lone_surrogates}),
            )
        }
        js::Expression::StaticMemberExpression(node) => {
            let js::StaticMemberExpression {
                node_id,
                span,
                object,
                property,
                optional,
                ..
            } = &**node;
            js_node(
                "StaticMemberExpression",
                node_id,
                span,
                json!({"object":js_expression(object),
                "property":identifier_name(property),"optional":optional}),
            )
        }
        js::Expression::BinaryExpression(node) => {
            let js::BinaryExpression {
                node_id,
                span,
                left,
                operator,
                right,
                ..
            } = &**node;
            js_node(
                "BinaryExpression",
                node_id,
                span,
                json!({"left":js_expression(left),
                "operator":operator.as_str(),"right":js_expression(right)}),
            )
        }
        js::Expression::LogicalExpression(node) => {
            let js::LogicalExpression {
                node_id,
                span,
                left,
                operator,
                right,
                ..
            } = &**node;
            js_node(
                "LogicalExpression",
                node_id,
                span,
                json!({"left":js_expression(left),
                "operator":operator.as_str(),"right":js_expression(right)}),
            )
        }
        js::Expression::ConditionalExpression(node) => {
            let js::ConditionalExpression {
                node_id,
                span,
                test,
                consequent,
                alternate,
                ..
            } = &**node;
            js_node(
                "ConditionalExpression",
                node_id,
                span,
                json!({"test":js_expression(test),
                "consequent":js_expression(consequent),"alternate":js_expression(alternate)}),
            )
        }
        js::Expression::ParenthesizedExpression(node) => {
            let js::ParenthesizedExpression {
                node_id,
                span,
                expression,
                ..
            } = &**node;
            js_node(
                "ParenthesizedExpression",
                node_id,
                span,
                json!({"expression":js_expression(expression)}),
            )
        }
        js::Expression::SequenceExpression(node) => {
            let js::SequenceExpression {
                node_id,
                span,
                expressions,
                ..
            } = &**node;
            js_node(
                "SequenceExpression",
                node_id,
                span,
                json!({"expressions":expressions.iter().map(js_expression).collect::<Vec<_>>()}),
            )
        }
        _ => panic!("S root wire refuses an unreviewed retained JavaScript expression kind"),
    }
}
fn parameters(node: &js::FormalParameters<'_>) -> Value {
    let js::FormalParameters {
        node_id,
        span,
        kind,
        items,
        rest,
        ..
    } = node;
    let kind = match kind {
        js::FormalParameterKind::FormalParameter => "FormalParameter",
        js::FormalParameterKind::UniqueFormalParameters => "UniqueFormalParameters",
        js::FormalParameterKind::ArrowFormalParameters => "ArrowFormalParameters",
        js::FormalParameterKind::Signature => "Signature",
    };
    js_node(
        "FormalParameters",
        node_id,
        span,
        json!({"parameter_kind":kind,
        "items":items.iter().map(parameter).collect::<Vec<_>>(),
        "rest":rest.as_ref().map(|node| parameter_rest(node))}),
    )
}
fn parameter(node: &js::FormalParameter<'_>) -> Value {
    let js::FormalParameter {
        node_id,
        span,
        decorators,
        pattern,
        type_annotation,
        initializer,
        optional,
        accessibility,
        readonly,
        r#override,
        ..
    } = node;
    assert!(
        decorators.is_empty(),
        "S root wire refuses decorated slot parameters"
    );
    assert!(
        type_annotation.is_none(),
        "S root wire refuses typed slot parameters outside frozen cells"
    );
    let accessibility = accessibility.map(|value| match value {
        js::TSAccessibility::Private => "Private",
        js::TSAccessibility::Protected => "Protected",
        js::TSAccessibility::Public => "Public",
    });
    js_node(
        "FormalParameter",
        node_id,
        span,
        json!({"decorators":[],
        "pattern":binding_pattern(pattern),"type_annotation":null,
        "initializer":initializer.as_ref().map(|node| js_expression(node)),
        "optional":optional,"accessibility":accessibility,"readonly":readonly,"override":r#override}),
    )
}
fn parameter_rest(node: &js::FormalParameterRest<'_>) -> Value {
    let js::FormalParameterRest {
        node_id,
        span,
        decorators,
        rest,
        type_annotation,
        ..
    } = node;
    assert!(
        decorators.is_empty(),
        "S root wire refuses decorated rest parameters"
    );
    assert!(
        type_annotation.is_none(),
        "S root wire refuses typed rest parameters outside frozen cells"
    );
    js_node(
        "FormalParameterRest",
        node_id,
        span,
        json!({"decorators":[],
        "rest":binding_rest(rest),"type_annotation":null}),
    )
}
fn binding_pattern(node: &js::BindingPattern<'_>) -> Value {
    match node {
        js::BindingPattern::BindingIdentifier(node) => binding_identifier(node),
        js::BindingPattern::ObjectPattern(node) => {
            let js::ObjectPattern {
                node_id,
                span,
                properties,
                rest,
                ..
            } = &**node;
            js_node(
                "ObjectPattern",
                node_id,
                span,
                json!({
                "properties":properties.iter().map(binding_property).collect::<Vec<_>>(),
                "rest":rest.as_ref().map(|node| binding_rest(node))}),
            )
        }
        js::BindingPattern::ArrayPattern(node) => {
            let js::ArrayPattern {
                node_id,
                span,
                elements,
                rest,
                ..
            } = &**node;
            js_node(
                "ArrayPattern",
                node_id,
                span,
                json!({
                "elements":elements.iter().map(|node| node.as_ref().map(binding_pattern)).collect::<Vec<_>>(),
                "rest":rest.as_ref().map(|node| binding_rest(node))}),
            )
        }
        js::BindingPattern::AssignmentPattern(node) => {
            let js::AssignmentPattern {
                node_id,
                span,
                left,
                right,
                ..
            } = &**node;
            js_node(
                "AssignmentPattern",
                node_id,
                span,
                json!({
                "left":binding_pattern(left),"right":js_expression(right)}),
            )
        }
    }
}
fn binding_property(node: &js::BindingProperty<'_>) -> Value {
    let js::BindingProperty {
        node_id,
        span,
        key,
        value,
        shorthand,
        computed,
        ..
    } = node;
    let key = match key {
        js::PropertyKey::StaticIdentifier(node) => identifier_name(node),
        _ => panic!("S root wire refuses an unreviewed slot binding property key"),
    };
    js_node(
        "BindingProperty",
        node_id,
        span,
        json!({"key":key,
        "value":binding_pattern(value),"shorthand":shorthand,"computed":computed}),
    )
}
fn binding_rest(node: &js::BindingRestElement<'_>) -> Value {
    let js::BindingRestElement {
        node_id,
        span,
        argument,
        ..
    } = node;
    js_node(
        "BindingRestElement",
        node_id,
        span,
        json!({"argument":binding_pattern(argument)}),
    )
}
