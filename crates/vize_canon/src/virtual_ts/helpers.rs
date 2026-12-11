//! Helper functions and constants for virtual TypeScript generation.
//!
//! Contains utility functions for type declarations, event type mapping,
//! identifier conversion, and template context generation.

#[cfg(feature = "native")]
pub(crate) const ERROR_COMPONENT_STUB: &str =
    "declare const __vize_component: any;\nexport default __vize_component;\n";

use std::ops::Range;

mod dom_events;
pub(crate) mod hygiene;
mod preamble;
pub(crate) mod setup_macros;
pub(crate) mod shared_types;
mod vue2_members;

pub(crate) use dom_events::{get_dom_event_type, is_known_dom_event_name};
pub(crate) use preamble::{CONTENT_MAPPER_TYPE_HELPERS, LEGACY_CONTENT_MAPPER_TYPE_HELPERS};
pub use preamble::{
    DECLARATION_HELPERS_DTS, SHARED_PREAMBLE_DTS, SHARED_PREAMBLE_FILE_NAME,
    SHARED_PREAMBLE_STRICT_DTS, VUE_TYPE_HELPERS,
};
pub(crate) use preamble::{EMIT_OVERLOAD_HELPERS, EMIT_PROPS_HELPER, SETUP_SCOPE_HELPER_NAMES};
use vue2_members::VUE2_INSTANCE_MEMBERS;
pub(crate) use vue2_members::is_vue2_instance_member;

use super::types::{CSS_MODULE_GLOBAL_MARKER, TemplateGlobal, VirtualTsOptions};
use vize_carton::config::VueVersion;
use vize_carton::{String, append};

/// Generate Vue template context declarations dynamically.
///
/// Uses Vue's `ComponentPublicInstance` for Vue 3. In legacy Vue 2 mode, emits
/// a structural fallback because Vue 2.6 does not export that Vue 3 helper type.
///
/// `refs_type` is the type of the component's own `$refs`, when the template's
/// ref registry types it (`inferTemplateDollarRefs`).
///
/// `authored`, when given, names the `<script setup>` bindings. Vue's
/// `compileScript` binding metadata resolves a template name to such a binding
/// before the instance (`$setup.$attrs`, never `_ctx.$attrs`), so a context
/// member the script binds itself is not redeclared over it (#13087).
pub(crate) fn generate_template_context(
    options: &VirtualTsOptions,
    dialect: VueVersion,
    legacy_vue2: bool,
    has_own_slots: bool,
    (attrs_type, refs_type, emit_initializer): (Option<&str>, Option<&str>, Option<&str>),
    authored: Option<&dyn Fn(&str) -> bool>,
) -> String {
    let authored = |name: &str| authored.is_some_and(|authored| authored(name));
    let mut ctx = String::default();
    let record = crate::virtual_ts::generated_names::lib("Record");

    // Declared only when referenced: every file would otherwise declare and
    // check the three aliases, which TypeScript cannot share across files.
    let needs_global_helper = options
        .template_globals
        .iter()
        .any(TemplateGlobal::uses_context_helper)
        || !options.css_modules.is_empty();

    // Instance type + conditional accessor helper
    let vue2_dialect = legacy_vue2 || matches!(dialect, VueVersion::V2 | VueVersion::V2_7);
    if vue2_dialect {
        append!(
            ctx,
            "    // Vue template context (Vue 2-compatible structural fallback)\n    type __Ctx = {{ $attrs: {record}<string, unknown>; $slots: {record}<string, unknown>; $refs: {record}<string, any>; $emit: (...args: any[]) => void; }};\n"
        );
    } else if !crate::virtual_ts::generated_names::shares_vue_types() {
        ctx.push_str("    // Vue template context (delegates to ComponentPublicInstance)\n    // @ts-ignore TS2694/TS2307: a `vue` without `ComponentPublicInstance` must degrade template context extras to unchecked, never error.\n    type __Ctx = import('vue').ComponentPublicInstance;\n");
    }
    if needs_global_helper {
        // The instance reaches the lookup as a type parameter. Indexing
        // `__Ctx` directly makes TypeScript distribute `K & keyof __Ctx` over
        // every instance key in every file, and Nuxt's generated
        // `ComponentCustomProperties` has one key per auto-import.
        ctx.push_str("    type $GlobalContextIsAny<T> = 0 extends (1 & T) ? true : false;\n    type $GlobalContextProperty<T, F> = $GlobalContextIsAny<T> extends true ? T : unknown extends T ? F : T;\n    type __Global<K, F = unknown, C = __Ctx> = K extends keyof C ? $GlobalContextProperty<C[K], F> : F;\n");
    }
    // A prop or authored binding may be named `undefined` in this scope.
    // Operator literals never read that lexical binding when creating placeholders.
    ctx.push_str("    const __ctx = (void 0) as unknown as __Ctx;\n");
    if options.strict_instance_globals {
        ctx.push_str(
            "    type $StrictContextIsAny<T> = 0 extends (1 & T) ? true : false;\n    type $StrictContextLiteralKey<T> = T extends string ? string extends T ? never : T extends `$${infer __Rest}` ? string extends __Rest ? never : T : T : number extends T ? never : symbol extends T ? never : T;\n    type $StrictContextProperty<T> = [T] extends [never] ? never : $StrictContextIsAny<T> extends true ? T : unknown extends T ? any : T;\n    type $StrictPublicInstanceGlobals = {\n      [__K in keyof __Ctx as $StrictContextLiteralKey<__K> extends infer __L ? __L extends `$${string}` ? __L : never : never]: $StrictContextProperty<__Ctx[__K]>;\n    };\n    type $StrictTemplateContext = {\n      $attrs: __Ctx[\"$attrs\"];\n      $slots: __Ctx[\"$slots\"];\n      $refs: __Ctx[\"$refs\"];\n      $emit: __Ctx[\"$emit\"];\n    } & $StrictPublicInstanceGlobals;\n    const __vize_strict_template_context = (void 0) as unknown as $StrictTemplateContext;\n",
        );
    }

    // Core Vue globals (always present on ComponentPublicInstance)
    if !authored("$attrs") {
        match attrs_type {
            Some(attrs_type) => append!(
                ctx,
                "    const $attrs = (void 0) as unknown as {attrs_type};\n"
            ),
            None => ctx.push_str("    const $attrs = __ctx.$attrs;\n"),
        }
    }
    if !has_own_slots && !authored("$slots") {
        ctx.push_str("    const $slots = __ctx.$slots;\n");
    }
    if !authored("$refs") {
        match refs_type {
            Some(refs_type) => append!(
                ctx,
                "    const $refs = (void 0) as unknown as {refs_type};\n"
            ),
            None => ctx.push_str("    const $refs = __ctx.$refs;\n"),
        }
    }
    if !authored("$emit") {
        match emit_initializer {
            Some(initializer) => append!(ctx, "    const $emit = {initializer};\n"),
            None => ctx.push_str("    const $emit = __ctx.$emit;\n"),
        }
    }

    // Vue 2-only instance members (absent from Vue 3's ComponentPublicInstance).
    if vue2_dialect {
        ctx.push_str("    // Vue 2 instance members (not on Vue 3 ComponentPublicInstance)\n");
        for member in VUE2_INSTANCE_MEMBERS {
            append!(ctx, "    const {member} = (void 0) as any;\n");
        }
    }

    // Plugin globals (resolved via ComponentCustomProperties if augmented,
    // otherwise falls back to the configured type_annotation)
    if !options.template_globals.is_empty() {
        ctx.push_str("    // Plugin globals (via ComponentCustomProperties)\n");
        for global in &options.template_globals {
            let type_annotation = global.context_type_annotation();
            append!(ctx, "    const {}: ", global.name);
            if global.default_value == CSS_MODULE_GLOBAL_MARKER {
                crate::virtual_ts::generated_names::push_lib_text(
                    &mut ctx,
                    type_annotation.as_str(),
                );
            } else {
                ctx.push_str(type_annotation.as_str());
            }
            ctx.push_str(" = (void 0) as any;\n");
        }
    }

    // CSS module globals (resolved via ComponentCustomProperties if augmented,
    // otherwise falls back to Record<string, string>)
    if !options.css_modules.is_empty() {
        ctx.push_str("    // CSS modules (from <style module>)\n");
        for module_name in &options.css_modules {
            append!(
                ctx,
                "    const {module_name}: __Global<'{module_name}', {record}<string, string>> = (void 0) as any;\n"
            );
        }
    }

    // Mark all as used
    ctx.push_str("    void __ctx; void $attrs; void $slots; void $refs; void $emit;");
    if options.strict_instance_globals {
        ctx.push_str(" void __vize_strict_template_context;");
    }
    ctx.push('\n');
    if vue2_dialect {
        ctx.push_str("    ");
        for member in VUE2_INSTANCE_MEMBERS {
            append!(ctx, "void {member};");
        }
        ctx.push('\n');
    }
    if !options.template_globals.is_empty() {
        ctx.push_str("    ");
        for (i, global) in options.template_globals.iter().enumerate() {
            if i > 0 {
                ctx.push(' ');
            }
            append!(ctx, "void {};", global.name);
        }
        ctx.push('\n');
    }
    if !options.css_modules.is_empty() {
        ctx.push_str("    ");
        for (i, module_name) in options.css_modules.iter().enumerate() {
            if i > 0 {
                ctx.push(' ');
            }
            append!(ctx, "void {module_name};");
        }
        ctx.push('\n');
    }

    ctx
}

/// Get the generated subrange that corresponds to a specific source expression.
///
/// This keeps source maps anchored to the actual expression text instead of
/// any wrapping code we emit around it (`void (...)`, `as Foo`, handler shims).
pub(crate) fn generated_text_range(
    generated_segment: &str,
    mapped_text: &str,
    generated_start: usize,
) -> Range<usize> {
    if mapped_text.is_empty() {
        return generated_start..generated_start + generated_segment.len();
    }

    let relative_start = generated_segment.find(mapped_text).unwrap_or(0);
    let start = generated_start + relative_start;
    start..start + mapped_text.len()
}

/// Resolve a template attribute name to the prop key Vue matches it against.
///
/// Mirrors Vue's `camelize` (`str.replace(/-(\w)/g, …)`) exactly: a hyphen is
/// dropped and the character after it uppercased, nothing else changes. The
/// leading character keeps its case and `_` is not a separator; renaming either
/// way looks up a key no declared prop matches, so a bound prop reads as missing
/// (#3863). `"my-prop"` -> `"myProp"`, `"MyProp"` -> `"MyProp"`, `"my_prop"` -> `"my_prop"`.
/// Key of an authored component attribute in a checked props object.
///
/// Vue camelizes every declared prop candidate, including `aria-*`. The
/// whole-props emitter separately preserves vue-tsc's HTML-attribute treatment
/// of an `undefined` value; leaving the key itself authored would make a
/// required `ariaLabel` look absent (#11048).
pub(crate) fn component_prop_key(name: &str) -> String {
    to_camel_case(name)
}

/// Whether a component prop spelling belongs to the explicit ARIA namespace.
///
/// Keep this narrower than a general camel/kebab conversion: arbitrary attrs
/// must not gain a second accepted spelling just because ARIA needs to retain
/// both its declared string-literal key and Vue's generated camel key.
pub(crate) fn is_component_aria_prop_name(name: &str) -> bool {
    name.starts_with("aria-")
        || name
            .strip_prefix("aria")
            .and_then(|tail| tail.as_bytes().first())
            .is_some_and(u8::is_ascii_uppercase)
}

/// Return the declared kebab spelling and Vue's generated camel spelling for
/// an ARIA prop. Both are needed by the whole-object required-prop witness:
/// `defineProps<{ 'aria-label': string }>()` retains the raw key, while a
/// parent binding is generated as `ariaLabel`.
pub(crate) fn component_aria_prop_keys(name: &str) -> Option<(String, String)> {
    if name.starts_with("aria-") {
        return Some((String::from(name), to_camel_case(name)));
    }
    let tail = name.strip_prefix("aria")?;
    if !tail.as_bytes().first().is_some_and(u8::is_ascii_uppercase) {
        return None;
    }

    let mut raw = String::with_capacity(name.len().saturating_add(4));
    raw.push_str("aria");
    for ch in tail.chars() {
        if ch.is_ascii_uppercase() {
            raw.push('-');
            raw.push(ch.to_ascii_lowercase());
        } else {
            raw.push(ch);
        }
    }
    Some((raw, to_camel_case(name)))
}

pub(crate) fn to_camel_case(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    let mut capitalize_next = false;

    for c in s.chars() {
        if c == '-' {
            capitalize_next = true;
        } else if capitalize_next {
            result.push(c.to_ascii_uppercase());
            capitalize_next = false;
        } else {
            result.push(c);
        }
    }

    result
}

/// Sanitize a string to be a valid TypeScript identifier.
/// Replaces invalid characters (like ':') with underscores and prefixes
/// reserved words.
/// Examples: "update:title" -> "update_title", "my-event" -> "my_event"
pub(crate) fn to_safe_identifier(s: &str) -> String {
    let mut result = to_safe_identifier_fragment(s);

    if !result
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_' || c == '$')
    {
        result.insert(0, '_');
    }
    if is_reserved_identifier(result.as_str()) {
        result.insert(0, '_');
    }

    result
}

/// Sanitize a string for use inside a generated identifier that already has a
/// safe prefix (for example `_slot_{name}`).
pub(crate) fn to_safe_identifier_fragment(s: &str) -> String {
    let mut result = String::with_capacity(s.len().max(1));

    for c in s.chars() {
        if c.is_ascii_alphanumeric() || c == '_' || c == '$' {
            result.push(c);
        } else {
            result.push('_');
        }
    }

    if result.is_empty() {
        result.push('_');
    }

    result
}

/// Append a double-quoted TypeScript string literal.
pub(crate) fn push_ts_string_literal(out: &mut impl crate::virtual_ts::TsText, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            ch if (ch as u32) < 0x20 => {
                out.push_str("\\u00");
                push_hex_digit(out, (ch as u8) >> 4);
                push_hex_digit(out, (ch as u8) & 0x0f);
            }
            _ => out.push(ch),
        }
    }
    out.push('"');
}

fn push_hex_digit(out: &mut impl crate::virtual_ts::TsText, value: u8) {
    if let Some(digit) = char::from_digit(u32::from(value), 16) {
        out.push(digit);
    }
}

#[inline]
pub(crate) fn is_reserved_identifier(s: &str) -> bool {
    matches!(
        s,
        "await"
            | "break"
            | "case"
            | "catch"
            | "class"
            | "const"
            | "continue"
            | "debugger"
            | "default"
            | "delete"
            | "do"
            | "else"
            | "enum"
            | "export"
            | "extends"
            | "false"
            | "finally"
            | "for"
            | "function"
            | "if"
            | "import"
            | "in"
            | "instanceof"
            | "new"
            | "null"
            | "return"
            | "super"
            | "switch"
            | "this"
            | "throw"
            | "true"
            | "try"
            | "typeof"
            | "var"
            | "void"
            | "while"
            | "with"
            | "yield"
            | "let"
            | "static"
            | "implements"
            | "interface"
            | "package"
            | "private"
            | "protected"
            | "public"
            | "as"
            | "from"
            | "of"
    )
}

pub use setup_macros::VUE_SETUP_HELPERS;
