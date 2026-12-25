use super::NoBrowserGlobalsInSsr;
use vize_linter::Linter;
use vize_linter::RuleRegistry;
use vize_linter_rule::context::{LintContext, SsrMode};
use vize_linter_rule::rule::Rule;
use vize_shared_lib::CompactString;

fn lint_with_ssr(source: &str) -> Vec<CompactString> {
    let mut registry = RuleRegistry::new();
    registry.add(Box::new(NoBrowserGlobalsInSsr));
    let _linter = Linter::with_registry(registry);

    // Create allocator and context
    use vize_shared_lib::Allocator;
    let allocator = Allocator::with_capacity(1024);
    let mut ctx = LintContext::with_locale(
        &allocator,
        source,
        "test.vue",
        vize_linter::Linter::default().locale(),
    );
    ctx.set_ssr_mode(SsrMode::Enabled);

    let parser = vize_parser::Parser::new(&allocator, source);
    let (root, _) = parser.parse();

    let rules: Vec<Box<dyn Rule>> = vec![Box::new(NoBrowserGlobalsInSsr)];
    let rule_names = [rules[0].meta().name];
    let mut visitor = vize_linter::visitor::LintVisitor::new(&mut ctx, &rules, &rule_names, true);
    visitor.visit_root(&root);

    ctx.into_diagnostics()
        .into_iter()
        .map(|d| d.message)
        .collect()
}

#[test]
fn test_detects_window_in_interpolation() {
    let result = lint_with_ssr("<div>{{ window.innerWidth }}</div>");
    insta::assert_debug_snapshot!(result);
}

#[test]
fn test_detects_document_in_interpolation() {
    let result = lint_with_ssr("<div>{{ document.title }}</div>");
    insta::assert_debug_snapshot!(result);
}

#[test]
fn test_detects_navigator_in_directive() {
    let result = lint_with_ssr("<div :class=\"navigator.userAgent\"></div>");
    insta::assert_debug_snapshot!(result);
}

#[test]
fn test_allows_local_variable() {
    // If 'window' is a local variable (e.g., from v-for), it should be allowed
    let result = lint_with_ssr("<div v-for=\"window in windows\">{{ window }}</div>");
    insta::assert_debug_snapshot!(result);
}

#[test]
fn test_allows_scoped_slot_binding_named_open() {
    let result = lint_with_ssr(
        r#"<Dropdown v-slot="{ open }"><button :class="{ active: open }">{{ open }}</button></Dropdown>"#,
    );
    assert!(
        result.is_empty(),
        "Should not flag scoped slot variables, got: {:?}",
        result
    );
}

#[test]
fn test_detects_localstorage() {
    let result = lint_with_ssr("<div>{{ localStorage.getItem('key') }}</div>");
    insta::assert_debug_snapshot!(result);
}

#[test]
fn test_allows_globalthis_in_interpolation() {
    let result = lint_with_ssr("<div>{{ globalThis }}</div>");
    assert!(
        result.is_empty(),
        "Should not flag globalThis in SSR, got: {:?}",
        result
    );
}

#[test]
fn test_allows_self_in_directive() {
    let result = lint_with_ssr(r#"<div :data-target="self"></div>"#);
    assert!(
        result.is_empty(),
        "Should not flag self in SSR, got: {:?}",
        result
    );
}

#[test]
fn test_ignores_css_property_names_in_style_object() {
    // { top: 0 } - 'top' is an object key, not a reference to window.top
    let result = lint_with_ssr(r#"<div :style="{ position: 'absolute', top: 0, left: 0 }"></div>"#);
    assert!(
        result.is_empty(),
        "Should not flag CSS property names in style objects, got: {:?}",
        result
    );
}

#[test]
fn test_ignores_string_literal_values() {
    // 'window' is a string literal, not a reference to the window global
    let result = lint_with_ssr(r#"<div :class="'window'"></div>"#);
    assert!(
        result.is_empty(),
        "Should not flag string literals, got: {:?}",
        result
    );
}

#[test]
fn test_ignores_property_access() {
    // obj.top - 'top' is a property access, not a reference to window.top
    let result = lint_with_ssr(r#"<div>{{ obj.top }}</div>"#);
    // Only 'obj' should be checked, not 'top'
    assert!(
        result.is_empty(),
        "Should not flag property accesses, got: {:?}",
        result
    );
}

#[test]
fn test_detects_actual_global_in_style_value() {
    // { top: window.scrollY } - 'window' is a real global reference
    let result = lint_with_ssr(r#"<div :style="{ top: window.scrollY + 'px' }"></div>"#);
    insta::assert_debug_snapshot!(result);
}

#[test]
fn test_ignores_typeof_window_guard() {
    let result = lint_with_ssr(r#"<div>{{ typeof window === 'undefined' }}</div>"#);
    assert!(
        result.is_empty(),
        "Should not flag direct typeof guards, got: {:?}",
        result
    );
}

#[test]
fn test_ignores_parenthesized_typeof_document_guard_in_directive() {
    let result =
        lint_with_ssr(r#"<div :class="typeof (document) === 'undefined' ? 'ssr' : 'dom'"></div>"#);
    assert!(
        result.is_empty(),
        "Should not flag parenthesized direct typeof guards, got: {:?}",
        result
    );
}

#[test]
fn test_detects_typeof_member_access() {
    let result = lint_with_ssr(r#"<div>{{ typeof window.innerWidth }}</div>"#);
    assert_eq!(result.len(), 1);
}

#[test]
fn test_ignores_regex_literal_with_browser_global_name() {
    let result = lint_with_ssr(r#"<div>{{ /window|document/.test(name) }}</div>"#);
    assert!(
        result.is_empty(),
        "Should not flag browser global names inside regex literals, got: {:?}",
        result
    );
}

#[test]
fn test_ignores_block_comment_with_browser_global_name() {
    let result = lint_with_ssr(r#"<div>{{ value /* window */ }}</div>"#);
    assert!(
        result.is_empty(),
        "Should not flag browser global names inside comments, got: {:?}",
        result
    );
}

#[test]
fn test_detects_division_by_browser_global() {
    let result = lint_with_ssr(r#"<div>{{ width / window.innerWidth }}</div>"#);
    assert_eq!(result.len(), 1);
}

#[test]
fn test_ignores_type_only_browser_names_in_template_handlers() {
    let result = lint_with_ssr(
        r#"<button @click="(event: MouseEvent) => emit(event as MouseEvent)">Go</button>"#,
    );
    assert!(result.is_empty(), "{result:?}");
}

#[test]
fn test_still_reports_runtime_browser_name_next_to_type() {
    let result = lint_with_ssr(
        r#"<button @click="(event: MouseEvent) => window.alert(event.type)">Go</button>"#,
    );
    assert_eq!(result.len(), 1, "{result:?}");
}

pub(super) fn lint_sfc_with_only_this_rule(source: &str) -> Vec<CompactString> {
    let mut registry = RuleRegistry::new();
    registry.add(Box::new(NoBrowserGlobalsInSsr));
    Linter::with_registry(registry)
        .lint_sfc(source, "Panel.vue")
        .diagnostics
        .into_iter()
        .map(|diagnostic| diagnostic.message)
        .collect()
}

#[test]
fn script_setup_open_and_close_are_not_browser_globals() {
    let result = lint_sfc_with_only_this_rule(
        r#"<script setup lang="ts">
const { open = false } = defineProps<{ open?: boolean }>();
const emit = defineEmits<{ close: [] }>();
function close(): void {
  emit("close");
}
</script>
<template>
  <div v-if="open">
    <button type="button" @click="close">Close</button>
  </div>
</template>
"#,
    );
    assert!(
        result
            .iter()
            .all(|message| !message.contains("'open'") && !message.contains("'close'")),
        "{result:?}"
    );
}

#[test]
fn bare_open_stays_a_browser_global_when_only_this_rule_is_enabled() {
    let result = lint_sfc_with_only_this_rule(
        r#"<script setup lang="ts">
const label = "panel";
</script>
<template>
  <button type="button" @click="open(label)">Open</button>
</template>
"#,
    );
    assert!(
        result.iter().any(|message| message.contains("'open'")),
        "{result:?}"
    );
    assert!(
        result.iter().all(|message| !message.contains("'label'")),
        "{result:?}"
    );
}

#[test]
fn handler_parameters_shadow_browser_globals() {
    for source in [
        r#"<button @click="(open) => open">Open</button>"#,
        r#"<button @click="function (location) { return location }">Go</button>"#,
        r#"<button @click="({ open, close: [top] }) => open(top)">Go</button>"#,
        r#"<button @click="const open = 1; emit(open)">Go</button>"#,
        r#"<button @click="try { run() } catch (window) { log(window) }">Go</button>"#,
    ] {
        let result = lint_with_ssr(source);
        assert!(result.is_empty(), "{source}: {result:?}");
    }
}

#[test]
fn free_browser_globals_next_to_shadowing_parameters_are_reported() {
    for source in [
        r#"<button @click="(open) => close(open)">Go</button>"#,
        r#"<button @click="(e) => open(e)">Go</button>"#,
        r#"<button @click="emit(open); const x = 1">Go</button>"#,
    ] {
        let result = lint_with_ssr(source);
        assert_eq!(result.len(), 1, "{source}: {result:?}");
    }
}

#[test]
fn slot_and_for_aliases_are_scoped_but_their_sources_are_read() {
    let result = lint_with_ssr(r#"<div v-for="item of document.links">{{ item }}</div>"#);
    assert_eq!(result.len(), 1, "{result:?}");
    let result = lint_with_ssr(r#"<Comp v-slot="{ size = innerWidth }">{{ size }}</Comp>"#);
    assert_eq!(result.len(), 1, "{result:?}");
}

#[test]
fn only_identifier_tokens_or_escapes_can_read_a_browser_global() {
    for source in [
        r#"<div>{{ \u0077indow.innerWidth }}</div>"#,
        r#"<div :title="(open) => close(open)"></div>"#,
        r#"<div :class="[isOpen, document]"></div>"#,
    ] {
        assert_eq!(lint_with_ssr(source).len(), 1, "{source}");
    }
    for source in [
        r#"<div>{{ windowWidth + $document + _open + top2 }}</div>"#,
        r#"<div :class="{ isOpen, closeModal: parentNode }"></div>"#,
        r#"<div>{{ 'window' }}</div>"#,
    ] {
        let result = lint_with_ssr(source);
        assert!(result.is_empty(), "{source}: {result:?}");
    }
}

#[test]
fn script_reads_only_whole_or_escaped_browser_global_names() {
    let result = lint_sfc_with_only_this_rule(
        "<script setup>\nconst width = \\u0077indow.innerWidth\n</script>\n",
    );
    assert_eq!(result.len(), 1, "{result:?}");
    let result = lint_sfc_with_only_this_rule(
        "<script setup>\nconst isOpen = 1\nconst closeModal = isOpen\nconst topBar = closeModal\n</script>\n",
    );
    assert!(result.is_empty(), "{result:?}");
}

/// The character split `may_read` scanned tokens with before it scanned bytes.
fn char_tokens(text: &str) -> Vec<&str> {
    text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '$'))
        .filter(|token| !token.is_empty())
        .collect()
}

#[test]
fn byte_token_scan_matches_the_character_split() {
    for text in [
        "",
        "window",
        "a.window(b)",
        "日本window語 top",
        "αopen$β _document_ $x9",
        "windowé €close\u{2028}print",
        "  parent  ",
        "x+y-z*1e9",
        "\\u0077indow",
    ] {
        let escaped = text.contains('\\');
        let mut scanned = Vec::new();
        let read = NoBrowserGlobalsInSsr::may_read(text, |token| {
            scanned.push(token.to_owned());
            false
        });
        assert_eq!(read, escaped, "{text:?}");
        let expected_tokens = if escaped {
            Vec::new()
        } else {
            char_tokens(text)
        };
        assert_eq!(scanned, expected_tokens, "{text:?}");
        let listed = char_tokens(text).into_iter().any(|token| {
            super::BROWSER_GLOBALS.contains(&token) && !super::UNIVERSAL_GLOBALS.contains(&token)
        });
        let reads_static =
            NoBrowserGlobalsInSsr::may_read(text, NoBrowserGlobalsInSsr::is_browser_global_static);
        assert_eq!(reads_static, escaped || listed, "{text:?}");
    }
    for name in super::BROWSER_GLOBALS {
        assert!(NoBrowserGlobalsInSsr::is_browser_global_static(name));
    }
    for name in [
        "globalThis",
        "self",
        "Window",
        "windows",
        "",
        "toppings",
        "ωindow",
        "CanvasRenderingContext2DXXXXXXXXX",
    ] {
        assert!(!NoBrowserGlobalsInSsr::is_browser_global_static(name));
    }
}

#[test]
fn property_prefilter_preserves_spread_computed_and_escaped_global_reads() {
    for source in [
        r#"<div :data-value="copy(...window)"></div>"#,
        r#"<div :data-value="copy(...[window])"></div>"#,
        r#"<div :data-value="state?.[window]"></div>"#,
        r#"<div :data-value="\u0077indow.innerWidth"></div>"#,
    ] {
        let messages = lint_with_ssr(source);
        assert_eq!(
            messages,
            vec![CompactString::from(
                "'window' is a browser-only global and is not available in SSR",
            )],
            "{source}",
        );
    }
    for source in [
        r#"<div :data-value="state.window"></div>"#,
        r#"<div :data-value="state?.window"></div>"#,
    ] {
        assert!(lint_with_ssr(source).is_empty(), "{source}");
    }
}
