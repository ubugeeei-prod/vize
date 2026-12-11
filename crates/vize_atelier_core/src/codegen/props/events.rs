//! Event-related props generation (v-on merging and handler generation).

use crate::options::BindingType;
use crate::{DirectiveNode, ExpressionNode, PropNode, RuntimeHelper};

use super::super::{
    context::CodegenContext,
    expression::{generate_event_handler, is_member_handler},
    helpers::{camelize, capitalize_first},
};
use vize_l0::{FxHashSet, String, ToCompactString};

/// `on` + the camelized, capitalized name when the name is lowercase words
/// joined by single hyphens, the only rewrite camelize makes to such text:
/// `click` -> `onClick`, `update-value` -> `onUpdateValue`. Other names take
/// the general path.
fn plain_event_key(raw: &str) -> Option<String> {
    let mut words = raw.split('-');
    let head = words.next()?;
    let (&first, rest) = head.as_bytes().split_first()?;
    if !first.is_ascii_lowercase() || !is_plain_word(rest) {
        return None;
    }
    let mut name = String::with_capacity(raw.len() + 2);
    name.push_str("on");
    name.push(char::from(first.to_ascii_uppercase()));
    name.push_str(head.get(1..)?);
    for word in words {
        let (&first, rest) = word.as_bytes().split_first()?;
        if !(first.is_ascii_lowercase() || first.is_ascii_digit()) || !is_plain_word(rest) {
            return None;
        }
        name.push(char::from(first.to_ascii_uppercase()));
        name.push_str(word.get(1..)?);
    }
    Some(name)
}

fn is_plain_word(bytes: &[u8]) -> bool {
    bytes
        .iter()
        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

/// Compute the prop key for a static v-on event, mirroring Vue's
/// `transforms/vOn.ts` casing rules.
///
/// * `raw` is the static event argument (e.g. `click`, `foo-bar`, `vue:mounted`).
/// * `is_plain_element` distinguishes native elements from components/slots.
/// * `option_modifiers` are the `capture`/`once`/`passive` modifiers appended
///   (capitalized) to the resulting key when `with_option_modifiers` is set.
#[inline(never)]
pub fn von_event_key_for(
    raw: &str,
    is_plain_element: bool,
    modifiers: impl Iterator<Item = impl AsRef<str>>,
) -> String {
    // `@click.right` -> contextmenu, `@click.middle` -> mouseup. Detect first.
    let mut has_right = false;
    let mut has_middle = false;
    let mut option_modifiers: Vec<&'static str> = Vec::new();
    for m in modifiers {
        match m.as_ref() {
            "right" => has_right = true,
            "middle" => has_middle = true,
            "capture" => option_modifiers.push("capture"),
            "once" => option_modifiers.push("once"),
            "passive" => option_modifiers.push("passive"),
            _ => {}
        }
    }

    let mut raw_name = raw;
    if raw_name == "click" && has_right {
        raw_name = "contextmenu";
    } else if raw_name == "click" && has_middle {
        raw_name = "mouseup";
    }

    if option_modifiers.is_empty()
        && let Some(name) = plain_event_key(raw_name)
    {
        return name;
    }

    // `vue:mounted` -> `vnode-mounted`
    let vnode_owned: String;
    if let Some(rest) = raw_name.strip_prefix("vue:") {
        let mut s = String::with_capacity(rest.len() + 6);
        s.push_str("vnode-");
        s.push_str(rest);
        vnode_owned = s;
        raw_name = &vnode_owned;
    }

    let mut name = if !is_plain_element
        || raw_name.starts_with("vnode")
        || !raw_name.chars().any(|c| c.is_ascii_uppercase())
    {
        let camelized = camelize(raw_name);
        let mut n = String::with_capacity(camelized.len() + 2);
        n.push_str("on");
        n.push_str(&capitalize_first(&camelized));
        n
    } else {
        let mut n = String::with_capacity(raw_name.len() + 3);
        n.push_str("on:");
        n.push_str(raw_name);
        n
    };

    for opt in &option_modifiers {
        name.push_str(&capitalize_first(opt));
    }
    name
}

/// Get the event key for a v-on directive (e.g., "onClick", "onClickOnce").
///
/// Delegates to [`von_event_key_for`] so the merge key includes the
/// capitalized option modifiers (`capture`/`once`/`passive`). This keeps the
/// scan/merge path consistent with the single-handler emission path, so events
/// differing only by an option modifier (`@click` vs `@click.once`) get
/// distinct keys and are never merged into one prop.
pub(crate) fn get_von_event_key(dir: &DirectiveNode<'_>, is_plain_element: bool) -> Option<String> {
    if dir.name != "on" {
        return None;
    }
    if let Some(ExpressionNode::Simple(exp)) = &dir.arg {
        if exp.is_static {
            // The `on:` case-preserving form only applies to user-authored v-on
            // directives (those carry a `raw_name`).
            let on_plain_element = is_plain_element && dir.raw_name.is_some();
            Some(von_event_key_for(
                exp.content,
                on_plain_element,
                dir.modifiers.iter().map(|m| m.content),
            ))
        } else {
            None // Dynamic events can't be merged
        }
    } else {
        None
    }
}

/// Return static runtime event keys that occur more than once in one prop
/// object. Object-spread callers pass each source-order segment separately so
/// handlers on opposite sides of a spread remain separate mergeProps args.
pub(crate) fn duplicate_von_event_keys(
    props: &[PropNode<'_>],
    is_plain_element: bool,
) -> FxHashSet<String> {
    let mut seen = FxHashSet::default();
    let mut duplicates = FxHashSet::default();

    for prop in props {
        let PropNode::Directive(dir) = prop else {
            continue;
        };
        let Some(key) = get_von_event_key(dir, is_plain_element) else {
            continue;
        };
        if !seen.insert(key.clone()) {
            duplicates.insert(key);
        }
    }

    duplicates
}

/// Generate merged event handlers for the same event name as array syntax
/// e.g., onClick: [_ctx.a, _withModifiers(_ctx.b, ["ctrl"])]
pub(crate) fn generate_merged_event_handlers(
    ctx: &mut CodegenContext,
    props: &[PropNode<'_>],
    target_event_key: &str,
) {
    // Output the event key name (e.g., "onClick" or "\"onUpdate:modelValue\"")
    // Event names containing ':' need quotes for valid JavaScript
    if target_event_key.contains(':') {
        ctx.push_checked_string_literal(target_event_key);
    } else {
        ctx.push(target_event_key);
    }
    ctx.push(": [");

    // Output each handler as an element in the array
    let mut handler_idx = 0;
    for p in props {
        if let PropNode::Directive(dir) = p
            && let Some(key) = get_von_event_key(dir, ctx.props_is_plain_element)
            && key == target_event_key
        {
            if handler_idx > 0 {
                ctx.push(", ");
            }
            generate_von_handler_value(ctx, dir);
            handler_idx += 1;
        }
    }

    ctx.push("]");
}

/// Generate just the handler value part of a v-on directive (without the key name)
pub(super) fn generate_von_handler_value(ctx: &mut CodegenContext, dir: &DirectiveNode<'_>) {
    // Classify modifiers (same logic as in generate_directive_prop_with_static)
    let event_name = if let Some(ExpressionNode::Simple(exp)) = &dir.arg {
        exp.content
    } else {
        ""
    };
    let is_keyboard_event = matches!(event_name, "keydown" | "keyup" | "keypress");

    let mut system_modifiers: Vec<&str> = Vec::new();
    let mut key_modifiers: Vec<&str> = Vec::new();

    for modifier in dir.modifiers.iter() {
        let mod_name = modifier.content;
        match mod_name {
            "capture" | "once" | "passive" | "native" => {}
            "left" | "right" => {
                if is_keyboard_event {
                    key_modifiers.push(mod_name);
                } else {
                    system_modifiers.push(mod_name);
                }
            }
            "stop" | "prevent" | "self" | "ctrl" | "shift" | "alt" | "meta" | "middle"
            | "exact" => {
                system_modifiers.push(mod_name);
            }
            "enter" | "tab" | "delete" | "esc" | "space" | "up" | "down" => {
                key_modifiers.push(mod_name);
            }
            _ => {
                key_modifiers.push(mod_name);
            }
        }
    }

    let has_system_mods = !system_modifiers.is_empty();
    let has_key_mods = !key_modifiers.is_empty();
    let needs_cache = needs_von_handler_cache(ctx, dir);

    if needs_cache {
        let cache_index = ctx.next_cache_index();
        ctx.push("_cache[");
        ctx.push(&cache_index.to_compact_string());
        ctx.push("] || (_cache[");
        ctx.push(&cache_index.to_compact_string());
        ctx.push("] = ");
    }

    if has_key_mods {
        ctx.use_helper(RuntimeHelper::WithKeys);
        ctx.push("_withKeys(");
    }

    if has_system_mods {
        ctx.use_helper(RuntimeHelper::WithModifiers);
        ctx.push("_withModifiers(");
    }

    if let Some(handler_name) = options_api_handler_name(ctx, dir) {
        generate_options_api_handler_reference(ctx, &handler_name);
    } else if let Some(exp) = &dir.exp {
        generate_event_handler(ctx, exp, needs_cache);
    } else {
        ctx.push("() => {}");
    }

    if has_system_mods {
        ctx.push(", [");
        for (i, mod_name) in system_modifiers.iter().enumerate() {
            if i > 0 {
                ctx.push(",");
            }
            ctx.push_checked_string_literal(mod_name);
        }
        ctx.push("])");
    }

    if has_key_mods {
        ctx.push(", [");
        for (i, mod_name) in key_modifiers.iter().enumerate() {
            if i > 0 {
                ctx.push(",");
            }
            ctx.push_checked_string_literal(mod_name);
        }
        ctx.push("])");
    }

    if needs_cache {
        ctx.push(")");
    }
}

pub(super) fn needs_von_handler_cache(ctx: &CodegenContext, dir: &DirectiveNode<'_>) -> bool {
    ctx.cache_handlers_in_current_scope()
        && dir.exp.as_ref().is_some_and(|expression| {
            !crate::steps::expression::is_empty_dynamic_expression(expression)
        })
        && !is_setup_const_handler(ctx, dir)
        && !is_component_method_handler(ctx, dir)
}

/// A method reference passed to a component stays uncached (vuejs/core#1541).
pub(super) fn is_component_method_handler(ctx: &CodegenContext, dir: &DirectiveNode<'_>) -> bool {
    ctx.props_is_component && bypasses_component_cache(dir, ctx.options.binding_metadata.as_ref())
}

/// Whether a component receives this handler as the authored function rather
/// than a cached wrapper. Options API refs keep their live-lookup wrapper.
pub(crate) fn bypasses_component_cache(
    dir: &DirectiveNode<'_>,
    bindings: Option<&crate::options::BindingMetadata>,
) -> bool {
    let Some(ExpressionNode::Simple(simple)) = &dir.exp else {
        return false;
    };
    let content = simple.content.trim();
    let name = content.strip_prefix("$options.").unwrap_or(content);
    let is_options_ref = crate::steps::is_simple_identifier(name)
        && bindings
            .and_then(|metadata| metadata.bindings.get(name))
            .is_some_and(|binding| *binding == BindingType::Options);
    !is_options_ref && is_member_handler(simple)
}

fn generate_options_api_handler_reference(ctx: &mut CodegenContext, name: &str) {
    ctx.push("(...args) => (_ctx.");
    ctx.push(name);
    ctx.push(" && _ctx.");
    ctx.push(name);
    ctx.push("(...args))");
}

fn options_api_handler_name(ctx: &CodegenContext, dir: &DirectiveNode<'_>) -> Option<String> {
    let ExpressionNode::Simple(simple) = dir.exp.as_ref()? else {
        return None;
    };

    let name = simple.loc.span.slice(&ctx.source).trim();
    if simple.is_static || !crate::steps::is_simple_identifier(name) {
        return None;
    }

    ctx.options
        .binding_metadata
        .as_ref()
        .and_then(|metadata| metadata.bindings.get(name))
        .filter(|binding| **binding == BindingType::Options)
        .map(|_| String::new(name))
}

fn is_setup_const_handler(ctx: &CodegenContext, dir: &DirectiveNode<'_>) -> bool {
    dir.exp.as_ref().is_some_and(|exp| {
        if let ExpressionNode::Simple(simple) = exp
            && !simple.is_static
        {
            let content = simple.content.trim();
            if crate::steps::is_simple_identifier(content) {
                return ctx
                    .options
                    .binding_metadata
                    .as_ref()
                    .and_then(|metadata| metadata.bindings.get(content))
                    .is_some_and(|binding| *binding == BindingType::SetupConst);
            }
        }
        false
    })
}

#[cfg(test)]
mod plain_event_key_tests {
    use super::super::super::helpers::{camelize, capitalize_first};
    use super::plain_event_key;

    #[test]
    fn plain_names_match_the_general_rewrite() {
        for name in ["click", "keyup", "event-00", "update-value", "a-b-c", "x1"] {
            let mut expected = vize_l0::String::from("on");
            expected.push_str(&capitalize_first(&camelize(name)));
            assert_eq!(plain_event_key(name).as_deref(), Some(expected.as_str()));
        }
        for name in [
            "",
            "Click",
            "fooBar",
            "a--b",
            "a-",
            "-a",
            "vue:mounted",
            "a_b",
            "update:x",
        ] {
            assert_eq!(plain_event_key(name), None, "{name}");
        }
    }
}
