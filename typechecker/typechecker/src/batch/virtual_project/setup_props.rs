use std::path::Path;

use vize_carton::{CompactString, FxHashSet};
use vize_semantic::{
    BindingType, Croquis, macros::PropDefinition, script_parser::with_shared_parse,
};
use vize_compiler_sfc::{
    SfcDescriptor,
    croquis::{SfcScriptParses, merge_resolved_typed_props_into_croquis_with_sources},
};

#[cfg(all(test, unix))]
mod bare_specifier_tests;
mod cache;
mod default_props;
mod imports;
mod runtime_props;
mod syntax;

pub(super) use cache::RuntimePropResolveCache;

use crate::virtual_ts::RESOLVED_RUNTIME_DEFAULT;
use default_props::merge_type_based_with_defaults_into_croquis;
use imports::{RuntimePropVisitSet, collect_imports, find_imported_runtime_binding};
use runtime_props::{resolve_imported_runtime_props, resolve_inline_runtime_props};
use syntax::runtime_arg_identifier;

pub(super) fn augment_type_based_props_from_script_context(
    parses: Option<&vize_semantic::script_parser::ScriptParses<'_>>,
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    path: &Path,
    cache: &RuntimePropResolveCache,
) {
    // Only typed props and generic typed slots consume the lexical world.
    // Script-only SFCs and ordinary runtime props keep their Croquis facts.
    if croquis
        .macros
        .define_props()
        .and_then(|call| call.type_args.as_ref())
        .is_some()
        || (croquis.macros.define_slots().and_then(|call| call.type_args.as_ref()).is_some()
            && croquis.scopes.iter().any(|scope| matches!(scope.data(), vize_semantic::ScopeData::ScriptSetup(setup) if setup.generic.is_some())))
    {
        let path_string = path.to_string_lossy();
        merge_resolved_typed_props_into_croquis_with_sources(
            parses,
            croquis,
            descriptor,
            path_string.as_ref(),
            &cache.type_sources,
        );
    }
    merge_imported_runtime_props_into_croquis(parses, croquis, descriptor, path, cache);

    let script_setup_source = descriptor
        .script_setup
        .as_ref()
        .map(|script| script.content.as_ref());
    if let Some(script_setup_source) = script_setup_source {
        merge_type_based_with_defaults_into_croquis(
            parses,
            croquis,
            script_setup_source,
            descriptor
                .script
                .as_ref()
                .map(|script| script.content.as_ref()),
            path,
            cache,
        );
    }
}

fn merge_imported_runtime_props_into_croquis(
    parses: Option<&vize_semantic::script_parser::ScriptParses<'_>>,
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    path: &Path,
    cache: &RuntimePropResolveCache,
) {
    let Some(script_setup) = descriptor.script_setup.as_ref() else {
        return;
    };
    let Some(runtime_arg) = croquis
        .macros
        .define_props()
        .filter(|call| call.type_args.is_none())
        .and_then(|call| call.runtime_args.as_deref())
    else {
        return;
    };

    let mut visited = RuntimePropVisitSet::default();
    let props = if let Some(runtime_binding) = runtime_arg_identifier(runtime_arg) {
        let import =
            find_imported_runtime_binding(&script_setup.content, runtime_binding).or_else(|| {
                descriptor.script.as_ref().and_then(|script| {
                    find_imported_runtime_binding(&script.content, runtime_binding)
                })
            });
        let Some(import) = import else {
            return;
        };
        let props = resolve_imported_runtime_props(
            path,
            import.source.as_str(),
            import.imported.as_str(),
            runtime_binding,
            &mut visited,
            cache,
        );
        // The listing is partial: leave the props unlisted, so the contract
        // and the template are typed from the checker's `typeof` the object.
        if visited.has_unlisted_spread() {
            return;
        }
        props
    } else {
        // The block's own language, through the projection's parse of it: a
        // `.vue` path would read `lang="ts"` source as JavaScript.
        let source_type = SfcScriptParses::compile_language(script_setup.lang.as_deref());
        let companion_imports = descriptor
            .script
            .as_ref()
            .map(|script| {
                let source_type = SfcScriptParses::compile_language(script.lang.as_deref());
                with_shared_parse(parses, &script.content, source_type, |parsed| {
                    collect_imports(&parsed.program)
                        .into_iter()
                        .map(|(local, import)| (CompactString::from(local), import))
                        .collect::<Vec<_>>()
                })
            })
            .unwrap_or_default();
        resolve_inline_runtime_props(
            parses,
            &script_setup.content,
            source_type,
            &companion_imports,
            path,
            &mut visited,
            cache,
        )
    };
    if props.is_empty() {
        return;
    }

    merge_resolved_runtime_props_into_croquis(croquis, props);
}

fn merge_resolved_runtime_props_into_croquis(croquis: &mut Croquis, props: Vec<PropDefinition>) {
    croquis.macros.set_resolved_prop_defaults(
        props
            .iter()
            .filter(|prop| prop.default_value.is_some())
            .map(|prop| prop.name.clone())
            .collect(),
    );

    let mut known: FxHashSet<_> = croquis
        .macros
        .props()
        .iter()
        .map(|prop| prop.name.clone())
        .collect();
    for mut prop in props {
        if known.contains(&prop.name) {
            if let Some(prop_type) = prop.prop_type.as_deref() {
                croquis
                    .macros
                    .refine_unknown_prop_type(prop.name.as_str(), prop_type);
            }
            continue;
        }
        known.insert(prop.name.clone());
        if !croquis.has_binding(prop.name.as_str()) {
            croquis.note_binding(prop.name.as_str(), BindingType::Props);
        }
        if prop.default_value.as_deref() == Some(RESOLVED_RUNTIME_DEFAULT) {
            prop.default_value = None;
        }
        croquis.macros.add_prop(prop);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn augment(source: &str) -> Croquis {
        augment_at(source, Path::new("/project/src/Component.vue"))
    }

    fn augment_at(source: &str, path: &Path) -> Croquis {
        let descriptor =
            vize_compiler_sfc::parse_sfc(source, vize_compiler_sfc::SfcParseOptions::default())
                .unwrap();
        let mut croquis = vize_compiler_sfc::croquis::analyze_sfc_descriptor(
            &descriptor,
            None,
            vize_compiler_sfc::croquis::SfcCroquisOptions::full(),
        );
        augment_type_based_props_from_script_context(
            None,
            &mut croquis,
            &descriptor,
            path,
            &RuntimePropResolveCache::default(),
        );
        croquis
    }

    #[test]
    fn batch_builds_the_type_world_only_for_typed_props() {
        for source in [
            "<script setup lang=\"ts\">const count = 1;</script>",
            "<script setup lang=\"ts\">defineProps({ label: String });</script>",
        ] {
            assert!(augment(source).types.resolved_world().is_none(), "{source}");
        }

        let typed = augment("<script setup lang=\"ts\">defineProps<{ label: string }>();</script>");
        assert!(typed.types.resolved_world().is_some());
        assert!(typed.macros.props().iter().any(|prop| prop.name == "label"));
    }

    #[test]
    fn batch_reads_no_import_for_props_spelled_in_the_component() {
        let typed = augment(
            "<script setup lang=\"ts\">import type { State } from './store';\n\
             import { inject } from 'vue';\n\
             const state = inject<State>('state');\n\
             defineProps<{ label: string; state?: State | null }>();</script>",
        );
        let world = typed.types.resolved_world().unwrap();
        assert_eq!(world.modules.len(), 1);
        assert_eq!(typed.types.resolved_props_complete(), Some(true));
        let props: Vec<_> = typed
            .macros
            .props()
            .iter()
            .map(|prop| (prop.name.as_str(), prop.required))
            .collect();
        assert_eq!(props, [("label", true), ("state", false)]);
    }

    #[test]
    fn a_loaded_import_settles_whether_props_may_be_a_union() {
        let project = tempfile::tempdir().unwrap();
        std::fs::write(
            project.path().join("types.ts"),
            "export interface Plain { a: string }\n\
             export type Literal = { a: '}' };\n\
             export type Union = { a: 1 } | { b: 2 };\n\
             export type Mapped = Partial<Plain>;\n",
        )
        .unwrap();
        std::fs::write(
            project.path().join("barrel.ts"),
            "export type { Plain as Renamed } from './types';\n",
        )
        .unwrap();
        for (import, may_be_union) in [
            ("{ Plain as Props } from './types'", false),
            ("{ Literal as Props } from './types'", false),
            ("{ Renamed as Props } from './barrel'", false),
            ("{ Union as Props } from './types'", true),
            ("{ Mapped as Props } from './types'", true),
            ("{ Missing as Props } from './types'", true),
            ("{ Props } from './absent'", true),
        ] {
            let script = vize_carton::cstr!("import type {import};\ndefineProps<Props>();");
            let source = vize_carton::cstr!("<script setup lang=\"ts\">\n{script}\n</script>");
            let croquis = augment_at(&source, &project.path().join("Component.vue"));
            assert_eq!(
                crate::virtual_ts::props_may_be_union(&croquis, Some(&script)),
                may_be_union,
                "{import}"
            );
        }
    }

    #[test]
    fn generic_slot_contracts_without_typed_props_have_a_root_world() {
        let typed = augment(
            "<script setup lang=\"ts\" generic=\"T extends object\">\
             defineSlots<{ [K in `${keyof T & string}-cell`]: (p: { row: T }) => unknown }>();</script>",
        );
        let world = typed
            .types
            .resolved_world()
            .expect("typed generic slots need lexical types");
        assert_eq!(world.modules.len(), 1);
        let resolved = world.resolve_slot_signatures(
            "{ [K in `${keyof T & string}-cell`]: (p: { row: T }) => unknown }",
            "T extends object",
        );
        assert!(resolved.complete);
        let unsupported = augment(
            "<script setup lang=\"ts\" generic=\"T\">import type { Unused } from './unused';\
             defineSlots<T extends string ? {} : never>();</script>",
        );
        assert_eq!(unsupported.types.resolved_world().unwrap().modules.len(), 1);
    }

    #[test]
    fn resolved_runtime_defaults_keep_presence_separate_from_authored_metadata() {
        let mut croquis = Croquis::default();
        merge_resolved_runtime_props_into_croquis(
            &mut croquis,
            vec![
                PropDefinition {
                    name: "resolved".into(),
                    prop_type: Some("string".into()),
                    required: false,
                    default_value: Some(RESOLVED_RUNTIME_DEFAULT.into()),
                },
                PropDefinition {
                    name: "authored".into(),
                    prop_type: Some("number".into()),
                    required: true,
                    default_value: Some("42".into()),
                },
            ],
        );

        let mut resolved = croquis.macros.resolved_prop_defaults().collect::<Vec<_>>();
        resolved.sort_unstable();
        assert_eq!(resolved, ["authored", "resolved"]);
        assert_eq!(
            croquis
                .macros
                .props()
                .iter()
                .map(|prop| (
                    prop.name.as_str(),
                    prop.prop_type.as_deref(),
                    prop.required,
                    prop.default_value.as_deref(),
                ))
                .collect::<Vec<_>>(),
            [
                ("resolved", Some("string"), false, None),
                ("authored", Some("number"), true, Some("42")),
            ]
        );
    }

    #[test]
    fn inline_spreads_resolve_beside_typescript_only_syntax() {
        // A typed parameter is a syntax error in JavaScript, so reading the
        // `lang="ts"` block as the `.vue` path's language dropped the spread.
        for lang in ["ts", "tsx"] {
            let croquis = augment(&vize_carton::cstr!(
                "<script setup lang=\"{lang}\">const shared = {{ target: String }};\n\
                 defineProps({{ ...shared, size: {{ type: String, validator: (value: string) => value.length > 0 }} }});</script>"
            ));
            let mut names = croquis
                .macros
                .props()
                .iter()
                .map(|prop| prop.name.as_str())
                .collect::<Vec<_>>();
            names.sort_unstable();
            assert_eq!(names, ["size", "target"], "{lang}");
        }
    }

    #[test]
    fn inline_spreads_read_imports_of_the_plain_script_block() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("shared.ts"),
            "export const sharedProps = { target: String };\n",
        )
        .unwrap();
        let croquis = augment_at(
            "<script lang=\"ts\">import { sharedProps } from './shared';</script>\n\
             <script setup lang=\"ts\">defineProps({ ...sharedProps, size: String });</script>",
            &dir.path().join("Component.vue"),
        );
        let mut names = croquis
            .macros
            .props()
            .iter()
            .map(|prop| prop.name.as_str())
            .collect::<Vec<_>>();
        names.sort_unstable();
        assert_eq!(names, ["size", "target"]);
    }

    #[test]
    fn imported_props_with_an_unlisted_spread_stay_typed_from_the_checker() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("props.ts"),
            "import { useAriaProps } from './aria';\n\
             export const listed = { size: String };\n\
             export const partial = { size: String, ...useAriaProps(['ariaLabel']) };\n",
        )
        .unwrap();
        std::fs::write(
            dir.path().join("aria.ts"),
            "export const useAriaProps = (keys: string[]) => Object.fromEntries(keys.map((key) => [key, String]));\n",
        )
        .unwrap();
        let names = |binding: &str| {
            let croquis = augment_at(
                &vize_carton::cstr!(
                    "<script setup lang=\"ts\">import {{ {binding} }} from './props';\ndefineProps({binding});</script>"
                ),
                &dir.path().join("Component.vue"),
            );
            croquis
                .macros
                .props()
                .iter()
                .map(|prop| vize_carton::String::from(prop.name.as_str()))
                .collect::<Vec<_>>()
        };
        assert_eq!(names("listed"), ["size"]);
        // A partial listing would hide `ariaLabel`; none at all keeps the
        // component on `typeof partial`.
        assert_eq!(names("partial"), Vec::<vize_carton::String>::new());
    }
}
