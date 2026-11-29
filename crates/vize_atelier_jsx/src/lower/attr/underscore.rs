//! The underscore spelling used by the Vapor JSX dialect.

use oxc_ast::ast::{Expression, JSXAttribute, JSXExpression};
use oxc_span::Span;
use vize_l0::{String, is_builtin_directive};
use vize_relief::{DirectiveNode, PropNode, SimpleExpressionNode, SourceLocation};

use super::Lowerer;

impl<'a, 'm, 's: 'a> Lowerer<'a, 'm, 's> {
    pub(super) fn vapor_underscore_event(
        &self,
        name: &str,
        name_span: Span,
        value_span: Span,
        expression: &JSXExpression<'_>,
        loc: &SourceLocation,
    ) -> Option<PropNode<'a>> {
        let (base, suffix) = name.split_once('_')?;
        let event = base.strip_prefix("on")?;
        let mut chars = event.chars();
        let first = chars.next()?;
        if !first.is_ascii_uppercase() {
            return None;
        }
        let mods: std::vec::Vec<_> = suffix.split('_').filter(|part| !part.is_empty()).collect();
        let callback = expression.as_expression().is_some_and(|value| {
            matches!(
                value.get_inner_expression(),
                Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
            )
        });
        if !callback
            && !["Capture", "Once", "Passive"]
                .iter()
                .any(|suffix| base.ends_with(suffix))
            && mods
                .iter()
                .all(|modifier| matches!(*modifier, "capture" | "once" | "passive"))
        {
            // Listener values keep the runtime's normalization and replacement
            // semantics, including arrays and initially absent handlers.
            let mut key = String::from(base);
            for modifier in &mods {
                key.push_str(match *modifier {
                    "capture" => "Capture",
                    "once" => "Once",
                    "passive" => "Passive",
                    _ => unreachable!(),
                });
            }
            return Some(self.bind_prop(
                self.bump().alloc_str(&key),
                name_span,
                value_span,
                loc.clone(),
            ));
        }
        let mut event_name = String::new("");
        event_name.push(first.to_ascii_lowercase());
        event_name.push_str(chars.as_str());
        Some(self.von_modifier_prop(&event_name, name_span, value_span, &mods, loc.clone()))
    }

    pub(super) fn vapor_underscore_directive(
        &self,
        attr: &JSXAttribute<'_>,
        raw_name: &'a str,
        arg: Option<(&'a str, Span)>,
        loc: &SourceLocation,
    ) -> Option<PropNode<'a>> {
        let (name, name_suffix) = raw_name
            .split_once('_')
            .map_or((raw_name, None), |(name, suffix)| (name, Some(suffix)));
        if is_builtin_directive(name) || name == "models" {
            return None;
        }
        let (argument, modifiers) = if let Some((arg_name, span)) = arg {
            let (argument, suffix) = arg_name
                .split_once('_')
                .map_or((arg_name, None), |(name, suffix)| (name, Some(suffix)));
            if name_suffix.is_none() && suffix.is_none() {
                return None;
            }
            (Some((argument, span)), suffix)
        } else {
            if name_suffix.is_none() {
                return None;
            }
            (None, name_suffix)
        };
        let mut directive = DirectiveNode::new(self.bump(), name, loc.clone());
        directive.exp = self.directive_value_expr(attr.value.as_ref());
        if let Some((argument, span)) = argument {
            directive.arg = Some(self.static_expr(argument, span));
        }
        if let Some(modifiers) = modifiers {
            for modifier in modifiers.split('_') {
                directive
                    .modifiers
                    .push(SimpleExpressionNode::new(modifier, false, loc.clone()));
            }
        }
        Some(PropNode::Directive(self.boxed(directive)))
    }
}
