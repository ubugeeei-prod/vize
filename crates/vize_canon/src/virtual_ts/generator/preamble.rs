use vize_carton::config::VueVersion;
use vize_croquis::{Croquis, ScopeKind};

mod exact_optional;

use crate::virtual_ts::{
    import_meta::emit_import_meta_augmentation,
    scope::emit_slot_payload_helpers,
    types::{ComponentHelperModule, VirtualTsGenerationOptions},
};

// The helper text carries no explanatory comments: every generated file would
// copy them. In `$ComponentInstanceFor`, constructor arguments (templates,
// `new`) bind `Authored` and TSX binds `Jsx` through `$props`; `Src` is the TSX
// attribute type, whose union members may also each meet the declared props.
// `$ComponentInputGuard` is the TSX check: a required prop needs its camel or
// kebab key, not only as an optional one, and its camel value is checked against
// the declared type, so `undefined` is rejected unless the type admits it. Extra
// keys go through `$JsxExtras`, instantiated only when there are some: a props
// union without a discriminant (`K` is `never`) admits another member's keys with
// the types of the members declaring them, and a discriminated union admits the
// keys of every member whose discriminants the element's values can match. The
// `{ [K in 0 as ..]: .. }[0]` wrapper keeps inference from instantiating the
// check before the keys are known. Helpers inline `$IsAny` checks: each copy of
// this text is type-checked per embedded file, and an alias reference costs more.
const OWNER_SENSITIVE_COMPONENT_INSTANCE_HELPERS: &str = concat!(
    include_str!("../helpers/declarations/core-types.d.ts.txt"),
    include_str!("../helpers/declarations/vue3-types.d.ts.txt"),
    include_str!("../helpers/declarations/prop-keys.d.ts.txt"),
    include_str!("../component_prop_helpers.txt")
);
const OWNER_SENSITIVE_COMPONENT_INSTANCE_HELPER_EXPORTS: &str = concat!(
    "export type { __RuntimePropShape, __LooseRequired, __DefineProps, ",
    "__WithDefaultsArgs, __WithDefaultsResult, __Ref, __ShallowRef, ",
    "$UnownedComponentAttrs, $Prettify, $ComponentFallthroughProps };\n"
);

/// Keep helpers outside setup so public component aliases can refer to them.
pub(super) fn emit_module_preamble(
    ts: &mut crate::virtual_ts::TextBuf,
    summary: &Croquis,
    options: VirtualTsGenerationOptions<'_>,
    legacy_vue2: bool,
) {
    let exact_optional =
        exact_optional::applies(summary, options.check_options.exact_optional_property_types);
    if options.hoist_shared_preamble {
        if matches!(
            options.external_component_attrs_module,
            Some(ComponentHelperModule::Types)
        ) {
            // Pulls the checker globals and helpers into the host program once.
            // Declaration emit drops this import, so consumers see only helpers.
            // Like vue-tsc, only a file that leaves `checkUnknownProps` off
            // declares the props fallback (#11628).
            ts.push_str(if options.check_options.check_unknown_props {
                "import type {} from \"vize/virtual-ts-checker-strict\";\n"
            } else {
                "import type {} from \"vize/virtual-ts-checker\";\n"
            });
        } else {
            // Program helpers and global augmentation are shared once per project.
            ts.push_str("// Shared preamble hoisted to the program-wide __vize_helpers.d.ts\n");
        }
        if exact_optional {
            crate::virtual_ts::helpers::hygiene::emit_helper_text(
                ts,
                summary,
                &exact_optional::local_declarations(),
            );
        }
        if options.local_component_ownership_helpers {
            // TypeScript resolves property references through mapped-type
            // declarations. Sharing this alias bundle makes unrelated editor
            // SFCs appear to own the same prop symbol, so retain only this small
            // owner boundary in each generated editor module. Batch/declaration
            // projects keep their established fully-shared preamble.
            ts.push_str("// Keep public prop owners module-local for references and rename.\n");
            crate::virtual_ts::helpers::hygiene::emit_type_helpers(
                ts,
                summary,
                OWNER_SENSITIVE_COMPONENT_INSTANCE_HELPERS,
                false,
            );
            // Export helper aliases that are valid but optional for a given
            // SFC. TypeScript otherwise reports TS6196 under noUnusedLocals;
            // editor-only named type exports keep them module-local without
            // turning clean authored files into suggestion-only diagnostics.
            ts.push_str(OWNER_SENSITIVE_COMPONENT_INSTANCE_HELPER_EXPORTS);
        }
    } else {
        emit_import_meta_augmentation(ts, !options.omit_vite_client_reference);
        ts.push('\n');
    }
    ts.push_str("// ========== Module Scope (imports) ==========\n");
    if !options.hoist_shared_preamble {
        emit_embedded_helpers(
            ts,
            summary,
            legacy_vue2,
            options.dialect,
            options.external_component_attrs_module,
            exact_optional,
        );
    }
    emit_slot_payload_helpers(ts, summary, !options.hoist_shared_preamble);
}

/// Standalone native documents cannot rely on the program-wide ambient file.
fn emit_embedded_helpers(
    ts: &mut crate::virtual_ts::TextBuf,
    summary: &Croquis,
    legacy_vue2: bool,
    dialect: VueVersion,
    external_component_attrs_module: Option<ComponentHelperModule>,
    exact_optional: bool,
) {
    if !super::legacy_vue2::needs_legacy_vue2_helpers(legacy_vue2, dialect)
        && let Some(module) = external_component_attrs_module
    {
        let helpers = match module {
            ComponentHelperModule::Attributes => {
                crate::virtual_ts::helpers::LEGACY_CONTENT_MAPPER_TYPE_HELPERS
            }
            ComponentHelperModule::Types => crate::virtual_ts::helpers::CONTENT_MAPPER_TYPE_HELPERS,
        };
        crate::virtual_ts::helpers::hygiene::emit_type_helpers(
            ts,
            summary,
            &exact_optional::helpers(helpers, exact_optional),
            matches!(module, ComponentHelperModule::Types),
        );
    } else {
        crate::virtual_ts::helpers::hygiene::emit_type_helpers(
            ts,
            summary,
            &exact_optional::helpers(
                super::legacy_vue2::vue_type_helpers(legacy_vue2, dialect),
                exact_optional,
            ),
            false,
        );
    }
    if summary
        .scopes
        .iter()
        .any(|scope| scope.kind == ScopeKind::VMatch)
    {
        crate::virtual_ts::helpers::hygiene::emit_helper_text(
            ts,
            summary,
            include_str!("../helpers/pattern_matching.d.ts"),
        );
        ts.push('\n');
    }
}
