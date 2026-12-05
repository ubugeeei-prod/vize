#![expect(clippy::unwrap_used, reason = "tests assert by panicking")]

use super::component_props_tests::resolve_tsgo_binary;
mod project;
use project::{MemberCompletionRoute, component_member_completion_labels};

const ORIGIN_PARENT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/Parent.vue.txt"
));
const MODULE_ORIGIN_PARENT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-module-origins-14502/Parent.vue.txt"
));
const ORIGIN_CHILD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/Child.vue.txt"
));
const FOREIGN_GLOBAL: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/foreign.d.ts.txt"
));
const FOREIGN_MODULE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/foreign.ts.txt"
));

/// Verify the script member route against a generated Vue 3 component that
/// also contributes an authored value member.
#[test]
fn imported_component_member_completion_hides_generated_contract_fields() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let source = r#"<script setup lang="ts">
import Child from './Child.vue'
const AuthoredChild = Object.assign(Child, { authoredMember: true as const })
AuthoredChild.
</script>
"#;
        let (raw_labels, labels) = component_member_completion_labels(
            corsa_path,
            r#"<script setup lang="ts">
defineProps<{ someMessage: string }>()
</script>
"#,
            source,
            "AuthoredChild.",
            MemberCompletionRoute::Script,
            false,
            &[],
        )
        .await;

        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| label.as_str() == "__vizeComponentMarker")
                .count(),
            1,
            "the checker response must prove that this is a generated component: {raw_labels:?}"
        );
        assert_eq!(
            labels
                .iter()
                .filter(|label| label.as_str() == "authoredMember")
                .map(String::as_str)
                .collect::<Vec<_>>(),
            ["authoredMember"],
            "the authored component value member must survive: {labels:?}"
        );
        assert_eq!(
            generated_member_labels(&labels),
            Vec::<&str>::new(),
            "generated component contract members leaked: {labels:?}"
        );
    });
}

/// Verify that template member access passes through the same canonical
/// visibility filter as script member access.
#[test]
fn template_component_member_completion_hides_generated_contract_fields() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let source = r#"<script setup lang="ts">
import Child from './Child.vue'
const AuthoredChild = Object.assign(Child, { authoredMember: true as const })
</script>
<template>{{ AuthoredChild. }}</template>
"#;
        let (raw_labels, labels) = component_member_completion_labels(
            corsa_path,
            r#"<script setup lang="ts">
defineProps<{ someMessage: string }>()
</script>
"#,
            source,
            "AuthoredChild.",
            MemberCompletionRoute::Template,
            false,
            &[],
        )
        .await;

        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| label.as_str() == "__vizeComponentMarker")
                .count(),
            1,
            "the raw template response must contain the generated marker: {raw_labels:?}"
        );
        assert!(
            !labels.is_empty(),
            "the template route must return checker items: {labels:?}"
        );
        assert_eq!(
            labels
                .iter()
                .filter(|label| label.as_str() == "authoredMember")
                .map(String::as_str)
                .collect::<Vec<_>>(),
            ["authoredMember"],
            "the authored template component member must survive: {labels:?}"
        );
        assert_eq!(
            generated_member_labels(&labels),
            Vec::<&str>::new(),
            "generated component contract members leaked in a template: {labels:?}"
        );
    });
}

/// Verify that a Vue 2 emit-only contract is filtered even though it carries
/// no Vue 3 component marker and declares no slots.
#[test]
fn legacy_component_member_completion_hides_unmarked_generated_contract_fields() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let source = r#"<script setup lang="ts">
import Child from './Child.vue'
Child.
</script>
"#;
        let (raw_labels, labels) = component_member_completion_labels(
            corsa_path,
            r#"<script setup lang="ts">
defineEmits<{ save: [id: number] }>()
</script>
"#,
            source,
            "Child.",
            MemberCompletionRoute::Script,
            true,
            &[],
        )
        .await;

        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| label.as_str() == "__vizeComponentMarker")
                .count(),
            0,
            "the legacy control must remain unmarked: {raw_labels:?}"
        );
        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| { label.strip_suffix('?').unwrap_or(label) == "__vizeEmitProps" })
                .count(),
            1,
            "the legacy checker response must carry generated emit props: {raw_labels:?}"
        );
        assert_eq!(
            generated_member_labels(&labels),
            Vec::<&str>::new(),
            "generated legacy component contract members leaked: {labels:?}"
        );
    });
}

/// Ambient helpers belong to the generated preamble, while foreign globals
/// and the closest authored declarations keep their native completion identity.
#[test]
fn script_completion_hides_owned_globals_and_preserves_authored_shadowing() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let foreign = [
            ("foreign.d.ts", FOREIGN_GLOBAL),
            ("foreign.ts", FOREIGN_MODULE),
        ];
        for (body, cursor, expected) in [
            (MODULE_ORIGIN_PARENT, "val", vec!["__vizeForeignGlobal"]),
            ("const value = 1;\nval", "val", vec!["__vizeForeignGlobal"]),
            (
                "const __vizeDirective = 1;\n__vizeDirective",
                "__vizeDirective",
                vec!["__vizeDirective", "__vizeForeignGlobal"],
            ),
            (
                "import { __vizeDirective } from './foreign';\n__vizeDirective",
                "__vizeDirective",
                vec!["__vizeDirective", "__vizeForeignGlobal"],
            ),
            (
                "function nested() { const __vizeDirective = 1; }\nconst value = 1;\nval",
                "val",
                vec!["__vizeForeignGlobal"],
            ),
            (
                "const __vizeFunctionalSlots = 1;\n__vizeFunctionalSlots",
                "__vizeFunctionalSlots",
                vec!["__vizeForeignGlobal", "__vizeFunctionalSlots"],
            ),
            (
                "import { __vizeDirective as __vizeFunctionalSlots } from './foreign';\n__vizeFunctionalSlots",
                "__vizeFunctionalSlots",
                vec!["__vizeForeignGlobal", "__vizeFunctionalSlots"],
            ),
            (
                "function nested() { const __vizeFunctionalSlots = 1; }\nconst value = 1;\nval",
                "val",
                vec!["__vizeForeignGlobal"],
            ),
        ] {
            let source = origin_source(body);
            let (raw, labels) = component_member_completion_labels(
                corsa_path.clone(),
                ORIGIN_CHILD,
                &source,
                cursor,
                MemberCompletionRoute::Script,
                false,
                &foreign,
            )
            .await;
            assert!(
                raw.iter().any(|name| name == "__vizeForeignGlobal"),
                "the foreign global must be present in the real checker response: {raw:?}"
            );
            let mut actual = generated_member_labels(&labels);
            actual.sort_unstable();
            assert_eq!(actual, expected, "authored script: {source}");
        }
    });
}

/// The non-file fallback must use the same owned global catalog while mapped
/// local/imported shadows and unrelated ambient globals keep their identity.
#[test]
fn non_file_script_completion_preserves_authored_and_foreign_origins() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let foreign = [
            ("foreign.d.ts", FOREIGN_GLOBAL),
            ("foreign.ts", FOREIGN_MODULE),
        ];
        for setup in [true, false] {
            for (body, cursor, expected) in [
                (MODULE_ORIGIN_PARENT, "val", vec!["__vizeForeignGlobal"]),
                ("const value = 1;\nval", "val", vec!["__vizeForeignGlobal"]),
                (
                    "const __vizeDirective = 1;\n__vizeDirective",
                    "__vizeDirective",
                    vec!["__vizeDirective", "__vizeForeignGlobal"],
                ),
                (
                    "import { __vizeDirective } from './foreign';\n__vizeDirective",
                    "__vizeDirective",
                    vec!["__vizeDirective", "__vizeForeignGlobal"],
                ),
                (
                    "function nested() { const __vizeDirective = 1; __vizeDirective }",
                    "__vizeDirective",
                    vec!["__vizeDirective", "__vizeForeignGlobal"],
                ),
                (
                    "function nested() { const __vizeDirective = 1; }\nconst value = 1;\nval",
                    "val",
                    vec!["__vizeForeignGlobal"],
                ),
                (
                    "const __vizeFunctionalSlots = 1;\n__vizeFunctionalSlots",
                    "__vizeFunctionalSlots",
                    vec!["__vizeForeignGlobal", "__vizeFunctionalSlots"],
                ),
                (
                    "import { __vizeDirective as __vizeFunctionalSlots } from './foreign';\n__vizeFunctionalSlots",
                    "__vizeFunctionalSlots",
                    vec!["__vizeForeignGlobal", "__vizeFunctionalSlots"],
                ),
                (
                    "function nested() { const __vizeFunctionalSlots = 1; }\nconst value = 1;\nval",
                    "val",
                    vec!["__vizeForeignGlobal"],
                ),
            ] {
                let mut source = origin_source(body);
                if !setup {
                    source = source.replace("<script setup", "<script");
                }
                let (raw, labels) = component_member_completion_labels(
                    corsa_path.clone(),
                    ORIGIN_CHILD,
                    &source,
                    cursor,
                    MemberCompletionRoute::NonFileScript,
                    false,
                    &foreign,
                )
                .await;
                assert!(
                    raw.iter()
                        .any(|name| name == "__vizeComponentGlobalHtmlAttrs"),
                    "owned global absent from checker: {raw:?}"
                );
                assert!(
                    raw.iter().any(|name| name == "__vizeForeignGlobal"),
                    "foreign global absent from checker: {raw:?}"
                );
                let mut actual = generated_member_labels(&labels);
                actual.sort_unstable();
                assert_eq!(actual, expected, "non-file authored script: {source}");
            }
        }
    });
}

/// Select generated private labels outside assertion macros so Davinci's
/// assertions remain exact full-vector comparisons.
fn generated_member_labels(labels: &[String]) -> Vec<&str> {
    labels
        .iter()
        .map(String::as_str)
        .filter(|label| label.starts_with("__vize"))
        .collect()
}

fn origin_source(body: &str) -> String {
    if body == MODULE_ORIGIN_PARENT {
        body.to_owned()
    } else {
        ORIGIN_PARENT.replace("const value = 1;\nval", body)
    }
}
