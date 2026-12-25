use std::path::Path;

use super::{
    merge_resolved_props_into_croquis_with_sources,
    merge_resolved_typed_props_into_croquis_with_sources,
};
use crate::croquis::{SfcCroquisOptions, analyze_sfc_descriptor};
use crate::script::TypeSourceSnapshot;
use crate::{SfcParseOptions, parse_sfc};
use vize_semantic::Croquis;

const TYPES: &str = "export interface Imported { external: number; shared?: string }\n\
                     export type Flag = boolean\n\
                     export type Partial<T> = { shadow: T }\n\
                     export default interface Default { fallback: string }\n";

type Merge = fn(
    Option<&vize_semantic::script_parser::ScriptParses<'_>>,
    &mut Croquis,
    &crate::SfcDescriptor<'_>,
    &str,
    &TypeSourceSnapshot,
);

fn merged(merge: Merge, (normal, setup): (&str, &str), filename: &Path) -> Croquis {
    let normal = if normal.is_empty() {
        vize_carton::String::default()
    } else {
        vize_carton::cstr!("<script lang=\"ts\">{normal}</script>\n")
    };
    let source = vize_carton::cstr!("{normal}<script setup lang=\"ts\">{setup}</script>");
    let descriptor = parse_sfc(&source, SfcParseOptions::default()).unwrap();
    let mut croquis = analyze_sfc_descriptor(&descriptor, None, SfcCroquisOptions::full());
    merge(
        None,
        &mut croquis,
        &descriptor,
        filename.to_str().unwrap(),
        &TypeSourceSnapshot::default(),
    );
    croquis
}

/// Everything the projection reads back from the merge.
fn facts(
    croquis: &Croquis,
) -> (
    Vec<(String, bool, Option<String>, Option<String>)>,
    Option<bool>,
) {
    let props = croquis
        .macros
        .props()
        .iter()
        .map(|prop| {
            (
                prop.name.to_string(),
                prop.required,
                prop.prop_type.as_deref().map(str::to_owned),
                croquis
                    .types
                    .resolved_prop_module(prop.name.as_str())
                    .map(str::to_owned),
            )
        })
        .collect();
    (props, croquis.types.resolved_props_complete())
}

fn modules(croquis: &Croquis) -> usize {
    croquis.types.resolved_world().unwrap().modules.len()
}

/// `(normal script, setup script, modules in the typed-props world)`: 1 is
/// the root script alone, 2 adds `./types`.
const CASES: &[(&str, &str, usize)] = &[
    // The props type is spelled in the SFC. Member types are never followed,
    // whatever they import, and neither is a type used outside the macro.
    (
        "",
        "import type { Imported } from './types'\n\
         defineProps<{ a: Imported | null; b?: string }>()",
        1,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         interface Props { a: Imported; 'quoted-key'?: number }\n\
         defineProps<Props>()",
        1,
    ),
    (
        "",
        "import type { Flag } from './types'\n\
         type Base = { a: string; b: number }\n\
         defineProps<Omit<Base, 'b'> & Required<{ c?: Flag }>>()",
        1,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         type Wrap<T> = { v: T }\n\
         defineProps<Wrap<Imported>>()",
        1,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         import { ref } from 'vue'\n\
         const state = ref<Imported | null>(null)\n\
         withDefaults(defineProps<{ label?: string }>(), { label: '' })",
        1,
    ),
    ("", "defineProps<{ a: string } | { b: number }>()", 1),
    // A normal script block is part of the root.
    (
        "import type { Imported } from './types'\n\
         export interface Props { a: Imported }",
        "defineProps<Props>()",
        1,
    ),
    // The props type reaches an import, so the full world is built.
    (
        "",
        "import type { Imported } from './types'\n\
         defineProps<Imported>()",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         withDefaults(defineProps<Imported>(), {})",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         type Props = Imported\n\
         defineProps<Props>()",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         interface Props extends Imported { own: string }\n\
         defineProps<Props>()",
        2,
    ),
    (
        "import type { Imported } from './types'\n\
         export interface Props extends Imported { own: string }",
        "defineProps<Props>()",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         defineProps<{ own: string } & Imported>()",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         defineProps<{ own: string } | Imported>()",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         defineProps<Pick<Imported, 'external'>>()",
        2,
    ),
    (
        "",
        "import type * as T from './types'\n\
         defineProps<T.Imported>()",
        2,
    ),
    (
        "",
        "import type * as T from './types'\n\
         interface Props extends T.Imported { own: string }\n\
         defineProps<Props>()",
        2,
    ),
    (
        "",
        "import type Default from './types'\n\
         defineProps<Default>()",
        2,
    ),
    ("", "defineProps<import('./types').Imported>()", 2),
    // An import named like a utility type is the import, not the utility.
    (
        "",
        "import type { Partial } from './types'\n\
         defineProps<Partial<{ a: string }>>()",
        2,
    ),
    // Incomplete without reaching an import: still the full world, as before.
    (
        "",
        "import type { Imported } from './types'\n\
         defineProps<{ [key: string]: Imported; a: string }>()",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         const state: Imported | null = null\n\
         defineProps<GlobalProps>()",
        2,
    ),
    (
        "",
        "import type { Imported } from './types'\n\
         interface Props { a: Imported }\n\
         interface Props { b: number }\n\
         defineProps<Props>()",
        2,
    ),
];

#[test]
fn typed_props_merge_equals_the_full_merge_and_reads_imports_only_when_reached() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("types.ts"), TYPES).unwrap();
    let filename = dir.path().join("App.vue");
    for (normal, setup, expected_modules) in CASES {
        let scripts = (*normal, *setup);
        let typed = merged(
            merge_resolved_typed_props_into_croquis_with_sources,
            scripts,
            &filename,
        );
        let full = merged(
            merge_resolved_props_into_croquis_with_sources,
            scripts,
            &filename,
        );
        assert_eq!(facts(&typed), facts(&full), "{setup}");
        assert_eq!(modules(&typed), *expected_modules, "{setup}");
    }
}

#[test]
fn typed_props_merge_expands_local_and_imported_props() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("types.ts"), TYPES).unwrap();
    let filename = dir.path().join("App.vue");
    let names = |script: &str| -> Vec<String> {
        let croquis = merged(
            merge_resolved_typed_props_into_croquis_with_sources,
            ("", script),
            &filename,
        );
        croquis
            .macros
            .props()
            .iter()
            .map(|prop| prop.name.to_string())
            .collect()
    };
    assert_eq!(
        names(
            "import type { Imported } from './types'\n\
             interface Props { a: Imported; b?: string }\n\
             defineProps<Props>()"
        ),
        ["a", "b"]
    );
    assert_eq!(
        names(
            "import type { Imported } from './types'\n\
             interface Props extends Imported { own: string }\n\
             defineProps<Props>()"
        ),
        ["own", "external", "shared"]
    );
    assert_eq!(
        names(
            "import type { Partial } from './types'\n\
             defineProps<Partial<{ a: string }>>()"
        ),
        ["shadow"]
    );
}
