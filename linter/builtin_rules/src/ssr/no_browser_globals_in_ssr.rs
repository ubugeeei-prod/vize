//! Rule: no-browser-globals-in-ssr
//!
//! Warns when browser-only globals (window, document, navigator, etc.) are
//! accessed in SSR context (universal code that runs on server).
//!
//! ## Why is this bad?
//! In SSR (Server-Side Rendering), code runs on both server and client.
//! Browser-only globals like `window`, `document`, `navigator`, `localStorage`
//! are not available in Node.js/Deno/Bun environments and will cause errors.
//!
//! ## How to fix?
//! Move browser-only code to client-only lifecycle hooks:
//! - `onMounted` / `mounted`
//! - `onUpdated` / `updated`
//! - `onBeforeMount` / `beforeMount`
//! - `onBeforeUnmount` / `beforeUnmount`
//! - `onUnmounted` / `unmounted`
//! - `onActivated` / `activated`
//! - `onDeactivated` / `deactivated`
//!
//! ## Example
//!
//! Bad:
//! ```vue
//! <script setup>
//! // This will error in SSR!
//! const width = window.innerWidth;
//! </script>
//! ```
//!
//! Good:
//! ```vue
//! <script setup>
//! import { ref, onMounted } from 'vue';
//!
//! const width = ref(0);
//!
//! onMounted(() => {
//!   // Safe - only runs on client
//!   width.value = window.innerWidth;
//! });
//! </script>
//! ```

use vize_ast::BindingType;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

mod script_layout;
mod script_reads;
mod script_symbols;
mod template_identifiers;
mod typeof_guard;
use vize_ast::{ElementNode, ExpressionNode, InterpolationNode, RootNode};

/// Browser-only global names that are NOT available in SSR
const BROWSER_GLOBALS: &[&str] = &[
    // Window object and related
    "window",
    // Document object
    "document",
    // Navigator
    "navigator",
    // Location/History
    "location",
    "history",
    // Storage
    "localStorage",
    "sessionStorage",
    "indexedDB",
    // Timers (exist in Node.js but may behave differently)
    // "setTimeout", "setInterval", "requestAnimationFrame", // These are often polyfilled
    // Web APIs
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "requestIdleCallback",
    "cancelIdleCallback",
    "ResizeObserver",
    "IntersectionObserver",
    "MutationObserver",
    "PerformanceObserver",
    // DOM
    "HTMLElement",
    "Element",
    "Node",
    "Event",
    "CustomEvent",
    "MouseEvent",
    "KeyboardEvent",
    "TouchEvent",
    "DragEvent",
    // Media
    "Audio",
    "Image",
    "MediaRecorder",
    "MediaSource",
    "MediaStream",
    // Canvas/WebGL
    "CanvasRenderingContext2D",
    "WebGLRenderingContext",
    "WebGL2RenderingContext",
    // Geolocation
    "geolocation",
    // Screen
    "screen",
    "innerWidth",
    "innerHeight",
    "outerWidth",
    "outerHeight",
    "scrollX",
    "scrollY",
    "pageXOffset",
    "pageYOffset",
    // Clipboard
    "clipboard",
    // Speech
    "speechSynthesis",
    "SpeechRecognition",
    // Notification
    "Notification",
    // WebSocket (exists in Node.js but may need import)
    // "WebSocket",
    // Worker
    "Worker",
    "SharedWorker",
    "ServiceWorker",
    // Crypto (exists in Node.js but differently)
    // "crypto", // Node.js has crypto module
    // Performance (exists in Node.js but differently)
    // "performance",
    // Fetch (polyfilled in Node.js 18+)
    // "fetch",
    // Alert/Confirm/Prompt
    "alert",
    "confirm",
    "prompt",
    // Open/Close
    "open",
    "close",
    "print",
    // Frame related
    "frames",
    "parent",
    "top",
    "opener",
    // CSS
    "CSS",
    "CSSStyleSheet",
    "getComputedStyle",
    "matchMedia",
];

/// For each ASCII first byte, the lengths of the browser globals starting
/// with it ([`length_bit`]). A token whose first byte and length match no
/// name skips the list scan; names are all ASCII.
const BROWSER_GLOBAL_SHAPES: [u32; 128] = browser_global_shapes();

/// One bit per length, the last shared by every length from 31 up.
const fn length_bit(length: usize) -> u32 {
    1 << if length < 31 { length } else { 31 }
}

#[expect(
    clippy::indexing_slicing,
    reason = "const evaluation over the list; the table index is masked to 0..128"
)]
const fn browser_global_shapes() -> [u32; 128] {
    let mut table = [0; 128];
    let mut index = 0;
    while index < BROWSER_GLOBALS.len() {
        let name = BROWSER_GLOBALS[index].as_bytes();
        if let Some(&first) = name.first() {
            table[(first & 0x7f) as usize] |= length_bit(name.len());
        }
        index += 1;
    }
    table
}

/// Globals that are available in both browser and SSR runtimes.
const UNIVERSAL_GLOBALS: &[&str] = &["globalThis", "self"];

static META: RuleMeta = RuleMeta {
    name: "ssr/no-browser-globals-in-ssr",
    description: "Disallow browser-only globals in SSR context",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Implements the `ssr/no-browser-globals-in-ssr` lint rule.
pub struct NoBrowserGlobalsInSsr;

impl NoBrowserGlobalsInSsr {
    /// Check if a name is a browser-only global (using static list)
    #[inline]
    fn is_browser_global_static(name: &str) -> bool {
        let shaped = name.as_bytes().first().is_some_and(|&first| {
            BROWSER_GLOBAL_SHAPES
                .get(usize::from(first))
                .is_some_and(|lengths| lengths & length_bit(name.len()) != 0)
        });
        shaped && !UNIVERSAL_GLOBALS.contains(&name) && BROWSER_GLOBALS.contains(&name)
    }

    /// Check if a name is a browser-only global using croquis analysis
    // Keep the binding query shared by the interpolation/directive token
    // probes instead of duplicating it into every caller after LTO.
    #[inline(never)]
    fn is_browser_global_binding(ctx: &LintContext<'_>, name: &str) -> bool {
        if UNIVERSAL_GLOBALS.contains(&name) {
            return false;
        }

        if let Some(binding_type) = ctx.get_binding_type(name) {
            matches!(binding_type, BindingType::JsGlobalBrowser)
        } else {
            // Fall back to static list if analysis is not available
            Self::is_browser_global_static(name)
        }
    }

    /// Whether `text` can read a global `is_global` accepts. A read is an
    /// identifier token or an escaped one; text with neither reads none.
    ///
    /// A token is a maximal run of ASCII alphanumerics, `_` and `$`. Every
    /// byte of a non-ASCII character is outside that set, so scanning bytes
    /// splits exactly where scanning characters does.
    fn may_read(text: &str, mut is_global: impl FnMut(&str) -> bool) -> bool {
        Self::may_read_at(text, |_, name| is_global(name))
    }

    fn may_read_binding(ctx: &LintContext<'_>, text: &str) -> bool {
        Self::may_read_at(text, |from, name| {
            // A named member is not a free read. Keep spread operands:
            // `object.window` differs from `copy(...window)`.
            let bytes = text.as_bytes();
            let property = from > 0
                && bytes.get(from - 1) == Some(&b'.')
                && (from < 2 || bytes.get(from - 2) != Some(&b'.'));
            !property && Self::is_browser_global_binding(ctx, name)
        })
    }

    fn may_read_at(text: &str, mut is_global: impl FnMut(usize, &str) -> bool) -> bool {
        if text.contains('\\') {
            return true;
        }
        let mut start = None;
        for (index, &byte) in text.as_bytes().iter().enumerate() {
            let word = byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$';
            match (word, start) {
                (true, None) => start = Some(index),
                (false, Some(from)) => {
                    if text
                        .get(from..index)
                        .is_some_and(|name| is_global(from, name))
                    {
                        return true;
                    }
                    start = None;
                }
                _ => {}
            }
        }
        start.is_some_and(|from| text.get(from..).is_some_and(|name| is_global(from, name)))
    }

    /// A script or template binding shadows a browser global of the same name.
    ///
    /// Scope lookup finds ambient browser globals (`open`, `close`) before the
    /// script binding map, so a destructured prop is not "undefined" just
    /// because the global scope also has that name.
    fn is_local_binding(ctx: &LintContext<'_>, name: &str) -> bool {
        if ctx.is_v_for_var(name) || ctx.has_script_binding(name) {
            return true;
        }
        match ctx.get_binding_type(name) {
            Some(BindingType::JsGlobalBrowser) | None => false,
            Some(_) => true,
        }
    }
}

impl NoBrowserGlobalsInSsr {
    /// A browser-global name read in the template, unless the component may
    /// define it: template names resolve on the component instance. Props
    /// declared through an unresolved type count, and so do the members of an
    /// Options API component.
    fn is_template_browser_global(ctx: &LintContext<'_>, name: &str) -> bool {
        Self::is_browser_global_binding(ctx, name)
            && !ctx.analysis().is_some_and(|analysis| {
                let script_setup = ctx
                    .sfc_scripts()
                    .and_then(|scripts| scripts.script_setup())
                    .map(|parsed| &parsed.program);
                vize_linter_rule::props_shape::may_declare_prop(analysis, script_setup, name)
            })
            && !Self::may_be_options_member(ctx, name)
    }

    /// Whether the component's options put `name` on the instance: a literal
    /// `props`, `inject`, `data`, `computed`, `methods` or `setup()` member,
    /// or any name when `mixins`, `extends` or a spread hide the members.
    fn may_be_options_member(ctx: &LintContext<'_>, name: &str) -> bool {
        vize_linter_rule::options_scope::instance_names(ctx)
            .is_none_or(|names| names.iter().any(|member| member == name))
    }
}

impl Rule for NoBrowserGlobalsInSsr {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::TEMPLATE
            .union(vize_linter_rule::rule::RuleHooks::DIRECTIVE)
            .union(vize_linter_rule::rule::RuleHooks::INTERPOLATION)
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        script_reads::check(ctx);
    }

    fn run_on_template<'a>(&self, _ctx: &mut LintContext<'a>, _root: &RootNode<'a>) {
        // Template-level checking is done via check_interpolation
    }

    fn check_interpolation<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        interpolation: &InterpolationNode<'a>,
    ) {
        // Only run if SSR mode is enabled
        if !ctx.is_ssr_enabled() {
            return;
        }

        let content = match &interpolation.content {
            ExpressionNode::Simple(s) => s.content,
            ExpressionNode::Compound(_) => return, // Skip compound expressions for now
        };
        if !Self::may_read_binding(ctx, content) {
            return;
        }
        let identifiers = Self::runtime_identifiers(content, None);

        for ident in identifiers.iter().map(|name| name.as_str()) {
            if Self::is_local_binding(ctx, ident) {
                continue;
            }

            if Self::is_template_browser_global(ctx, ident) {
                ctx.warn_with_help(
                    ctx.t_fmt("ssr/no-browser-globals-in-ssr.message", &[("name", ident)]),
                    &interpolation.loc,
                    ctx.t("ssr/no-browser-globals-in-ssr.help"),
                );
            }
        }
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        _element: &ElementNode<'a>,
        directive: &vize_ast::DirectiveNode<'a>,
    ) {
        // Only run if SSR mode is enabled
        if !ctx.is_ssr_enabled() {
            return;
        }

        // Check directive expressions
        if let Some(exp) = &directive.exp {
            let content = match exp {
                ExpressionNode::Simple(s) => s.content,
                ExpressionNode::Compound(_) => return, // Skip compound expressions
            };
            if !Self::may_read_binding(ctx, content) {
                return;
            }
            let identifiers = Self::runtime_identifiers(content, Some(directive.name));

            for ident in identifiers.iter().map(|name| name.as_str()) {
                if Self::is_local_binding(ctx, ident) {
                    continue;
                }

                if Self::is_template_browser_global(ctx, ident) {
                    ctx.warn_with_help(
                        ctx.t_fmt("ssr/no-browser-globals-in-ssr.message", &[("name", ident)]),
                        &directive.loc,
                        ctx.t("ssr/no-browser-globals-in-ssr.help"),
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod options_members_tests;
#[cfg(test)]
mod prop_evidence_tests;
#[cfg(test)]
mod script_scope_tests;
#[cfg(test)]
mod script_tests;
#[cfg(test)]
mod tests;
