//! Current-IR controls for the separately frozen classic-map Babel packet.

use super::{BooleanBindings, JsxComponent, JsxL2Ir, JsxRoot, VIZE, native_client_vdom};
use oxc_ast::ast::{Expression, Statement};
use oxc_ast_visit::{Visit, walk};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use vize_l0::Allocator;
use vize_l2::{
    artifact::validate_current,
    component::{ComponentDef, Exec},
    expr::ExprRef,
    op::{Op, Region},
};

fn lower<'a>(arena: &'a Allocator, source: &str, native: bool) -> ComponentDef<'a> {
    lower_with_scoping(arena, source, native, true)
}

fn lower_with_scoping<'a>(
    arena: &'a Allocator,
    source: &str,
    native: bool,
    semantic: bool,
) -> ComponentDef<'a> {
    let source = arena.alloc_str(source);
    let parse = Allocator::default();
    let parsed = Parser::new(parse.as_oxc(), source, SourceType::tsx()).parse();
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    let scopes = semantic.then(|| {
        let semantic = SemanticBuilder::new().build(&parsed.program);
        assert!(
            semantic.diagnostics.is_empty(),
            "{:?}",
            semantic.diagnostics
        );
        semantic.semantic.into_scoping()
    });
    let root = parsed
        .program
        .body
        .iter()
        .find_map(|statement| {
            let Statement::VariableDeclaration(declaration) = statement else {
                return None;
            };
            declaration.declarations.iter().find_map(|declaration| {
                let Expression::JSXElement(root) = declaration.init.as_ref()? else {
                    return None;
                };
                Some(root)
            })
        })
        .unwrap();
    let booleans = BooleanBindings::collect(&parsed.program, scopes.as_ref());
    let file = JsxL2Ir {
        source,
        scoping: scopes.as_ref(),
        booleans: &booleans,
    };
    let component = JsxComponent {
        name: Some("App"),
        exec: Exec::ReRender,
    };
    let def = if native {
        native_client_vdom::lower_component(arena, &file, &VIZE, component, JsxRoot::Element(root))
    } else {
        super::lower_component(arena, &file, &VIZE, component, JsxRoot::Element(root))
    }
    .unwrap();
    assert_eq!(validate_current(&def.body).unwrap(), def.op_count);
    // `parse`, its Program and Scoping are dropped before inspecting output.
    def
}

fn children<'o, 'a>(def: &'o ComponentDef<'a>) -> &'o Region<'a> {
    match def.body.root.ops.as_slice() {
        [Op::Element(owner)] => &owner.children,
        [Op::Component(owner)] => &owner.children,
        _ => panic!("one owning JSX root"),
    }
}

#[test]
fn actual_native_policy_preserves_callback_owners_and_neutral_policy_keeps_legacy_for() {
    for callback in [
        "function(value) { return <i data-index={arguments[1]}>{arguments[2].length}</i>; }",
        "function(value) { 'use strict'; return <i data-this={this}>{value}</i>; }",
        "function callback(value) { return <i data-self={callback}>{value}</i>; }",
        "function(value) { return <i data-target={new.target}>{value}</i>; }",
        "function(value) { return <i data-capture={(() => arguments[1] + String(this))()}>{value}</i>; }",
        "function callback(value) { return <i data-capture={(() => [callback, new.target])()}>{value}</i>; }",
        "function callback(value) { return <i data-capture={(function nested() { return callback; })()}>{value}</i>; }",
        "function(value = arguments[1]) { return <i>{value}</i>; }",
    ] {
        let call = format!("rows.map({callback})");
        for (tag, before, after) in [("ul", "", ""), ("Local", "<b>before</b>", "<b>after</b>")] {
            let source = format!(
                "const callback = 'outer'; const App = <{tag}>{before}{{{call}}}{after}</{tag}>;"
            );
            let arena = Allocator::default();
            let neutral = lower(&arena, &source, false);
            assert!(
                children(&neutral)
                    .ops
                    .iter()
                    .any(|op| matches!(op, Op::For(_))),
                "{source}"
            );
            let native = lower(&arena, &source, true);
            let host = children(&native)
                .ops
                .iter()
                .find_map(|op| match op {
                    Op::RenderExpr(host) => Some(host),
                    _ => None,
                })
                .unwrap();
            assert_eq!(host.expression.source(), call);
            assert_eq!(host.regions.len(), 1);
            let start = source.find(&call).unwrap();
            assert_eq!(
                host.expression.span(),
                vize_l0::Span::new(start as u32, (start + call.len()) as u32)
            );
            let ExprRef::Js(retained) = host.expression else {
                panic!("retained original call");
            };
            let Expression::CallExpression(retained_call) = retained.ast else {
                panic!("original call AST");
            };
            let Some(Expression::FunctionExpression(callback)) = retained_call
                .arguments
                .first()
                .and_then(|argument| argument.as_expression())
            else {
                panic!("classic callback");
            };
            assert!(
                callback.scope_id.get().is_some(),
                "original semantic scope ID survives clone"
            );
            assert_eq!(
                native.op_count, neutral.op_count,
                "host replaces For without shifting owned child IDs"
            );
        }
    }
}

#[test]
fn independent_nested_owners_shadows_arrows_and_plain_classic_callbacks_remain_structural() {
    for callback in [
        "function(value, index) { return <i data-index={index}>{value}</i>; }",
        "function(value) { return <i data-inner={(function inner() { return [this, arguments.length, new.target]; })()}>{value}</i>; }",
        "function callback(value) { return <i data-shadow={(callback => callback.name)({name:'shadow'})}>{value}</i>; }",
        "(value, index) => <i data-outer={arguments[0]}>{value}:{index}</i>",
        "function(value) { return <i data-class={class { field = () => this; static { this.value = 1; } method() { return [this, arguments, new.target]; } }}>{value}</i>; }",
        "function(value) { return <i data-method={({ method() { return [this, arguments, new.target]; } })}>{value}</i>; }",
    ] {
        let source = format!("const App = <ul>{{rows.map({callback})}}</ul>;");
        let arena = Allocator::default();
        let native = lower(&arena, &source, true);
        assert!(
            matches!(children(&native).ops.as_slice(), [Op::For(_)]),
            "{source}"
        );
        let neutral = lower(&arena, &source, false);
        assert_eq!(
            vize_l2::dump::Page::of(&native.body.root.ops),
            vize_l2::dump::Page::of(&neutral.body.root.ops)
        );
    }
}

#[test]
fn class_computed_keys_keep_surrounding_owner_while_initializers_keep_their_own() {
    for expression in [
        "class { [this.key]() {} }",
        "class { [arguments[1]] = 1; }",
        "class extends (new.target || Base) {}",
        "class { [(() => arguments[1])()]() {} }",
        "({ [this.key]() { return arguments; } })",
        "({ [arguments[1]]() { return this; } })",
    ] {
        let source = format!(
            "const App = <ul>{{rows.map(function(value) {{ return <i data-class={{{expression}}}>{{value}}</i>; }})}}</ul>;"
        );
        let arena = Allocator::default();
        let def = lower(&arena, &source, true);
        assert!(
            matches!(children(&def).ops.as_slice(), [Op::RenderExpr(_)]),
            "{source}"
        );
    }
}

#[test]
fn typed_scope_sensitive_structural_callback_is_explicitly_unfixed_without_new_refusal() {
    let source = "const App = <ul>{rows.map(function(value: Item) { return <i data-index={arguments[1]}>{value}</i>; })}</ul>;";
    let arena = Allocator::default();
    for native in [false, true] {
        let def = lower(&arena, source, native);
        assert!(matches!(children(&def).ops.as_slice(), [Op::For(_)]));
    }
}

#[test]
fn complete_original_receiver_and_existing_this_arg_calls_remain_authored_hosts() {
    for (call, newly_retained) in [
        (
            "getRows().map(function(value) { return <i data-owner={this}>{arguments[1]}</i>; })",
            true,
        ),
        (
            "getRows().map(function(value) { return <i data-owner={this}>{arguments[1]}</i>; }, { label: 'receiver' })",
            false,
        ),
    ] {
        let source = format!("const App = <ul>{{{call}}}</ul>;");
        let arena = Allocator::default();
        let native = lower(&arena, &source, true);
        let [Op::RenderExpr(host)] = children(&native).ops.as_slice() else {
            panic!("whole original call");
        };
        assert_eq!(host.expression.source(), call);
        let neutral = lower(&arena, &source, false);
        if newly_retained {
            assert!(matches!(children(&neutral).ops.as_slice(), [Op::For(_)]));
        } else {
            assert_eq!(
                vize_l2::dump::Page::of(&native.body.root.ops),
                vize_l2::dump::Page::of(&neutral.body.root.ops)
            );
        }
    }
}

#[test]
fn missing_original_ids_use_only_conservative_host_retention_and_neutral_typed_routes_stay_old() {
    for callback in [
        "function callback(value) { return <i data-self={callback}>{value}</i>; }",
        "function callback(value) { return <i data-shadow={(callback => callback)('shadow')}>{value}</i>; }",
        "function(value) { return <i data-index={arguments[1]}>{value}</i>; }",
    ] {
        let source = format!("const App = <ul>{{rows.map({callback})}}</ul>;");
        let arena = Allocator::default();
        let native = lower_with_scoping(&arena, &source, true, false);
        assert!(matches!(
            children(&native).ops.as_slice(),
            [Op::RenderExpr(_)]
        ));
        let neutral = lower_with_scoping(&arena, &source, false, false);
        assert!(matches!(children(&neutral).ops.as_slice(), [Op::For(_)]));
    }
    let arena = Allocator::default();
    let typed = lower_with_scoping(
        &arena,
        "const App = <ul>{rows.map(function callback(value: Item) { return <i data-self={callback}>{value}</i>; })}</ul>;",
        true,
        false,
    );
    assert!(matches!(children(&typed).ops.as_slice(), [Op::For(_)]));
}

#[test]
fn host_retains_original_named_self_reference_ids_not_equal_spelling_outer_binding() {
    struct References(Option<oxc_syntax::symbol::SymbolId>, usize);
    impl<'a> Visit<'a> for References {
        fn visit_function(
            &mut self,
            function: &oxc_ast::ast::Function<'a>,
            flags: oxc_syntax::scope::ScopeFlags,
        ) {
            self.0 = function.id.as_ref().and_then(|id| id.symbol_id.get());
            walk::walk_function(self, function, flags);
        }
        fn visit_identifier_reference(
            &mut self,
            reference: &oxc_ast::ast::IdentifierReference<'a>,
        ) {
            if reference.name == "callback" {
                assert!(reference.reference_id.get().is_some());
                self.1 += 1;
            }
        }
    }
    let arena = Allocator::default();
    let def = lower(
        &arena,
        "const callback = 'outer'; const App = <ul>{rows.map(function callback(value) { return <i data-self={callback}>{value}</i>; })}</ul>;",
        true,
    );
    let [Op::RenderExpr(host)] = children(&def).ops.as_slice() else {
        panic!("retained host");
    };
    let ExprRef::Js(expression) = host.expression else {
        panic!("JS");
    };
    let mut references = References(None, 0);
    references.visit_expression(expression.ast);
    assert!(references.0.is_some());
    assert_eq!(references.1, 1);
}

#[test]
fn original_symbols_distinguish_private_self_outer_and_shadowed_references() {
    let arena = Allocator::default();
    let source = "const callback = 'outer'; const App = <ul>{rows.map(function callback(value) { return <i data-direct={callback} data-nested={(function nested() { return callback; })()} data-shadow={(callback => callback)('shadow')}>{value}</i>; })}</ul>;";
    let parsed = Parser::new(arena.as_oxc(), source, SourceType::tsx()).parse();
    assert!(parsed.diagnostics.is_empty());
    let scopes = SemanticBuilder::new()
        .build(&parsed.program)
        .semantic
        .into_scoping();
    struct Symbols<'s> {
        scopes: &'s oxc_semantic::Scoping,
        private: Option<oxc_syntax::symbol::SymbolId>,
        same: usize,
        shadow: usize,
    }
    impl<'a> Visit<'a> for Symbols<'_> {
        fn visit_function(
            &mut self,
            function: &oxc_ast::ast::Function<'a>,
            flags: oxc_syntax::scope::ScopeFlags,
        ) {
            if let Some(id) = &function.id
                && id.name == "callback"
            {
                self.private = id.symbol_id.get();
            }
            walk::walk_function(self, function, flags);
        }
        fn visit_identifier_reference(
            &mut self,
            reference: &oxc_ast::ast::IdentifierReference<'a>,
        ) {
            if reference.name == "callback" {
                let symbol = self
                    .scopes
                    .get_reference(reference.reference_id.get().unwrap())
                    .symbol_id();
                assert!(symbol.is_some());
                if symbol == self.private {
                    self.same += 1;
                } else {
                    self.shadow += 1;
                }
            }
        }
    }
    let mut symbols = Symbols {
        scopes: &scopes,
        private: None,
        same: 0,
        shadow: 0,
    };
    symbols.visit_program(&parsed.program);
    assert!(symbols.private.is_some());
    assert_eq!((symbols.same, symbols.shadow), (2, 1));
    let root_scope = scopes.root_scope_id();
    let outer = scopes.get_binding(root_scope, "callback".into()).unwrap();
    assert_ne!(Some(outer), symbols.private);
}
