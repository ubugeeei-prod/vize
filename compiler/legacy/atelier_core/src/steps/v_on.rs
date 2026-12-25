//! v-on directive transform.
//!
//! Transforms v-on (@ shorthand) directives for event handling.

use vize_shared_lib::String;

use crate::lane::TransformContext;
use crate::{DirectiveNode, ExpressionNode, SimpleExpressionNode};

/// Event modifier flags
#[derive(Debug, Clone, Default)]
pub struct EventModifiers {
    pub stop: bool,
    pub prevent: bool,
    pub self_: bool,
    pub capture: bool,
    pub once: bool,
    pub passive: bool,
    pub left: bool,
    pub right: bool,
    pub middle: bool,
    pub exact: bool,
    pub keys: Vec<String>,
}

/// Parse event modifiers from directive modifiers
pub fn parse_event_modifiers(modifiers: &[SimpleExpressionNode<'_>]) -> EventModifiers {
    let mut result = EventModifiers::default();

    for modifier in modifiers {
        match modifier.content {
            "stop" => result.stop = true,
            "prevent" => result.prevent = true,
            "self" => result.self_ = true,
            "capture" => result.capture = true,
            "once" => result.once = true,
            "passive" => result.passive = true,
            "left" => result.left = true,
            "right" => result.right = true,
            "middle" => result.middle = true,
            "exact" => result.exact = true,
            _ => result.keys.push(modifier.content.into()),
        }
    }

    result
}

/// Check if event handler needs guards
pub fn needs_guard(modifiers: &EventModifiers) -> bool {
    modifiers.stop
        || modifiers.prevent
        || modifiers.self_
        || modifiers.left
        || modifiers.right
        || modifiers.middle
        || modifiers.exact
        || !modifiers.keys.is_empty()
}

/// Transform v-on directive - adds required helpers
pub fn process_v_on(_ctx: &mut TransformContext<'_>, dir: &DirectiveNode<'_>) {
    let modifiers = parse_event_modifiers(&dir.modifiers);

    // Add helpers if modifiers are present
    if needs_guard(&modifiers) {
        // These would use withModifiers runtime helper
    }
}

/// Get event name from v-on directive
pub fn get_event_name(dir: &DirectiveNode<'_>, source: &str) -> Option<String> {
    dir.arg.as_ref().map(|arg| match arg {
        ExpressionNode::Simple(exp) => String::new(exp.content),
        ExpressionNode::Compound(exp) => String::new(exp.loc.span.slice(source)),
    })
}

/// Get handler expression from v-on directive
pub fn get_handler_expression<'a>(dir: &'a DirectiveNode<'a>) -> Option<&'a ExpressionNode<'a>> {
    dir.exp.as_ref()
}

/// Check if event is dynamic
pub fn is_dynamic_event(dir: &DirectiveNode<'_>) -> bool {
    if let Some(arg) = &dir.arg {
        match arg {
            ExpressionNode::Simple(exp) => !exp.is_static,
            ExpressionNode::Compound(_) => true,
        }
    } else {
        false
    }
}

/// Create on-event name from event name
/// Converts kebab-case to camelCase (e.g., "select-koma" -> "onSelectKoma")
///
/// A `vue:` event names a vnode lifecycle hook: Vue's `transformOn` rewrites
/// `vue:before-update` to `vnode-before-update`, so its key is
/// `onVnodeBeforeUpdate`.
pub fn create_on_name(event: &str) -> String {
    if let Some(hook) = event.strip_prefix("vue:") {
        let mut vnode = String::with_capacity(6 + hook.len());
        vnode.push_str("vnode-");
        vnode.push_str(hook);
        return create_on_name(&vnode);
    }
    let mut result = String::with_capacity(2 + event.len());
    append_event_name_segment(&mut result, "on");
    let mut chars = event.char_indices().peekable();
    let mut start = 0;
    let mut first = true;
    while let Some((index, character)) = chars.next() {
        if character == '-'
            && let Some((next_index, next)) =
                chars.next_if(|(_, next)| next.is_ascii_alphanumeric() || *next == '_')
        {
            append_event_name_segment(&mut result, event.split_at(index).0.split_at(start).1);
            result.push(next.to_ascii_uppercase());
            start = next_index + next.len_utf8();
            first = false;
        } else if first {
            result.push(character.to_ascii_uppercase());
            start = index + character.len_utf8();
            first = false;
        }
    }
    append_event_name_segment(&mut result, event.split_at(start).1);
    result
}

// Keep CompactString's growth path out of every create_on_name call site. This
// transform is used by both DOM code generators, where cross-crate inlining can
// otherwise duplicate the same append implementation in the emitted compiler.
#[inline(never)]
fn append_event_name_segment(result: &mut String, segment: &str) {
    result.push_str(segment);
}

#[cfg(test)]
mod name_tests;

#[cfg(test)]
mod tests {
    use super::{
        EventModifiers, SimpleExpressionNode, create_on_name, needs_guard, parse_event_modifiers,
    };
    use crate::SourceLocation;
    use vize_shared_lib::camelize;

    #[test]
    fn test_parse_modifiers() {
        let modifiers = vec![
            SimpleExpressionNode::new("stop", false, SourceLocation::STUB),
            SimpleExpressionNode::new("prevent", false, SourceLocation::STUB),
            SimpleExpressionNode::new("enter", false, SourceLocation::STUB),
        ];
        let result = parse_event_modifiers(&modifiers);

        assert!(result.stop);
        assert!(result.prevent);
        assert!(!result.capture);
        assert_eq!(result.keys.len(), 1);
        assert_eq!(result.keys[0].as_str(), "enter");
    }

    #[test]
    fn test_needs_guard() {
        let mut mods = EventModifiers::default();
        assert!(!needs_guard(&mods));

        mods.stop = true;
        assert!(needs_guard(&mods));
    }

    #[test]
    fn test_create_on_name() {
        assert_eq!(create_on_name("click").as_str(), "onClick");
        assert_eq!(create_on_name("keydown").as_str(), "onKeydown");
        // Kebab-case event names should be converted to camelCase
        assert_eq!(create_on_name("select-koma").as_str(), "onSelectKoma");
        assert_eq!(create_on_name("update-value").as_str(), "onUpdateValue");
        assert_eq!(
            create_on_name("my-custom-event").as_str(),
            "onMyCustomEvent"
        );
    }

    #[test]
    fn test_camelize() {
        // Using L0 camelize (re-exported in this module).
        assert_eq!(camelize("select-koma").as_str(), "selectKoma");
        assert_eq!(camelize("update-value").as_str(), "updateValue");
        assert_eq!(camelize("my-custom-event").as_str(), "myCustomEvent");
        assert_eq!(camelize("click").as_str(), "click"); // No change for non-kebab
    }
}
