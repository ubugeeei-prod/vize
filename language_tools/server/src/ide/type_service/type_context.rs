//! Type context construction.
//!
//! Builds a `vize_typechecker::TypeContext` from SFC descriptors by extracting
//! bindings from script blocks and adding Vue built-in globals.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "tower_lsp::lsp_types payloads take std `String`, built with `to_string()`"
)]

use super::TypeService;

impl TypeService {
    /// Build type context from SFC descriptor.
    pub(super) fn build_type_context(
        descriptor: &vize_compiler_sfc::SfcDescriptor,
    ) -> vize_typechecker::TypeContext {
        let mut ctx = vize_typechecker::TypeContext::new();

        // Extract bindings from script setup
        if let Some(ref script_setup) = descriptor.script_setup {
            Self::extract_bindings_from_script(&script_setup.content, &mut ctx);
        }

        // Extract bindings from regular script (for Options API)
        if let Some(ref script) = descriptor.script {
            Self::extract_bindings_from_script(&script.content, &mut ctx);
        }

        // Add Vue built-in globals
        Self::add_vue_globals(&mut ctx);

        ctx
    }

    /// Extract bindings from script content.
    fn extract_bindings_from_script(script: &str, ctx: &mut vize_typechecker::TypeContext) {
        // Use simple pattern matching to extract bindings
        // This is a simplified version - full implementation would use a proper parser

        // Find const/let/var declarations
        for pattern in ["const ", "let ", "var "] {
            let mut pos = 0;
            while let Some(start) = script.get(pos..).and_then(|rest| rest.find(pattern)) {
                let abs_start = pos + start + pattern.len();
                let Some(remaining) = script.get(abs_start..) else {
                    break;
                };

                // Extract the identifier
                if let Some(ident) = Self::extract_identifier(remaining) {
                    let kind = match pattern.trim() {
                        "const" => vize_typechecker::BindingKind::Const,
                        "let" => vize_typechecker::BindingKind::Let,
                        "var" => vize_typechecker::BindingKind::Var,
                        _ => vize_typechecker::BindingKind::Const,
                    };

                    // Try to infer type
                    let after_ident = remaining
                        .trim_start()
                        .get(ident.len()..)
                        .unwrap_or_default();
                    let type_info = Self::infer_binding_type(after_ident, &ident);

                    ctx.add_binding(
                        ident.clone(),
                        vize_typechecker::Binding::new(ident, type_info, kind),
                    );
                }

                pos = abs_start + 1;
            }
        }

        // Find function declarations
        let mut pos = 0;
        while let Some(start) = script.get(pos..).and_then(|rest| rest.find("function ")) {
            let abs_start = pos + start + 9;
            let Some(remaining) = script.get(abs_start..) else {
                break;
            };

            if let Some(ident) = Self::extract_identifier(remaining) {
                ctx.add_binding(
                    ident.clone(),
                    vize_typechecker::Binding::new(
                        ident,
                        vize_typechecker::TypeInfo::new(
                            "(...args: any[]) => any",
                            vize_typechecker::TypeKind::Function,
                        ),
                        vize_typechecker::BindingKind::Function,
                    ),
                );
            }

            pos = abs_start + 1;
        }

        // Find ref(), computed(), reactive() calls
        for (fn_name, kind) in [
            ("ref(", vize_typechecker::BindingKind::Ref),
            ("computed(", vize_typechecker::BindingKind::Computed),
            ("reactive(", vize_typechecker::BindingKind::Reactive),
        ] {
            let mut search_pos = 0;
            while let Some(fn_pos) = script.get(search_pos..).and_then(|rest| rest.find(fn_name)) {
                let abs_fn_pos = search_pos + fn_pos;

                // Look backwards for the binding name
                if let Some(binding_name) = Self::find_binding_before(script, abs_fn_pos) {
                    let type_info = match kind {
                        vize_typechecker::BindingKind::Ref => {
                            Self::infer_ref_call_type(script.get(abs_fn_pos..).unwrap_or_default())
                        }
                        vize_typechecker::BindingKind::Computed => vize_typechecker::TypeInfo::new(
                            "ComputedRef<unknown>",
                            vize_typechecker::TypeKind::Computed,
                        ),
                        vize_typechecker::BindingKind::Reactive => vize_typechecker::TypeInfo::new(
                            "Reactive<unknown>",
                            vize_typechecker::TypeKind::Reactive,
                        ),
                        _ => vize_typechecker::TypeInfo::unknown(),
                    };

                    ctx.add_binding(
                        binding_name.clone(),
                        vize_typechecker::Binding::new(binding_name, type_info, kind),
                    );
                }

                search_pos = abs_fn_pos + fn_name.len();
            }
        }
    }

    /// Extract an identifier from the start of a string.
    pub(super) fn extract_identifier(s: &str) -> Option<String> {
        let s = s.trim_start();
        let first = *s.as_bytes().first()?;

        // Must start with letter, underscore, or $
        if !first.is_ascii_alphabetic() && first != b'_' && first != b'$' {
            return None;
        }

        let end = s
            .bytes()
            .position(|c| !c.is_ascii_alphanumeric() && c != b'_' && c != b'$')
            .unwrap_or(s.len());

        s.get(..end).map(str::to_string)
    }

    /// Find the binding name before a function call like ref().
    fn find_binding_before(script: &str, fn_pos: usize) -> Option<String> {
        // Look for pattern like "const name = ref("
        let trimmed = script.get(..fn_pos)?.trim_end();

        // Should end with "= "
        let before_eq = trimmed.strip_suffix('=')?.trim_end();

        // Find the identifier before =
        let name_len = before_eq
            .bytes()
            .rev()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'$')
            .count();

        if name_len > 0 {
            before_eq
                .get(before_eq.len() - name_len..)
                .map(str::to_string)
        } else {
            None
        }
    }

    /// Infer type from binding initialization.
    pub(super) fn infer_binding_type(
        after_ident: &str,
        _ident: &str,
    ) -> vize_typechecker::TypeInfo {
        let trimmed = after_ident.trim_start();

        // Check for type annotation
        if let Some(annotation) = trimmed.strip_prefix(':') {
            // Has type annotation - extract it
            if let Some((type_str, _)) = annotation.split_once('=') {
                let type_str = type_str.trim();
                return vize_typechecker::TypeInfo::new(
                    type_str,
                    vize_typechecker::TypeKind::Unknown,
                );
            }
        }

        // Check for = and infer from value
        if let Some(stripped) = trimmed.strip_prefix('=') {
            let value = stripped.trim_start();

            // String literal
            if value.starts_with('"') || value.starts_with('\'') || value.starts_with('`') {
                return vize_typechecker::TypeInfo::string();
            }

            // Number
            if value
                .chars()
                .next()
                .map(|c| c.is_ascii_digit())
                .unwrap_or(false)
            {
                return vize_typechecker::TypeInfo::number();
            }

            // Boolean
            if value.starts_with("true") || value.starts_with("false") {
                return vize_typechecker::TypeInfo::boolean();
            }

            // ref()
            if let Some(type_arg) = value
                .strip_prefix("ref<")
                .and_then(|rest| rest.split_once('>').map(|(type_arg, _)| type_arg.trim()))
            {
                return vize_typechecker::TypeInfo::new(
                    vize_shared_lib::cstr!("Ref<{type_arg}>"),
                    vize_typechecker::TypeKind::Ref,
                );
            }
            if value.starts_with("ref(") {
                return Self::infer_ref_call_type(value);
            }

            // computed()
            if value.starts_with("computed(") {
                return vize_typechecker::TypeInfo::new(
                    "ComputedRef<unknown>",
                    vize_typechecker::TypeKind::Computed,
                );
            }

            // reactive()
            if value.starts_with("reactive(") {
                return vize_typechecker::TypeInfo::new(
                    "Reactive<unknown>",
                    vize_typechecker::TypeKind::Reactive,
                );
            }

            // Array literal
            if value.starts_with('[') {
                return vize_typechecker::TypeInfo::new(
                    "unknown[]",
                    vize_typechecker::TypeKind::Array,
                );
            }

            // Object literal
            if value.starts_with('{') {
                return vize_typechecker::TypeInfo::new(
                    "object",
                    vize_typechecker::TypeKind::Object,
                );
            }
        }

        vize_typechecker::TypeInfo::unknown()
    }

    /// Add Vue built-in globals to context.
    fn add_vue_globals(ctx: &mut vize_typechecker::TypeContext) {
        // Template globals
        ctx.globals.insert(
            vize_shared_lib::cstr!("$slots"),
            vize_typechecker::TypeInfo::new("Slots", vize_typechecker::TypeKind::Object),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$emit"),
            vize_typechecker::TypeInfo::new(
                "(event: string, ...args: any[]) => void",
                vize_typechecker::TypeKind::Function,
            ),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$attrs"),
            vize_typechecker::TypeInfo::new(
                "Record<string, unknown>",
                vize_typechecker::TypeKind::Object,
            ),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$refs"),
            vize_typechecker::TypeInfo::new(
                "Record<string, Element | ComponentPublicInstance | null>",
                vize_typechecker::TypeKind::Object,
            ),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$el"),
            vize_typechecker::TypeInfo::new("Element | null", vize_typechecker::TypeKind::Object),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$parent"),
            vize_typechecker::TypeInfo::new(
                "ComponentPublicInstance | null",
                vize_typechecker::TypeKind::Object,
            ),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$root"),
            vize_typechecker::TypeInfo::new(
                "ComponentPublicInstance",
                vize_typechecker::TypeKind::Object,
            ),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$data"),
            vize_typechecker::TypeInfo::new("object", vize_typechecker::TypeKind::Object),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$options"),
            vize_typechecker::TypeInfo::new("ComponentOptions", vize_typechecker::TypeKind::Object),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$props"),
            vize_typechecker::TypeInfo::new("object", vize_typechecker::TypeKind::Object),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$watch"),
            vize_typechecker::TypeInfo::new(
                "WatchStopHandle",
                vize_typechecker::TypeKind::Function,
            ),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$forceUpdate"),
            vize_typechecker::TypeInfo::new("() => void", vize_typechecker::TypeKind::Function),
        );
        ctx.globals.insert(
            vize_shared_lib::cstr!("$nextTick"),
            vize_typechecker::TypeInfo::new(
                "(callback?: () => void) => Promise<void>",
                vize_typechecker::TypeKind::Function,
            ),
        );
    }
}
