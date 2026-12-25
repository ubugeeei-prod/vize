//! The underscore spelling used by the Vapor JSX dialect.

use oxc_ast::ast::JSXAttribute;
use oxc_span::Span;
use vize_ast::{DirectiveNode, PropNode, SimpleExpressionNode, SourceLocation};
use vize_shared_lib::{String, is_builtin_directive};

use super::Lowerer;

impl<'a, 'm, 's: 'a> Lowerer<'a, 'm, 's> {
    pub(super) fn vapor_underscore_event(
        &self,
        name: &str,
        name_span: Span,
        value_span: Span,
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
            let (argument, suffix) = split_argument_modifiers(arg_name);
            if name_suffix.is_none() && suffix.is_none() {
                return None;
            }
            (argument.map(|argument| (argument, span)), suffix)
        } else {
            (None, Some(name_suffix?))
        };
        // A literal tuple supplies the value/argument before name modifiers
        // are considered. An array-valued expression stays one opaque value.
        let tuple = arg.is_none().then(|| {
            self.array_literal_value(attr.value.as_ref())
                .and_then(|array| self.lower_custom_directive_array(array, name, loc))
        });
        let mut directive = match tuple.flatten() {
            Some(PropNode::Directive(directive)) => directive,
            _ => {
                let mut directive = DirectiveNode::new(self.bump(), name, loc.clone());
                directive.exp = self.directive_value_expr(attr.value.as_ref());
                self.boxed(directive)
            }
        };
        if let Some((argument, span)) = argument {
            directive.arg = Some(self.static_expr(argument, span));
        }
        if directive.modifiers.is_empty()
            && let Some(modifiers) = modifiers
        {
            for modifier in modifiers.split('_') {
                directive
                    .modifiers
                    .push(SimpleExpressionNode::new(modifier, false, loc.clone()));
            }
        }
        Some(PropNode::Directive(directive))
    }
}

/// Leading underscores belong to the argument (`_arg_a` is argument `_arg`
/// with modifier `a`); an argument of only underscores is all modifiers, as in
/// the pinned Vapor JSX compiler.
fn split_argument_modifiers(arg: &str) -> (Option<&str>, Option<&str>) {
    if arg.bytes().all(|byte| byte == b'_') {
        return (None, arg.strip_prefix('_'));
    }
    let end = arg
        .char_indices()
        .skip_while(|&(_, c)| c == '_')
        .find_map(|(at, c)| (c == '_').then_some(at));
    match end.and_then(|end| arg.split_at_checked(end)) {
        Some((argument, suffix)) => (Some(argument), suffix.strip_prefix('_')),
        None => (Some(arg), None),
    }
}
