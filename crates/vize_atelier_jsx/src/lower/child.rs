//! Lowering JSX children into Vize template child nodes.

use oxc_ast::ast::{Expression, JSXChild, JSXExpression, JSXExpressionContainer, JSXSpreadChild};
use oxc_span::GetSpan;
use vize_l0::{Box, Vec};
use vize_relief::{
    CompoundExpressionChild, CompoundExpressionNode, InterpolationNode, TemplateChildNode, TextNode,
};

use super::Lowerer;

/// `<div>{...[<i/>]}</div>`. The spread argument is copied as source text, so
/// JSX nested inside it cannot be compiled; say so instead of emitting raw JSX.
const SPREAD_CHILD_JSX_ARGUMENT: &str = "JSX inside a spread child argument (`{...[<i/>]}`) is not supported; declare the VNodes separately and spread the variable";

impl<'a, 'm, 's: 'a> Lowerer<'a, 'm, 's> {
    /// Lower children of an intrinsic element, preserving Babel's raw value
    /// semantics for a lone expression child in client VDOM output.
    ///
    /// A JSX value is a child array entry, rather than template display text.
    /// Component children deliberately do not use this path because they are
    /// lowered through slot synthesis. Vapor and SSR keep their own contracts.
    pub(crate) fn lower_element_children(
        &mut self,
        children: &[JSXChild<'_>],
    ) -> Vec<'a, TemplateChildNode<'a>> {
        let client_vdom = self.owns_native_vdom_child_values();
        if !self.uses_babel_vdom_compat() && !client_vdom {
            return self.lower_children(children);
        }

        let [JSXChild::ExpressionContainer(container)] = children else {
            return self.lower_children(children);
        };
        match &container.expression {
            JSXExpression::EmptyExpression(_) | JSXExpression::StringLiteral(_) => {
                self.lower_children(children)
            }
            expression => {
                let mut out = self.vec();
                if let Some(control_flow) =
                    self.lower_control_flow_child(expression, container.span)
                {
                    out.push(control_flow);
                } else {
                    if client_vdom && let Some(expression) = expression.as_expression() {
                        self.retain_nested_typecheck_roots(expression);
                    }
                    // Both client dialects emit this value as a raw child.
                    // Its containing tree must use complete runtime child
                    // normalization rather than optimized block children.
                    self.pending_vdom_value_children = true;
                    out.push(self.raw_expression_child(expression, container.span));
                }
                out
            }
        }
    }

    /// The explicit client Native producer owns this role; compatibility output
    /// retains its original unmarked compound and backend contract.
    pub(crate) fn owns_native_vdom_child_values(&self) -> bool {
        self.babel_vdom_lane
            && self.current_output_mode == crate::JsxOutputMode::Vdom
            && !self.uses_babel_compat()
    }

    /// Lower a list of JSX children, dropping whitespace-only text.
    pub(crate) fn lower_children(
        &mut self,
        children: &[JSXChild<'_>],
    ) -> Vec<'a, TemplateChildNode<'a>> {
        let mut out = self.vec();
        for child in children {
            self.push_child(child, &mut out);
        }
        out
    }

    /// Lower one JSX child, appending zero or more nodes to `out`. A child is
    /// not one-to-one with a node: `<style scoped>` and `{}` contribute none,
    /// and a fragment contributes its whole child list.
    fn push_child(&mut self, child: &JSXChild<'_>, out: &mut Vec<'a, TemplateChildNode<'a>>) {
        match child {
            // `<div><><i/><b/></></div>`. A fragment in child position carries
            // no props and cannot be keyed, so its children *are* the parent's
            // children at that position, in every backend. Splicing them in is
            // therefore equivalent to the nested `Fragment` vnode
            // `@vue/babel-plugin-jsx` emits, and it removes the node the DOM
            // backend used to resolve by name as `resolveComponent("Fragment")`
            // — an unresolvable component (#3421).
            JSXChild::Fragment(fragment) => {
                for nested in &fragment.children {
                    self.push_child(nested, out);
                }
            }
            JSXChild::Text(text) => out.extend(self.lower_text(text)),
            JSXChild::Element(element) => {
                // A `<style scoped>` block is extracted at compile time (#1495)
                // and must not become an element vnode; drop it from the
                // rendered children once captured.
                if self.try_extract_scoped_style(element) {
                    return;
                }
                let node = self.lower_element_node(element);
                out.push(TemplateChildNode::Element(self.boxed(node)));
            }
            JSXChild::ExpressionContainer(container) => {
                out.extend(self.lower_child_container(container));
            }
            JSXChild::Spread(spread) => {
                let node = self.lower_spread_child(spread);
                out.push(node);
            }
        }
    }

    fn lower_child_container(
        &mut self,
        container: &JSXExpressionContainer<'_>,
    ) -> Option<TemplateChildNode<'a>> {
        match &container.expression {
            // `{}` / `{/* comment */}` produce nothing.
            JSXExpression::EmptyExpression(_) => None,
            // `{'literal'}` lowers to plain text, covering the explicit-space
            // idiom `{' '}`.
            JSXExpression::StringLiteral(string) => Some(TemplateChildNode::Text(Box::new_in(
                TextNode::new(
                    self.bump().alloc_str(string.value.as_str()),
                    self.mapper().location(string.span),
                ),
                &self.bump(),
            ))),
            expression => {
                // Recognize JSX control-flow idioms (`cond && <X/>`,
                // `cond ? <A/> : <B/>`, `items.map(i => <li/>)`) and synthesize
                // real v-if / v-for relief nodes. Anything unrecognized returns
                // `None` and falls through to plain interpolation.
                if let Some(node) = self.lower_control_flow_child(expression, container.span) {
                    return Some(node);
                }
                if let Some(expression) = expression.as_expression() {
                    self.retain_nested_typecheck_roots(expression);
                }
                if self.uses_babel_vdom_compat() || self.owns_native_vdom_child_values() {
                    self.pending_vdom_value_children = true;
                    return Some(self.raw_expression_child(expression, container.span));
                }
                let content = self.dyn_expr(expression.span());
                Some(self.interpolation(content, container.span))
            }
        }
    }

    /// `{...children}` spreads the value into the children, as JSX does (#6888).
    fn lower_spread_child(&mut self, spread: &JSXSpreadChild<'_>) -> TemplateChildNode<'a> {
        // Analysis keeps the original array/conditional/callback scope while
        // Canon replaces each nested JSX root in the copied expression.
        self.retain_nested_typecheck_roots(&spread.expression);
        if self.uses_babel_vdom_compat() {
            let expression = self.dyn_simple_expr(spread.expression.span());
            let mut compound =
                CompoundExpressionNode::new(self.bump(), self.mapper().location(spread.span));
            compound
                .children
                .push(CompoundExpressionChild::String("..."));
            compound
                .children
                .push(CompoundExpressionChild::Simple(expression));
            return TemplateChildNode::CompoundExpression(self.boxed(compound));
        }

        if contains_jsx(&spread.expression) {
            self.reject(spread.span, SPREAD_CHILD_JSX_ARGUMENT);
            let content = self.dyn_expr(spread.expression.span());
            return self.interpolation(content, spread.span);
        }
        self.spread_block(spread)
    }

    pub(crate) fn interpolation(
        &self,
        content: vize_relief::ExpressionNode<'a>,
        span: oxc_span::Span,
    ) -> TemplateChildNode<'a> {
        let node = InterpolationNode {
            content,
            loc: self.mapper().location(span),
            // JSX interpolation is always escaped; the legacy raw-HTML flag
            // (Vue 1 triple-mustache) never applies here.
            #[cfg(feature = "legacy")]
            raw: false,
        };
        TemplateChildNode::Interpolation(self.boxed(node))
    }

    /// Represent a JSX child value as an unescaped expression rather than a
    /// template interpolation. The core code generator already models mixed
    /// JavaScript expressions as compound expressions; a single dynamic part
    /// is the narrowest existing IR shape that keeps this JSX-only distinction
    /// out of the public relief node surface.
    pub(crate) fn raw_expression_child(
        &self,
        authored: &JSXExpression<'_>,
        container_span: oxc_span::Span,
    ) -> TemplateChildNode<'a> {
        self.raw_value_child(
            authored.span(),
            container_span,
            authored.as_expression().is_some_and(|expression| {
                matches!(
                    expression.get_inner_expression(),
                    Expression::SequenceExpression(_)
                )
            }),
        )
    }

    fn raw_value_child(
        &self,
        authored_span: oxc_span::Span,
        container_span: oxc_span::Span,
        sequence: bool,
    ) -> TemplateChildNode<'a> {
        let expression = self.dyn_simple_expr(authored_span);
        let mut compound =
            CompoundExpressionNode::new(self.bump(), self.mapper().location(container_span));
        compound.is_jsx_child_value = self.owns_native_vdom_child_values();
        compound.jsx_child_needs_grouping = compound.is_jsx_child_value && sequence;
        if sequence && !compound.is_jsx_child_value {
            compound.children.push(CompoundExpressionChild::String("("));
        }
        compound
            .children
            .push(CompoundExpressionChild::Simple(expression));
        if sequence && !compound.is_jsx_child_value {
            compound.children.push(CompoundExpressionChild::String(")"));
        }
        TemplateChildNode::CompoundExpression(self.boxed(compound))
    }

    /// Slot return values and ternary arms use the same renderer normalization
    /// as JSX children.
    pub(super) fn slot_body_value(&mut self, expr: &Expression<'_>) -> TemplateChildNode<'a> {
        if let Expression::StringLiteral(string) = expr {
            return TemplateChildNode::Text(Box::new_in(
                TextNode::new(
                    self.bump().alloc_str(string.value.as_str()),
                    self.mapper().location(string.span),
                ),
                &self.bump(),
            ));
        }
        self.retain_nested_typecheck_roots(expr);
        if self.uses_babel_vdom_compat() || self.owns_native_vdom_child_values() {
            self.pending_vdom_value_children = true;
            return self.raw_value_child(
                expr.span(),
                expr.span(),
                matches!(
                    expr.get_inner_expression(),
                    Expression::SequenceExpression(_)
                ),
            );
        }
        self.interpolation(self.dyn_expr(expr.span()), expr.span())
    }
}

/// Whether `expression` contains a JSX element or fragment anywhere.
pub(super) fn contains_jsx(expression: &oxc_ast::ast::Expression<'_>) -> bool {
    use oxc_ast_visit::Visit;

    struct Finder(bool);
    impl<'x> Visit<'x> for Finder {
        fn visit_jsx_element(&mut self, _: &oxc_ast::ast::JSXElement<'x>) {
            self.0 = true;
        }
        fn visit_jsx_fragment(&mut self, _: &oxc_ast::ast::JSXFragment<'x>) {
            self.0 = true;
        }
    }
    let mut finder = Finder(false);
    finder.visit_expression(expression);
    finder.0
}
