//! Lowering JSX control-flow expression children into Vize structural relief
//! nodes (v-if / v-for) instead of plain text interpolation.
//!
//! Idiomatic JSX control flow is written as an expression child:
//!
//! ```jsx
//! {boolean && <X/>}          // -> single-branch IfNode
//! {value && <X/>}            // -> scoped If with a falsy-value branch
//! {cond ? <A/> : <B/>}       // -> two-branch IfNode
//! {items.map((i) => <li/>)}  // -> ForNode (v-for)
//! ```
//!
//! Shared transforms consume the pre-built If/For nodes. Unrecognized shapes
//! still use interpolation; logical-and keeps its falsy primitive result.

use oxc_ast::ast::{
    ArrowFunctionExpression, CallExpression, ConditionalExpression, Expression, Function,
    JSXElement, JSXExpression, JSXFragment, LogicalOperator, Statement,
};
use oxc_span::{GetSpan, Span};
use vize_relief::{
    ExpressionNode, ForNode, ForParseResult, IfBranchNode, IfNode, TemplateChildNode,
};

use super::{Lowerer, boxed_in};

pub(crate) fn root_profile_is_supported(
    root: vize_l1_to_l2::framework::vue::jsx::JsxRoot<'_, '_>,
) -> bool {
    match root {
        vize_l1_to_l2::framework::vue::jsx::JsxRoot::Element(element) => {
            callback_scope::supports_root(element)
        }
        vize_l1_to_l2::framework::vue::jsx::JsxRoot::Fragment(_) => false,
    }
}

pub(crate) fn root_profile_tag_is_supported(
    root: vize_l1_to_l2::framework::vue::jsx::JsxRoot<'_, '_>,
) -> bool {
    match root {
        vize_l1_to_l2::framework::vue::jsx::JsxRoot::Element(element) => {
            callback_scope::supports_tag(element)
        }
        vize_l1_to_l2::framework::vue::jsx::JsxRoot::Fragment(_) => false,
    }
}

mod callback_scope;

impl<'a, 'm, 's: 'a> Lowerer<'a, 'm, 's> {
    /// Try to lower an expression child as JSX control flow (`&&`, `?:`, or
    /// `.map(...)`). Returns `Some` when a pattern is recognized, otherwise
    /// `None` so the caller falls back to plain interpolation.
    pub(crate) fn lower_control_flow_child(
        &mut self,
        expr: &JSXExpression<'_>,
        container_span: Span,
    ) -> Option<TemplateChildNode<'a>> {
        // A `JSXExpression` inherits every `Expression` variant; the empty case
        // never reaches here.
        let expr = jsx_expression_as_expression(expr)?;
        self.lower_control_flow_expr(expr, container_span)
    }

    /// Lower an arbitrary expression as JSX control flow (`&&`, `?:`, `.map`)
    /// against `container_span`, or `None` when it is not a recognized pattern.
    /// Shared with slot-body lowering ([`super::slot`]) so a `.map`/conditional
    /// rendered inside a slot reuses the same If/For relief lowering.
    pub(crate) fn lower_control_flow_expr(
        &mut self,
        expr: &Expression<'_>,
        container_span: Span,
    ) -> Option<TemplateChildNode<'a>> {
        match unwrap_parens(expr) {
            Expression::JSXElement(_) | Expression::JSXFragment(_) => {
                self.lower_jsx_expression(expr)
            }
            Expression::LogicalExpression(logical) => {
                if logical.operator != LogicalOperator::And {
                    // `||` / `??` are value coalescing, not conditional
                    // rendering — leave them to interpolation.
                    return None;
                }
                let branch_child = self.lower_jsx_expression(&logical.right)?;
                Some(self.lower_logical_and(logical, branch_child, container_span))
            }
            Expression::ConditionalExpression(conditional) => {
                self.lower_conditional(conditional, container_span)
            }
            Expression::CallExpression(call) => self.lower_map_call(call, container_span),
            _ => None,
        }
    }

    /// `test ? consequent : alternate` -> a multi-branch `IfNode`, but only if at
    /// least one arm is JSX (otherwise it is an ordinary value expression that
    /// belongs in interpolation).
    ///
    /// A nested ternary in the alternate (`a ? <A/> : b ? <B/> : <C/>`) is the
    /// idiomatic JSX `v-else-if` chain, so it is flattened into the *same*
    /// `IfNode` as additional condition-carrying branches rather than nested as
    /// a child. That matches the `if / else if / else` shape both the SSR and
    /// client codegen already lower, and — critically — avoids re-slicing the
    /// nested ternary's raw source into an interpolation expression, which is
    /// invalid JS (`{a ? <A/> : ...}` embeds JSX in a string) and crashes the
    /// client transform.
    fn lower_conditional(
        &mut self,
        conditional: &ConditionalExpression<'_>,
        container_span: Span,
    ) -> Option<TemplateChildNode<'a>> {
        if !self.conditional_has_jsx_arm(conditional) {
            return None;
        }

        let mut if_node = IfNode::new(self.bump(), self.mapper().location(container_span));
        self.push_conditional_branches(&mut if_node, conditional);
        Some(TemplateChildNode::If(self.boxed(if_node)))
    }

    /// Whether a conditional renders JSX in either arm (recursing through a
    /// nested ternary alternate), i.e. it is conditional *rendering* and not a
    /// plain value expression. A bare-value ternary (`a ? x : y`) stays
    /// interpolation, preserving today's behavior.
    fn conditional_has_jsx_arm(&self, conditional: &ConditionalExpression<'_>) -> bool {
        if is_jsx(unwrap_parens(&conditional.consequent)) {
            return true;
        }
        match unwrap_parens(&conditional.alternate) {
            Expression::ConditionalExpression(nested) => self.conditional_has_jsx_arm(nested),
            other => is_jsx(other),
        }
    }

    /// Append the `if` / `else if` / `else` branches of a (possibly nested)
    /// ternary to `if_node`. The first call contributes the `if` branch; a
    /// nested ternary alternate recurses to contribute `else if` branches; a
    /// non-ternary alternate becomes the final condition-less `else` branch.
    fn push_conditional_branches(
        &mut self,
        if_node: &mut IfNode<'a>,
        conditional: &ConditionalExpression<'_>,
    ) {
        // Condition-carrying branch for `test`.
        let consequent_child = self.lower_branch_child(&conditional.consequent);
        let condition = self.dyn_expr(conditional.test.span());
        let mut branch = IfBranchNode::new(
            self.bump(),
            Some(condition),
            self.mapper().location(conditional.consequent.span()),
        );
        branch.children.push(consequent_child);
        if_node.branches.push(branch);

        // Flatten a nested ternary alternate into further `else if` branches;
        // otherwise emit the terminal `else` branch.
        match unwrap_parens(&conditional.alternate) {
            Expression::ConditionalExpression(nested) => {
                self.push_conditional_branches(if_node, nested);
            }
            _ => {
                let alternate_child = self.lower_branch_child(&conditional.alternate);
                let mut else_branch = IfBranchNode::new(
                    self.bump(),
                    None,
                    self.mapper().location(conditional.alternate.span()),
                );
                else_branch.children.push(alternate_child);
                if_node.branches.push(else_branch);
            }
        }
    }

    /// `<expr>.map((value, index) => <jsx/>)` -> `ForNode`.
    fn lower_map_call(
        &mut self,
        call: &CallExpression<'_>,
        container_span: Span,
    ) -> Option<TemplateChildNode<'a>> {
        // Callee must be `<object>.map` (a static member, not computed/optional).
        let Expression::StaticMemberExpression(member) = unwrap_parens(&call.callee) else {
            return None;
        };
        if member.property.name.as_str() != "map" || member.optional {
            return None;
        }
        // Exactly one argument: the mapping callback.
        if call.arguments.len() != 1 {
            return None;
        }
        let argument = call.arguments.first()?.as_expression()?;
        let callback = unwrap_parens(argument);
        let refusal = map_callback_refusal(callback);
        if self.retains_native_map_callbacks()
            && let Some(child) = self.retained_map_call(call, callback, refusal.is_none())
        {
            return Some(child);
        }
        if let Some(message) = refusal {
            if super::child::contains_jsx(argument) {
                self.reject(call.span, message);
            }
            return None;
        }
        // The callback's params (value, index) and returned JSX.
        let (params, body_jsx_child) = match callback {
            Expression::ArrowFunctionExpression(arrow) => {
                (&arrow.params, self.arrow_return_child(arrow)?)
            }
            Expression::FunctionExpression(func) => {
                (&func.params, self.function_return_child(func)?)
            }
            _ => return None,
        };

        let source = self.dyn_expr(member.object.span());

        // param0 -> value alias, param1 -> key alias (renderList's 2nd callback
        // param is the index). Build each alias from the binding pattern span.
        let value_alias = params
            .items
            .first()
            .map(|p| self.dyn_expr(p.pattern.span()));
        let key_alias = params.items.get(1).map(|p| self.dyn_expr(p.pattern.span()));

        // `ForParseResult` is not read by codegen, but must be a valid struct.
        let parse_result = ForParseResult::new(
            self.dyn_expr(member.object.span()),
            params
                .items
                .first()
                .map(|p| self.dyn_expr(p.pattern.span())),
            params.items.get(1).map(|p| self.dyn_expr(p.pattern.span())),
            None,
        );

        let mut children = self.vec();
        children.push(body_jsx_child);

        let for_node = ForNode {
            source,
            value_alias,
            key_alias,
            object_index_alias: None,
            parse_result,
            children,
            loc: self.mapper().location(container_span),
        };
        Some(TemplateChildNode::For(self.boxed(for_node)))
    }

    /// Preserve the actual callback boundary and call receiver, with one JSX return.
    fn retained_map_call(
        &mut self,
        call: &CallExpression<'_>,
        callback: &Expression<'_>,
        structural: bool,
    ) -> Option<TemplateChildNode<'a>> {
        if call.optional {
            return None;
        }
        let scopes = self.scoping()?;
        let (params, prefix, returned) = match callback {
            Expression::FunctionExpression(function)
                if !function.r#async
                    && !function.generator
                    && (!structural || callback_scope::requires_owner(call, Some(scopes))) =>
            {
                let [prefix @ .., Statement::ReturnStatement(returned)] =
                    function.body.as_ref()?.statements.as_slice()
                else {
                    return None;
                };
                if callback_scope::helper_binding_collision(function, scopes) {
                    return None;
                }
                (&function.params, prefix, returned.argument.as_ref()?)
            }
            Expression::ArrowFunctionExpression(arrow)
                if !arrow.r#async && !structural && arrow.scope_id.get().is_some() =>
            {
                let (prefix, returned) = match arrow.body.statements.as_slice() {
                    [Statement::ExpressionStatement(statement)] if arrow.expression => {
                        (&[][..], &statement.expression)
                    }
                    [prefix @ .., Statement::ReturnStatement(returned)] if !arrow.expression => {
                        (prefix, returned.argument.as_ref()?)
                    }
                    _ => return None,
                };
                (&arrow.params, prefix, returned)
            }
            _ => return None,
        };
        let Expression::JSXElement(element) = unwrap_parens(returned) else {
            return None;
        };
        if !callback_scope::single_render_hole(call, params, prefix)
            || !callback_scope::supports_element(element)
        {
            return None;
        }
        if (!structural && callback_scope::module_render_parameter_reference(scopes))
            || self.module_helper_binding_collision()
            || !self.call_root_is_supported()
        {
            return None;
        }
        let body = boxed_in(self.bump(), self.lower_element_node(element));
        // Core captures the actual payload identity through from_ref(...).addr()
        // while this Box is still here; moving the handle does not move it.
        self.attach_call_envelope(&body, call.span);
        self.mark_retained_map_callback();
        Some(TemplateChildNode::Element(body))
    }

    fn module_helper_binding_collision(&mut self) -> bool {
        if let Some(collision) = self.retained_map_module_helper_collision {
            return collision;
        }
        let collision = self
            .scoping()
            .is_none_or(callback_scope::module_helper_binding_collision);
        // Scoping belongs to the original immutable module. This cache remains
        // valid across roots, including roots which keep structural lowering.
        self.retained_map_module_helper_collision = Some(collision);
        collision
    }

    /// Returned JSX of an expression-body arrow (`() => <li/>`) or a block-body
    /// arrow with a single `return <li/>`.
    fn arrow_return_child(
        &mut self,
        arrow: &ArrowFunctionExpression<'_>,
    ) -> Option<TemplateChildNode<'a>> {
        if arrow.expression {
            // Expression-body arrow: the body is a single `ExpressionStatement`.
            let stmt = arrow.body.statements.first()?;
            let Statement::ExpressionStatement(expr_stmt) = stmt else {
                return None;
            };
            self.lower_render_expr_child(&expr_stmt.expression)
        } else {
            self.lower_block_return_jsx(&arrow.body.statements)
        }
    }

    /// Returned JSX of a `function (..) { return <li/>; }` callback.
    fn function_return_child(&mut self, func: &Function<'_>) -> Option<TemplateChildNode<'a>> {
        let body = func.body.as_ref()?;
        self.lower_block_return_jsx(&body.statements)
    }

    /// Lower the JSX of a block body that is exactly one `return <jsx>`.
    fn lower_block_return_jsx(
        &mut self,
        statements: &[Statement<'_>],
    ) -> Option<TemplateChildNode<'a>> {
        let [Statement::ReturnStatement(ret)] = statements else {
            return None;
        };
        self.lower_render_expr_child(ret.argument.as_ref()?)
    }

    /// Lower a returned render expression. This accepts JSX directly and JSX
    /// control-flow expressions such as `value ? <A/> : <B/>` inside `.map()`
    /// callbacks, while still rejecting ordinary value-returning callbacks so
    /// they keep the plain interpolation fallback.
    fn lower_render_expr_child(&mut self, expr: &Expression<'_>) -> Option<TemplateChildNode<'a>> {
        let inner = unwrap_parens(expr);
        match inner {
            Expression::JSXElement(_) | Expression::JSXFragment(_) => {
                self.lower_jsx_expression(inner)
            }
            Expression::LogicalExpression(_)
            | Expression::ConditionalExpression(_)
            | Expression::CallExpression(_) => self.lower_control_flow_expr(inner, inner.span()),
            _ => None,
        }
    }

    /// Lower an expression as a JSX element/fragment child, or `None` if it is
    /// not JSX.
    fn lower_jsx_expression(&mut self, expr: &Expression<'_>) -> Option<TemplateChildNode<'a>> {
        match unwrap_parens(expr) {
            Expression::JSXElement(element) => Some(self.element_child(element)),
            Expression::JSXFragment(fragment) => Some(self.fragment_child(fragment)),
            _ => None,
        }
    }

    /// Lower a conditional arm into a single child. JSX becomes an element
    /// child; a `&&` / `.map(...)` arm recurses into nested control flow (so an
    /// arm like `cond && <X/>` or `items.map(...)` renders correctly instead of
    /// being sliced into an invalid interpolation expression); anything else
    /// reuses the interpolation path so non-JSX value arms stay correct text.
    fn lower_branch_child(&mut self, expr: &Expression<'_>) -> TemplateChildNode<'a> {
        let inner = unwrap_parens(expr);
        match inner {
            Expression::JSXElement(element) => self.element_child(element),
            Expression::JSXFragment(fragment) => self.fragment_child(fragment),
            Expression::LogicalExpression(_)
            | Expression::ConditionalExpression(_)
            | Expression::CallExpression(_) => self
                .lower_control_flow_expr(inner, inner.span())
                .unwrap_or_else(|| {
                    self.retain_nested_typecheck_roots(inner);
                    let content = self.dyn_expr(inner.span());
                    self.interpolation_child(content, inner.span())
                }),
            other => {
                self.retain_nested_typecheck_roots(other);
                let content = self.dyn_expr(other.span());
                self.interpolation_child(content, other.span())
            }
        }
    }

    fn element_child(&mut self, el: &JSXElement<'_>) -> TemplateChildNode<'a> {
        TemplateChildNode::Element(boxed_in(self.bump(), self.lower_element_node(el)))
    }

    fn fragment_child(&mut self, f: &JSXFragment<'_>) -> TemplateChildNode<'a> {
        TemplateChildNode::Element(boxed_in(self.bump(), self.lower_fragment_node(f)))
    }

    fn interpolation_child(
        &self,
        content: ExpressionNode<'a>,
        span: Span,
    ) -> TemplateChildNode<'a> {
        let node = vize_relief::InterpolationNode {
            content,
            loc: self.mapper().location(span),
            #[cfg(feature = "legacy")]
            raw: false,
        };
        TemplateChildNode::Interpolation(self.boxed(node))
    }
}

/// `items.map(cb)` with JSX in a callback that is not a list body.
const MAP_CALLBACK_SHAPE: &str = "a `.map()` callback that renders JSX must be an expression body or a single `return`, with at most `(item, index)` parameters; move other statements out of the callback";

/// `renderList` runs only the returned JSX per item and passes `(item, index)`,
/// so a callback lowers to `v-for` only when that is all it does.
fn map_callback_refusal(callback: &Expression<'_>) -> Option<&'static str> {
    const NON_SYNC: &str =
        "a JSX list requires a synchronous callback that returns elements directly";
    let (params, statements, expression) = match callback {
        Expression::ArrowFunctionExpression(arrow) => {
            if arrow.r#async {
                return Some(NON_SYNC);
            }
            (&arrow.params, &arrow.body.statements, arrow.expression)
        }
        Expression::FunctionExpression(func) => {
            if func.r#async || func.generator {
                return Some(NON_SYNC);
            }
            let Some(body) = &func.body else {
                return Some(MAP_CALLBACK_SHAPE);
            };
            (&func.params, &body.statements, false)
        }
        _ => return None,
    };
    // The alias is built from the binding pattern alone, without its initializer.
    if params.items.iter().any(|param| param.initializer.is_some()) {
        return Some("a JSX list cannot preserve default parameters on this `.map()` callback");
    }
    let single_return = match statements.as_slice() {
        [Statement::ExpressionStatement(_)] => expression,
        [Statement::ReturnStatement(_)] => !expression,
        _ => false,
    };
    (params.items.len() > 2 || params.rest.is_some() || !single_return)
        .then_some(MAP_CALLBACK_SHAPE)
}

fn is_jsx(expr: &Expression<'_>) -> bool {
    matches!(
        unwrap_parens(expr),
        Expression::JSXElement(_) | Expression::JSXFragment(_)
    )
}

/// Strip nested `(expr)` parentheses.
fn unwrap_parens<'e, 'a>(mut expr: &'e Expression<'a>) -> &'e Expression<'a> {
    while let Expression::ParenthesizedExpression(inner) = expr {
        expr = &inner.expression;
    }
    expr
}

/// View a non-empty `JSXExpression` through its safe inherited accessor.
fn jsx_expression_as_expression<'e, 'a>(expr: &'e JSXExpression<'a>) -> Option<&'e Expression<'a>> {
    match expr {
        JSXExpression::EmptyExpression(_) => None,
        other => other.as_expression(),
    }
}

#[cfg(test)]
mod callback_tests;
