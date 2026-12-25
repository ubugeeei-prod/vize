//! Shared JavaScript expression and prop-object builders for SSR element codegen.

use super::{
    DirectiveNode, ElementNode, ExpressionNode, PropNode, String, ToCompactString, VNodePropEntry,
};
use vize_shared_lib::{FxHashMap, FxHashSet, SmallVec, is_on};

/// Build an object literal from normalized prop entries.
pub(crate) fn component_props_object(entries: &[VNodePropEntry]) -> String {
    let mut out = String::from("{ ");
    for (index, entry) in entries.iter().enumerate() {
        if index > 0 {
            out.push_str(", ");
        }
        push_component_prop_entry(&mut out, entry);
    }
    out.push_str(" }");
    out
}

impl crate::codegen::SsrCodegenContext<'_> {
    /// The `v-slot` props pattern after the shared expression lane prefixes
    /// free names in defaults and erases TypeScript syntax when requested.
    pub(in crate::codegen) fn slot_props_pattern(&self, dir: &DirectiveNode<'_>) -> Option<String> {
        let source = dir.exp.as_ref()?.loc().span.slice(self.source);
        let table = self
            .options
            .binding_metadata
            .as_ref()
            .map(crate::bindings::binding_table);
        let mut expressions = if self.jsx_closure {
            vize_compiler_emitter::targets::dom::artifact::TransformExpressions::unprefixed(
                self.source,
                self.options.is_ts,
            )
        } else {
            vize_compiler_emitter::targets::dom::artifact::TransformExpressions::new(
                self.source,
                table.as_ref(),
                self.options.is_ts,
                self.options.inline,
            )
        };
        for params in &self.scoped_params {
            for name in params {
                let _ = expressions.enter_slot(name);
            }
        }
        let pattern = expressions.params(source);
        (!pattern.trim().is_empty()).then_some(pattern)
    }
}

pub(crate) fn component_prop_entry(key: &str, value: &str, dynamic: bool) -> VNodePropEntry {
    VNodePropEntry {
        key: key.to_compact_string(),
        value: value.to_compact_string(),
        dynamic,
        spans: None,
    }
}

pub(crate) fn push_component_prop_entry(out: &mut String, entry: &VNodePropEntry) {
    if entry.dynamic {
        out.push('[');
        out.push_str(&entry.key);
        out.push_str(" || \"\"");
        out.push_str("]: ");
    } else {
        push_js_object_key(out, &entry.key);
        out.push_str(": ");
    }
    out.push_str(&entry.value);
}

/// Match Vue's prop deduplication: merge class/style/listeners, keep the first
/// ordinary static key, and retain computed keys for runtime evaluation.
pub(crate) fn normalize_prop_entries(
    mut entries: std::vec::Vec<VNodePropEntry>,
) -> std::vec::Vec<VNodePropEntry> {
    // A bounded scan avoids hash-table setup on the small objects most
    // templates emit. Wide objects use borrowed keys and retain their buffer
    // when no class/style/listener normalization is needed.
    let wide = entries.len() > 8;
    if wide && !dedup_wide_entries(&mut entries) {
        return entries;
    }
    let mut normalized = std::vec::Vec::with_capacity(entries.len());
    let mut class_entries = std::vec::Vec::new();
    let mut style_entries = std::vec::Vec::new();
    let mut event_values: FxHashMap<String, std::vec::Vec<String>> = FxHashMap::default();

    for entry in entries {
        if !entry.dynamic && entry.key == "class" {
            class_entries.push(entry);
        } else if !entry.dynamic && entry.key == "style" {
            style_entries.push(entry);
        } else if !entry.dynamic && is_on(&entry.key) {
            if let Some(values) = event_values.get_mut(&entry.key) {
                values.push(entry.value);
            } else {
                event_values.insert(entry.key.clone(), vec![entry.value.clone()]);
                normalized.push(entry);
            }
        } else if wide
            || entry.dynamic
            || !normalized
                .iter()
                .any(|prior: &VNodePropEntry| !prior.dynamic && prior.key == entry.key)
        {
            normalized.push(entry);
        }
    }

    if !event_values.is_empty() {
        for entry in &mut normalized {
            if !entry.dynamic
                && is_on(&entry.key)
                && let Some(values) = event_values.remove(&entry.key)
            {
                // A merged value no longer is the first entry's authored value.
                if values.len() > 1 {
                    entry.spans = None;
                }
                entry.value = merge_prop_values(values);
            }
        }
    }

    normalized.extend(merged_entry("class", class_entries));
    normalized.extend(merged_entry("style", style_entries));
    normalized
}

/// Deduplicate a wide object in linear time, reporting whether it also needs
/// class/style/listener combination. Keys remain borrowed until the set drops.
fn dedup_wide_entries(entries: &mut std::vec::Vec<VNodePropEntry>) -> bool {
    let mut duplicates = SmallVec::<[usize; 4]>::new();
    let mut needs_merge = false;
    {
        let mut seen = FxHashSet::with_capacity_and_hasher(entries.len(), Default::default());
        for (index, entry) in entries.iter().enumerate() {
            if entry.dynamic {
                continue;
            }
            let key = entry.key.as_str();
            let merges = matches!(key, "class" | "style") || is_on(key);
            needs_merge |= merges;
            if !seen.insert(key) && !merges {
                duplicates.push(index);
            }
        }
    }
    if !duplicates.is_empty() {
        let mut duplicates = duplicates.into_iter().peekable();
        let mut index = 0;
        entries.retain(|_| {
            let keep = duplicates.peek() != Some(&index);
            if !keep {
                duplicates.next();
            }
            index += 1;
            keep
        });
    }
    needs_merge
}

/// One entry for `key`: a lone entry is kept whole (with its spans); several
/// merge into an array value.
fn merged_entry(key: &str, mut entries: std::vec::Vec<VNodePropEntry>) -> Option<VNodePropEntry> {
    if entries.len() <= 1 {
        return entries.pop();
    }
    let values = entries.into_iter().map(|entry| entry.value).collect();
    Some(component_prop_entry(key, &merge_prop_values(values), false))
}

pub(crate) fn merge_prop_values(values: std::vec::Vec<String>) -> String {
    if values.len() == 1 {
        return values.into_iter().next().unwrap_or_default();
    }

    let mut out = String::from("[");
    for (index, value) in values.iter().enumerate() {
        if index > 0 {
            out.push_str(", ");
        }
        out.push_str(value);
    }
    out.push(']');
    out
}

/// Apply `v-bind` key modifiers before emitting the JavaScript object key.
pub(super) fn transform_bound_prop_key(key: &str, dir: &DirectiveNode) -> String {
    if dir.modifiers.iter().any(|m| m.content == "camel") {
        return vize_shared_lib::camelize(key);
    }
    if dir.modifiers.iter().any(|m| m.content == "prop") {
        let mut out = String::from(".");
        out.push_str(key);
        return out;
    }
    if dir.modifiers.iter().any(|m| m.content == "attr") {
        let mut out = String::from("^");
        out.push_str(key);
        return out;
    }
    key.to_compact_string()
}

pub(super) fn static_slot_outlet_prop_key(key: &str) -> String {
    vize_shared_lib::camelize(key)
}

pub(super) fn transform_slot_outlet_bound_prop_key(key: &str, dir: &DirectiveNode) -> String {
    let base = vize_shared_lib::camelize(key);
    if dir.modifiers.iter().any(|m| m.content == "prop") {
        let mut out = String::from(".");
        out.push_str(&base);
        return out;
    }
    if dir.modifiers.iter().any(|m| m.content == "attr") {
        let mut out = String::from("^");
        out.push_str(&base);
        return out;
    }
    base
}

pub(crate) fn push_js_object_key(out: &mut String, key: &str) {
    if is_valid_js_identifier(key) {
        out.push_str(key);
        return;
    }

    out.push('"');
    out.push_str(&escape_js_string(key));
    out.push('"');
}

pub(crate) fn is_valid_js_identifier(value: &str) -> bool {
    let mut chars = value.chars();
    let Some(first) = chars.next() else {
        return false;
    };

    if !(first == '_' || first == '$' || first.is_ascii_alphabetic()) {
        return false;
    }

    chars.all(|c| c == '_' || c == '$' || c.is_ascii_alphanumeric())
}

pub(crate) fn is_simple_identifier(value: &str) -> bool {
    is_valid_js_identifier(value) && !matches!(value, "true" | "false" | "null" | "undefined")
}

pub(super) fn is_dynamic_component_tag(el: &ElementNode<'_>, source: &str) -> bool {
    matches!(el.tag, "component" | "Component")
        && (vize_shared_lib::general::is_authored_tag(source, el.loc.span, el.tag)
            || el.props.iter().any(|prop| {
                is_static_named_prop(prop, "is")
                    && prop.loc().span.start == el.loc.span.start.saturating_add(1)
            }))
}

pub(super) fn is_static_named_prop(prop: &PropNode, name: &str) -> bool {
    match prop {
        PropNode::Attribute(attr) => attr.name == name,
        PropNode::Directive(dir) if dir.name == "bind" => {
            matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == name)
        }
        _ => false,
    }
}

/// A `value` that `<textarea>` renders as its text content instead of an
/// attribute: a static `value="…"` or a `:value` binding. A valueless
/// `value` stays an attribute.
pub(super) fn is_textarea_content_value(prop: &PropNode) -> bool {
    match prop {
        PropNode::Attribute(attr) => attr.name == "value" && attr.value.is_some(),
        PropNode::Directive(dir) => dir.exp.is_some() && is_static_named_prop(prop, "value"),
    }
}

/// Quote a string for generated JavaScript string-literal positions.
pub(crate) fn quoted_js_string(value: &str) -> String {
    let mut out = String::from("\"");
    out.push_str(&escape_js_string(value));
    out.push('"');
    out
}

pub(crate) fn escape_js_string(value: &str) -> String {
    if !value
        .as_bytes()
        .iter()
        .any(|byte| matches!(byte, b'\\' | b'"' | b'\n' | b'\r' | b'\t'))
    {
        return value.to_compact_string();
    }
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            _ => out.push(ch),
        }
    }
    out
}

pub(crate) fn wrap_call(callee: &str, arg: &str) -> String {
    let mut out = String::from(callee);
    out.push('(');
    out.push_str(arg);
    out.push(')');
    out
}
