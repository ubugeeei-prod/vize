//! Inlay hints provider.
//!
//! Provides inlay hints for:
//! - Props destructure (show `#props.` prefix for destructured props in template and script)
//!
//! Uses vize_semantic for proper scope analysis to accurately identify destructured props.
//!
//! SFC blocks come from the resident descriptor (P5-6c): one parse per buffer
//! revision, shared with the other request paths.

mod builtin;
#[cfg(feature = "native")]
mod component;
mod expr_regions;
#[cfg(feature = "native")]
mod native;
mod script;
mod template;

#[cfg(test)]
mod binding_hint_tests;
#[cfg(test)]
mod i18n_hint_tests;
#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod prop_hint_tests;
#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod resident_tests;

use tower_lsp::lsp_types::{InlayHint, Position, Range, Url};
use vize_semantic::{Drawer, DrawerOptions};

use crate::ide::ecosystem;
use crate::ide::offset_to_position;
use crate::server::ServerState;

/// Inlay hint service.
pub struct InlayHintService;

enum ReactiveHints {
    LegacySyntax,
    BuiltinFacts,
    None,
}

impl InlayHintService {
    /// Inlay hints for a document range, from its resident descriptor.
    pub fn get_hints(
        state: &ServerState,
        content: &str,
        uri: &Url,
        range: Range,
    ) -> Vec<InlayHint> {
        Self::get_hints_with_ecosystem(state, content, uri, range, true)
    }

    /// Inlay hints for a document range, with optional ecosystem helpers.
    pub fn get_hints_with_ecosystem(
        state: &ServerState,
        content: &str,
        uri: &Url,
        range: Range,
        ecosystem_enabled: bool,
    ) -> Vec<InlayHint> {
        let Some(descriptor) = state.sfc_descriptor(uri, content) else {
            return Vec::new();
        };
        Self::hints_from_descriptor(content, uri, range, ecosystem_enabled, &descriptor)
    }

    /// Authored decorations independent of checker-owned type hints.
    pub(crate) fn decorations(
        state: &ServerState,
        content: &str,
        uri: &Url,
        range: Range,
        builtin_types: bool,
    ) -> Vec<InlayHint> {
        let Some(descriptor) = state.sfc_descriptor(uri, content) else {
            return Vec::new();
        };
        Self::descriptor_hints(
            content,
            uri,
            range,
            state.lsp_features().ecosystem,
            &descriptor,
            if builtin_types {
                ReactiveHints::BuiltinFacts
            } else {
                ReactiveHints::None
            },
        )
    }

    fn hints_from_descriptor(
        content: &str,
        uri: &Url,
        range: Range,
        ecosystem_enabled: bool,
        descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
    ) -> Vec<InlayHint> {
        Self::descriptor_hints(
            content,
            uri,
            range,
            ecosystem_enabled,
            descriptor,
            ReactiveHints::LegacySyntax,
        )
    }

    fn descriptor_hints(
        content: &str,
        uri: &Url,
        range: Range,
        ecosystem_enabled: bool,
        descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
        reactive_hints: ReactiveHints,
    ) -> Vec<InlayHint> {
        let mut hints = Vec::new();

        if ecosystem_enabled {
            ecosystem::i18n::collect_inlay_hints(content, descriptor, Some(uri), range, &mut hints);
        }

        // Use the Croquis drawer for proper scope analysis.
        let Some(ref script_setup) = descriptor.script_setup else {
            return hints;
        };

        // Analyze the script setup using croquis
        let mut analyzer = Drawer::with_options(DrawerOptions {
            analyze_script: true,
            ..Default::default()
        });
        if matches!(reactive_hints, ReactiveHints::BuiltinFacts) {
            analyzer.draw_script_setup_with_builtin_types(&script_setup.content);
        } else {
            analyzer.analyze_script_setup(&script_setup.content);
        }
        let croquis = analyzer.finish();

        // Get all prop names from defineProps (for template hints)
        let all_prop_names: Vec<&str> = croquis
            .macros
            .props()
            .iter()
            .map(|p| p.name.as_str())
            .collect();

        // Get props destructure info from the analysis (for script hints)
        let props_destructure = croquis.macros.props_destructure();

        // Collect local names of destructured props (for script)
        let destructured_local_names: Vec<&str> = props_destructure
            .map(|pd| pd.bindings.values().map(|b| b.local.as_str()).collect())
            .unwrap_or_default();

        // Get the defineProps call span to skip hints within the type definition
        let define_props_end = croquis
            .macros
            .define_props()
            .map(|call| call.end as usize)
            .unwrap_or(0);

        // Find usages of destructured props in script setup (only destructured ones)
        if !destructured_local_names.is_empty() {
            Self::collect_script_props_hints(
                &script_setup.content,
                script_setup.loc.start,
                content,
                &destructured_local_names,
                define_props_end,
                range,
                &mut hints,
            );
        }

        // Find usages of props in template (all props are available in template)
        if let Some(ref template) = descriptor.template
            && !all_prop_names.is_empty()
        {
            Self::collect_template_props_hints(
                &template.content,
                template.loc.start,
                content,
                &all_prop_names,
                range,
                &mut hints,
            );
        }

        // Reactive-binding inlay hints: show `: Ref<…>` / `: ComputedRef<…>`
        // after `const X = ref(...)` / `const X = computed(() => ...)` so the
        // editor surfaces the inferred wrapper without requiring hover.
        if matches!(reactive_hints, ReactiveHints::LegacySyntax) {
            Self::collect_reactive_binding_hints(
                &script_setup.content,
                script_setup.loc.start,
                content,
                &croquis,
                range,
                &mut hints,
            );
        } else if matches!(reactive_hints, ReactiveHints::BuiltinFacts) {
            Self::collect_builtin_hints(
                content,
                script_setup.loc.start,
                &croquis,
                range,
                &mut hints,
            );
        }

        hints
    }

    /// Append inlay hints for reactive binding declarations.
    fn collect_reactive_binding_hints(
        script: &str,
        script_offset: usize,
        full_content: &str,
        croquis: &vize_semantic::Croquis,
        range: Range,
        hints: &mut Vec<InlayHint>,
    ) {
        use tower_lsp::lsp_types::{InlayHintKind, InlayHintLabel, Position};
        use vize_semantic::reactivity::ReactiveKind;

        for source in vize_semantic::facts::reactivity_sources(croquis) {
            // Only attach the hint to ref-family bindings; reactive() objects
            // are direct, no wrapper to surface.
            let wrapper = match source.kind {
                ReactiveKind::Ref | ReactiveKind::ShallowRef | ReactiveKind::ToRef => "Ref",
                ReactiveKind::Computed => "ComputedRef",
                _ => continue,
            };
            // This document-only compatibility surface never invents a type
            // when syntax analysis cannot infer one. The server uses native
            // checker hints instead of this helper.
            let Some(value_type) = crate::ide::completion::infer_reactive_value_type(
                script,
                source.name.as_str(),
                source.kind,
            ) else {
                continue;
            };

            // Locate `const NAME =` in the script content. Anchoring on the
            // declaration keyword avoids matching usages inside expressions.
            let needle_const = vize_shared_lib::cstr!("const {} =", source.name.as_str());
            let needle_let = vize_shared_lib::cstr!("let {} =", source.name.as_str());
            let pos_in_script = script
                .find(needle_const.as_str())
                .map(|p| p + needle_const.len())
                .or_else(|| {
                    script
                        .find(needle_let.as_str())
                        .map(|p| p + needle_let.len())
                });
            let Some(pos_in_script) = pos_in_script else {
                continue;
            };
            // Anchor the hint at the position right after the binding name
            // (just before the `=`). That keeps the inlay rendered between
            // the identifier and the initializer.
            let name_end_in_script = script
                .get(..pos_in_script - " =".len())
                .map_or(0, |prefix| prefix.trim_end_matches(' ').len());
            let sfc_offset = script_offset + name_end_in_script;
            if sfc_offset > full_content.len() {
                continue;
            }
            let (line, character) = offset_to_position(full_content, sfc_offset);
            let position = Position { line, character };
            if !Self::position_in_range(position, range) {
                continue;
            }
            let label = vize_shared_lib::cstr!(": {}<{}>", wrapper, value_type);
            hints.push(InlayHint {
                position,
                label: InlayHintLabel::String(label.into()),
                kind: Some(InlayHintKind::TYPE),
                text_edits: None,
                tooltip: Some(tower_lsp::lsp_types::InlayHintTooltip::String(
                    vize_shared_lib::cstr!("Vue reactive binding ({})", wrapper).into(),
                )),
                padding_left: Some(true),
                padding_right: None,
                data: None,
            });
        }
    }

    /// Check if a position is within a range.
    fn position_in_range(pos: Position, range: Range) -> bool {
        if pos.line < range.start.line || pos.line > range.end.line {
            return false;
        }
        if pos.line == range.start.line && pos.character < range.start.character {
            return false;
        }
        if pos.line == range.end.line && pos.character > range.end.character {
            return false;
        }
        true
    }

    fn is_ident_char(c: u8) -> bool {
        c.is_ascii_alphanumeric() || c == b'_' || c == b'$'
    }
}

#[cfg(test)]
fn fresh_state() -> ServerState {
    ServerState::new()
}
