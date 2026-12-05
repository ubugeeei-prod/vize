//! Same-name foreign values are distinct from the generated module auto-import.

use super::*;

macro_rules! input {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/lsp/completion-module-origins-14502/",
            $name
        ))
    };
}

async fn preserve_foreign_value(
    corsa_path: std::path::PathBuf,
    source: &str,
    ambient: &str,
    module: Option<&str>,
) {
    let mut extra = vec![("ambient.d.ts", ambient)];
    if let Some(module) = module {
        extra.push(("foreign.ts", module));
    }
    for route in [
        MemberCompletionRoute::Script,
        MemberCompletionRoute::NonFileScript,
    ] {
        for setup in [true, false] {
            let source = if setup {
                source.to_owned()
            } else {
                source.replace("<script setup", "<script")
            };
            let (raw, labels) = component_member_completion_labels(
                corsa_path.clone(),
                input!("Child.vue.txt"),
                &source,
                "val",
                route,
                false,
                &extra,
            )
            .await;
            assert!(raw.iter().any(|name| name == "__vizeForeignGlobal"));
            assert!(raw.iter().any(|name| name == "__vizeFunctionalSlots"));
            let mut actual = generated_member_labels(&labels);
            actual.sort_unstable();
            assert_eq!(
                actual,
                ["__vizeForeignGlobal", "__vizeFunctionalSlots"],
                "{route:?}, setup={setup}"
            );
        }
    }
}

#[test]
fn foreign_ambient_global_keeps_owned_module_name() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        preserve_foreign_value(
            corsa_path,
            input!("Parent.vue.txt"),
            input!("same-name-global.d.ts.txt"),
            None,
        )
        .await;
    });
}

#[test]
fn foreign_auto_import_keeps_owned_module_name() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        preserve_foreign_value(
            corsa_path,
            input!("AutoImport.vue.txt"),
            input!("foreign.d.ts.txt"),
            Some(input!("foreign.ts.txt")),
        )
        .await;
    });
}
