//! Script hover provider.
//!
//! and script bindings.
#![cfg_attr(
    feature = "native",
    expect(
        clippy::disallowed_types,
        reason = "the Corsa bridge is shared across LSP requests as `Arc<CorsaBridge>`"
    )
)]

use tower_lsp::lsp_types::Hover;
use vize_ast::BindingType;
use vize_semantic::{Drawer, DrawerOptions};

#[cfg(feature = "native")]
use std::sync::Arc;

#[cfg(feature = "native")]
use tower_lsp::lsp_types::{Position, Range};
#[cfg(feature = "native")]
use vize_shared_lib::cstr;

#[cfg(feature = "native")]
use vize_typechecker_session::CorsaBridge;

use super::{HoverBuilder, HoverService};
use crate::ide::{IdeContext, script_identifier};

#[cfg(feature = "native")]
mod reactive_type;
#[cfg(feature = "native")]
use reactive_type::hover_has_unknown_reactive_type;

impl HoverService {
    /// Get hover for script context.
    pub(super) fn hover_script(ctx: &IdeContext, is_setup: bool) -> Option<Hover> {
        let word = script_identifier::at_offset(&ctx.content, ctx.offset).unwrap_or_default();

        if word.is_empty() {
            return None;
        }

        // Check for Vue Composition API
        if let Some(hover) = Self::hover_vue_api(&word) {
            return Some(hover);
        }

        // Check for Vue macros (script setup only)
        if is_setup && let Some(hover) = Self::hover_vue_macro(&word) {
            return Some(hover);
        }

        // Try to get TypeScript type information from croquis analysis
        if let Some(hover) = super::backend::script_binding_type_hover(ctx, &word) {
            return Some(hover);
        }

        None
    }

    /// Get hover for script context with Corsa support.
    #[cfg(feature = "native")]
    pub(super) async fn hover_script_with_corsa(
        ctx: &IdeContext<'_>,
        is_setup: bool,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Option<Hover> {
        if let Some(hover) = Self::hover_module_specifier(ctx) {
            return Some(hover);
        }

        let word = script_identifier::at_offset(&ctx.content, ctx.offset).unwrap_or_default();

        if word.is_empty() {
            return None;
        }

        if let Some(hover) = Self::hover_vue_api(&word)
            .or_else(|| is_setup.then(|| Self::hover_vue_macro(&word)).flatten())
            .or_else(|| super::component_import::vue_component_import_hover(ctx, &word))
        {
            return Some(hover);
        }

        if let Some(bridge) = corsa_bridge.as_ref()
            && bridge.is_initialized()
            && let Some(mut converted) = Self::typed_script_hover(ctx, bridge).await
        {
            if hover_has_unknown_reactive_type(&converted)
                && let Some(fallback) = Self::hover_script(ctx, is_setup)
            {
                return Some(fallback);
            }
            super::component_import::rewrite_vue_component_import_hover(ctx, &word, &mut converted);
            return Some(converted);
        }

        // Fall back to croquis analysis
        Self::hover_script(ctx, is_setup)
    }

    /// Native script hover with its range mapped back to the authored file.
    #[cfg(feature = "native")]
    async fn typed_script_hover(ctx: &IdeContext<'_>, bridge: &CorsaBridge) -> Option<Hover> {
        use crate::ide::corsa_support;

        // A standalone Art setup has no canonical document; its setup
        // projection answers instead of the spelling-based fallback.
        if let Some(query) = corsa_support::open_art_script_query(ctx, bridge).await {
            let hover = bridge
                .hover(&query.request_uri, query.line, query.character)
                .await
                .ok()??;
            let range = hover
                .range
                .as_ref()
                .and_then(|range| query.authored_range(ctx, range));
            let mut converted = Self::convert_lsp_hover(hover);
            converted.range = range;
            return Some(converted);
        }

        let doc = corsa_support::open_canonical_virtual_document(ctx, bridge).await?;
        let (line, character) =
            corsa_support::canonical_source_offset_to_position(&doc, ctx.offset)?;
        let mut hover = bridge
            .hover(&doc.request_uri, line, character)
            .await
            .ok()??;
        if super::corsa::is_member_quick_info(&hover) {
            super::corsa::adopt_declaration_documentation(
                bridge,
                &doc.request_uri,
                (line, character),
                &mut hover,
            )
            .await;
        }
        super::corsa::instance_return::present(&mut hover, &ctx.content, || {
            super::corsa::instance_return::has_generated_return(&doc.virtual_result.code)
                && super::corsa::instance_return::at_context(ctx)
        });
        let mapped_range = hover
            .range
            .as_ref()
            .and_then(|range| corsa_support::map_canonical_lsp_range(ctx, &doc, range));
        let mut converted = Self::convert_lsp_hover(hover);
        if mapped_range.is_some() {
            converted.range = mapped_range;
        }
        Some(converted)
    }

    #[cfg(feature = "native")]
    fn hover_module_specifier(ctx: &IdeContext<'_>) -> Option<Hover> {
        let (specifier, span) = crate::ide::definition::module_specifier::specifier_span_at_offset(
            &ctx.content,
            ctx.offset,
        )?;
        let (start_line, start_character) =
            crate::ide::offset_to_position(&ctx.content, span.start);
        let (end_line, end_character) = crate::ide::offset_to_position(&ctx.content, span.end);
        let mut hover = HoverBuilder::new()
            .code("typescript", &cstr!("module \"{specifier}\""))
            .build();
        hover.range = Some(Range::new(
            Position::new(start_line, start_character),
            Position::new(end_line, end_character),
        ));
        Some(hover)
    }

    /// Get hover for TypeScript binding in script using croquis analysis.
    pub(super) fn hover_ts_binding_in_script(ctx: &IdeContext, word: &str) -> Option<Hover> {
        // Parse SFC to get script content
        let descriptor = ctx.descriptor()?;

        // Get the script content for type inference
        let script_content = descriptor
            .script_setup
            .as_ref()
            .map(|s| s.content.as_ref())
            .or_else(|| descriptor.script.as_ref().map(|s| s.content.as_ref()));

        // Create a drawer and analyze script.
        let drawer_options = DrawerOptions::full();
        let mut drawer = Drawer::with_options(drawer_options);
        if ctx.state.lsp_features().legacy_vue2 {
            drawer = drawer.with_legacy_vue2();
        } else if ctx.state.options_api_enabled() {
            drawer = drawer.with_options_api();
        }

        if let Some(ref script) = descriptor.script {
            drawer.analyze_script_plain(&script.content);
        }
        if let Some(ref script_setup) = descriptor.script_setup {
            drawer.analyze_script_setup(&script_setup.content);
        }

        let summary = drawer.finish();

        // Look up the binding in the analysis summary
        let binding_type = summary.get_binding_type(word)?;

        // Try to infer a more specific type from the script content
        let inferred_type = script_content
            .and_then(|content| Self::infer_type_from_script(content, word, binding_type))
            .unwrap_or_else(|| Self::binding_type_to_ts_display(binding_type).into());

        let kind_desc = Self::binding_type_to_description(binding_type);
        let signature = vize_shared_lib::cstr!("{word}: {inferred_type}");

        let mut builder = HoverBuilder::new()
            .title(word)
            .meta("Script binding")
            .code("typescript", &signature)
            .description(kind_desc);

        if summary.needs_value_in_script(word) {
            let tip =
                vize_shared_lib::cstr!("Use `{}.value` to read or write this ref in script.", word);
            builder = builder.section("Tip", &tip);
        }

        Some(builder.build())
    }

    /// Get hover for Vue Composition API.
    pub(super) fn hover_vue_api(word: &str) -> Option<Hover> {
        let (signature, description) = match word {
            "ref" => (
                "function ref<T>(value: T): Ref<T>",
                "Takes an inner value and returns a reactive and mutable ref object, which has a single property `.value` that points to the inner value.",
            ),
            "reactive" => (
                "function reactive<T extends object>(target: T): T",
                "Returns a reactive proxy of the object. The reactive conversion is \"deep\": it affects all nested properties.",
            ),
            "computed" => (
                "function computed<T>(getter: () => T): ComputedRef<T>",
                "Takes a getter function and returns a readonly reactive ref object for the returned value from the getter.",
            ),
            "watch" => (
                "function watch<T>(source: WatchSource<T>, callback: WatchCallback<T>): WatchStopHandle",
                "Watches one or more reactive data sources and invokes a callback function when the sources change.",
            ),
            "watchEffect" => (
                "function watchEffect(effect: () => void): WatchStopHandle",
                "Runs a function immediately while reactively tracking its dependencies and re-runs it whenever the dependencies are changed.",
            ),
            "onMounted" => (
                "function onMounted(callback: () => void): void",
                "Registers a callback to be called after the component has been mounted.",
            ),
            "onUnmounted" => (
                "function onUnmounted(callback: () => void): void",
                "Registers a callback to be called after the component has been unmounted.",
            ),
            "onBeforeMount" => (
                "function onBeforeMount(callback: () => void): void",
                "Registers a hook to be called right before the component is to be mounted.",
            ),
            "onBeforeUnmount" => (
                "function onBeforeUnmount(callback: () => void): void",
                "Registers a hook to be called right before a component instance is to be unmounted.",
            ),
            "onUpdated" => (
                "function onUpdated(callback: () => void): void",
                "Registers a callback to be called after the component has updated its DOM tree due to a reactive state change.",
            ),
            "onBeforeUpdate" => (
                "function onBeforeUpdate(callback: () => void): void",
                "Registers a hook to be called right before the component is about to update its DOM tree due to a reactive state change.",
            ),
            "toRef" => (
                "function toRef<T extends object, K extends keyof T>(object: T, key: K): Ref<T[K]>",
                "Creates a ref that is synced with a property of a reactive object.",
            ),
            "toRefs" => (
                "function toRefs<T extends object>(object: T): ToRefs<T>",
                "Converts a reactive object to a plain object where each property is a ref pointing to the corresponding property of the original object.",
            ),
            "unref" => (
                "function unref<T>(ref: T | Ref<T>): T",
                "Returns the inner value if the argument is a ref, otherwise return the argument itself.",
            ),
            "isRef" => (
                "function isRef<T>(r: Ref<T> | unknown): r is Ref<T>",
                "Checks if a value is a ref object.",
            ),
            "shallowRef" => (
                "function shallowRef<T>(value: T): ShallowRef<T>",
                "Shallow version of `ref()`. The inner value is stored and exposed as-is, and will not be made deeply reactive.",
            ),
            "shallowReactive" => (
                "function shallowReactive<T extends object>(target: T): T",
                "Shallow version of `reactive()`. Only the root level is reactive, nested objects are not converted.",
            ),
            "readonly" => (
                "function readonly<T extends object>(target: T): DeepReadonly<T>",
                "Takes an object and returns a readonly proxy of the original.",
            ),
            "nextTick" => (
                "function nextTick(callback?: () => void): Promise<void>",
                "Utility for waiting for the next DOM update flush.",
            ),
            _ => return None,
        };

        Some(
            HoverBuilder::new()
                .title(word)
                .meta("Vue Composition API")
                .code("typescript", signature)
                .description(description)
                .bullets(
                    "Usage",
                    &[
                        "Import from `vue` in normal scripts.",
                        "Works naturally in `<script setup>` and Composition API setup functions.",
                    ],
                )
                .link("Vue API Reference", "https://vuejs.org/api/")
                .build(),
        )
    }

    /// Get hover for Vue macros.
    pub(super) fn hover_vue_macro(word: &str) -> Option<Hover> {
        let (signature, description) = match word {
            "defineArt" => (
                "function defineArt<T>(component: T, options?: ArtOptions): void",
                "Musea compiler macro to select an explicit target when template inference is ambiguous.",
            ),
            "defineArtMeta" => (
                "function defineArtMeta(options: ArtOptions): void",
                "Musea compiler macro for optional gallery metadata.",
            ),
            "defineProps" => (
                "function defineProps<T>(): T",
                "Compiler macro to declare component props. Only usable inside `<script setup>`.",
            ),
            "defineEmits" => (
                "function defineEmits<T>(): T",
                "Compiler macro to declare component emits. Only usable inside `<script setup>`.",
            ),
            "defineExpose" => (
                "function defineExpose(exposed: Record<string, any>): void",
                "Compiler macro to explicitly expose properties to the parent via template refs.",
            ),
            "defineOptions" => (
                "function defineOptions(options: ComponentOptions): void",
                "Compiler macro to declare component options. Only usable inside `<script setup>`.",
            ),
            "defineSlots" => (
                "function defineSlots<T>(): T",
                "Compiler macro for typed slots. Only usable inside `<script setup>`.",
            ),
            "defineModel" => (
                "function defineModel<T>(name?: string, options?: DefineModelOptions): ModelRef<T>",
                "Compiler macro to declare a two-way binding prop with corresponding update event.",
            ),
            "withDefaults" => (
                "function withDefaults<T>(props: T, defaults: Partial<T>): T",
                "Provides default values for props when using type-only props declaration.",
            ),
            _ => return None,
        };

        Some(
            HoverBuilder::new()
                .title(word)
                .meta("Vue compiler macro")
                .code("typescript", signature)
                .description(description)
                .bullets(
                    "Macro behavior",
                    &[
                        "Only usable inside `<script setup>`.",
                        "No runtime import is required because the SFC compiler handles it.",
                    ],
                )
                .build(),
        )
    }

    /// Convert BindingType to TypeScript type display string.
    pub(super) fn binding_type_to_ts_display(binding_type: BindingType) -> &'static str {
        match binding_type {
            BindingType::SetupRef => "Ref<unknown>",
            BindingType::SetupMaybeRef => "MaybeRef<unknown>",
            BindingType::SetupReactiveConst => "Reactive<unknown>",
            BindingType::SetupConst => "const",
            BindingType::SetupLet => "let",
            BindingType::Props => "Props",
            BindingType::PropsAliased => "Props (aliased)",
            BindingType::Data => "data",
            BindingType::Options => "options",
            BindingType::LiteralConst => "literal const",
            BindingType::JsGlobalUniversal => "global (universal)",
            BindingType::JsGlobalBrowser => "global (browser)",
            BindingType::JsGlobalNode => "global (node)",
            BindingType::JsGlobalDeno => "global (deno)",
            BindingType::JsGlobalBun => "global (bun)",
            BindingType::VueGlobal => "Vue global",
            BindingType::ExternalModule => "imported module",
        }
    }

    /// Convert BindingType to human-readable description.
    pub(super) fn binding_type_to_description(binding_type: BindingType) -> &'static str {
        match binding_type {
            BindingType::SetupRef => {
                "Reactive reference created with `ref()`. Access `.value` in script, auto-unwrapped in template."
            }
            BindingType::SetupMaybeRef => {
                "Value that may be a ref. Use `unref()` or `toValue()` to access in script."
            }
            BindingType::SetupReactiveConst => {
                "Reactive object created with `reactive()`. Properties are reactive."
            }
            BindingType::SetupConst => {
                "Constant binding from script setup. Non-reactive unless wrapped."
            }
            BindingType::SetupLet => {
                "Mutable binding from script setup. Changes won't trigger reactivity."
            }
            BindingType::Props => "Component prop. Read-only in the component.",
            BindingType::PropsAliased => "Destructured prop with alias. Read-only.",
            BindingType::Data => "Reactive data from Options API `data()` function.",
            BindingType::Options => "Binding from Options API (methods, computed, etc.).",
            BindingType::LiteralConst => "Literal constant value, hoisted for optimization.",
            BindingType::JsGlobalUniversal => "JavaScript global available in all environments.",
            BindingType::JsGlobalBrowser => "Browser-specific global (window, document, etc.).",
            BindingType::JsGlobalNode => "Node.js-specific global (process, Buffer, etc.).",
            BindingType::JsGlobalDeno => "Deno-specific global.",
            BindingType::JsGlobalBun => "Bun-specific global.",
            BindingType::VueGlobal => "Vue template global ($slots, $emit, $attrs, etc.).",
            BindingType::ExternalModule => "Imported from external module.",
        }
    }
}
