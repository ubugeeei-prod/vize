//! Vue built-in identifiers for semantic analysis.
//!
//! Provides lookup for various built-in identifiers:
//! - JavaScript globals (Array, Object, Math, etc.)
//! - Vue template builtins ($slots, $emit, $attrs, etc.)
//! - Render function locals (_ctx, _cache, $event, etc.)
//! - Built-in components (Transition, KeepAlive, etc.)
//!
//! Each lookup is a string match, which compares nothing for a length no name
//! has: these run several times per element and per identifier.
//!
//! Note: For directive checking, use `vize_carton::is_builtin_directive` which
//! provides the complete list for compilation purposes.

// =============================================================================
// Lookup Functions
// =============================================================================

/// Check if a name is a JavaScript global object or built-in constructor, a
/// host object or a module-system name. Never prefixed with _ctx in templates.
pub fn is_js_global(name: &str) -> bool {
    matches!(
        name,
        "Infinity"
            | "undefined"
            | "NaN"
            | "Array"
            | "Boolean"
            | "Date"
            | "Error"
            | "Function"
            | "JSON"
            | "Math"
            | "Number"
            | "Object"
            | "Promise"
            | "Proxy"
            | "Reflect"
            | "RegExp"
            | "Set"
            | "String"
            | "Symbol"
            | "Map"
            | "WeakMap"
            | "WeakSet"
            | "BigInt"
            | "parseInt"
            | "parseFloat"
            | "isNaN"
            | "isFinite"
            | "decodeURI"
            | "decodeURIComponent"
            | "encodeURI"
            | "encodeURIComponent"
            | "arguments"
            | "console"
            | "window"
            | "document"
            | "navigator"
            | "globalThis"
            | "require"
            | "import"
            | "exports"
            | "module"
    )
}

/// Check if a name is a render function local (_ctx, _cache, or the SSR _push
/// and _parent), always available without the _ctx prefix.
#[inline]
pub fn is_render_local(name: &str) -> bool {
    matches!(name, "_ctx" | "_cache" | "_push" | "_parent")
}

/// Check if a name is an event handler local ($event), available in v-on.
#[inline]
pub fn is_event_local(name: &str) -> bool {
    matches!(name, "$event")
}

/// Check if a name is a Vue template builtin ($slots, $emit, etc.): accessed
/// via _ctx in compiled code, but directly in template expressions.
#[inline]
pub fn is_vue_builtin(name: &str) -> bool {
    matches!(
        name,
        "$slots"
            | "$refs"
            | "$parent"
            | "$root"
            | "$emit"
            | "$attrs"
            | "$data"
            | "$props"
            | "$el"
            | "$options"
            | "$forceUpdate"
            | "$nextTick"
            | "$watch"
    )
}

/// Check if a name is a built-in component (Transition, KeepAlive, etc.) in its
/// PascalCase or kebab-case spelling, or a special template element.
#[inline]
pub fn is_builtin_component(name: &str) -> bool {
    matches!(
        name,
        "Transition"
            | "TransitionGroup"
            | "KeepAlive"
            | "Suspense"
            | "Teleport"
            | "BaseTransition"
            | "transition"
            | "transition-group"
            | "keep-alive"
            | "suspense"
            | "teleport"
            | "base-transition"
            | "component"
            | "slot"
            | "template"
    )
}

/// Built-in runtime components with Vue prop types, excluding template syntax.
pub fn is_runtime_builtin_component(name: &str) -> bool {
    is_builtin_component(name) && !matches!(name, "component" | "slot" | "template")
}

/// Check if a name should NOT be prefixed with _ctx.
/// Returns true for: JS globals, render locals, event locals, and the
/// `_toNumber` helper the compiler injects.
pub fn is_global_allowed(name: &str) -> bool {
    matches!(
        name,
        "Infinity"
            | "undefined"
            | "NaN"
            | "Array"
            | "Boolean"
            | "Date"
            | "Error"
            | "Function"
            | "JSON"
            | "Math"
            | "Number"
            | "Object"
            | "Promise"
            | "Proxy"
            | "Reflect"
            | "RegExp"
            | "Set"
            | "String"
            | "Symbol"
            | "Map"
            | "WeakMap"
            | "WeakSet"
            | "BigInt"
            | "parseInt"
            | "parseFloat"
            | "isNaN"
            | "isFinite"
            | "decodeURI"
            | "decodeURIComponent"
            | "encodeURI"
            | "encodeURIComponent"
            | "arguments"
            | "console"
            | "window"
            | "document"
            | "navigator"
            | "globalThis"
            | "require"
            | "import"
            | "exports"
            | "module"
            | "_ctx"
            | "_cache"
            | "_push"
            | "_parent"
            | "$event"
            | "_toNumber"
    )
}

/// Host-provided globals (browser/Node module environment). They may be
/// absent at module evaluation (SSR) and are commonly shadowed by template
/// names such as `v-for="document of docs"`, so an expression reading one is
/// never a hoistable constant even though it is left unprefixed.
#[inline]
pub fn is_host_global(name: &str) -> bool {
    matches!(
        name,
        "window"
            | "document"
            | "navigator"
            | "globalThis"
            | "require"
            | "import"
            | "exports"
            | "module"
    )
}

/// An unprefixed global whose value is stable for constant folding and hoisting.
#[inline]
pub fn is_constant_global(name: &str) -> bool {
    is_global_allowed(name) && !is_host_global(name)
}

// =============================================================================
// Tests
// =============================================================================

#[cfg(test)]
mod tests {
    use super::{
        is_builtin_component, is_event_local, is_global_allowed, is_js_global, is_render_local,
        is_vue_builtin,
    };

    #[test]
    fn test_js_globals() {
        assert!(is_js_global("Array"));
        assert!(is_js_global("Object"));
        assert!(is_js_global("console"));
        assert!(!is_js_global("myVar"));
    }

    #[test]
    fn test_render_locals() {
        assert!(is_render_local("_ctx"));
        assert!(is_render_local("_cache"));
        assert!(!is_render_local("_myLocal"));
    }

    #[test]
    fn test_event_locals() {
        assert!(is_event_local("$event"));
        assert!(!is_event_local("event"));
    }

    #[test]
    fn test_vue_builtins() {
        assert!(is_vue_builtin("$slots"));
        assert!(is_vue_builtin("$emit"));
        assert!(is_vue_builtin("$attrs"));
        assert!(!is_vue_builtin("count"));
    }

    #[test]
    fn test_builtin_components() {
        assert!(is_builtin_component("Transition"));
        assert!(is_builtin_component("KeepAlive"));
        assert!(!is_builtin_component("MyComponent"));
    }

    #[test]
    fn test_global_allowed() {
        // JS globals
        assert!(is_global_allowed("Array"));
        assert!(is_global_allowed("console"));
        // Render locals
        assert!(is_global_allowed("_ctx"));
        assert!(is_global_allowed("_cache"));
        // Event locals
        assert!(is_global_allowed("$event"));
        // Vue builtins are NOT in the allowlist (they need _ctx prefix)
        assert!(!is_global_allowed("$slots"));
        assert!(!is_global_allowed("$emit"));
        // Random identifiers
        assert!(!is_global_allowed("myVar"));
    }
}
