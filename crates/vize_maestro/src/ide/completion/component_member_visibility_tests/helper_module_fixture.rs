//! Real-checker qualification of the registered helper-module input packet.

use super::*;
use std::{borrow::Cow, path::Path};

// A plain inferred script does not bring setup's ambient preamble into scope.
// Explicit dependencies make the raw owned/foreign-global controls meaningful
// for that route too, without weakening any expected completion vector.
pub(super) fn plain_script_origin_control<'a>(
    src: &Path,
    source: &'a str,
    route: MemberCompletionRoute,
) -> Cow<'a, str> {
    if !matches!(route, MemberCompletionRoute::NonFileScript) || source.starts_with("<script setup")
    {
        return Cow::Borrowed(source);
    }
    fs::write(
        src.join("owned-control.d.ts"),
        vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
    )
    .unwrap();
    Cow::Owned(source.replacen(
        ">\n",
        ">\n/// <reference path=\"./owned-control.d.ts\" />\n/// <reference path=\"./foreign.d.ts\" />\n",
        1,
    ))
}

macro_rules! input {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/lsp/helper-module-completions-14500/",
            $name
        ))
    };
}

#[test]
fn pinned_helper_module_inputs_hide_only_owned_values() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        for route in [
            MemberCompletionRoute::Script,
            MemberCompletionRoute::NonFileScript,
        ] {
            for (source, cursor, expected) in [
                (
                    input!("Parent.vue.txt"),
                    "ordinaryV",
                    vec!["__vizeForeignGlobal"],
                ),
                (
                    input!("Shadow.vue.txt"),
                    "__vizeFunctionalSlots",
                    vec!["__vizeForeignGlobal", "__vizeFunctionalSlots"],
                ),
            ] {
                let (raw, labels) = component_member_completion_labels(
                    corsa_path.clone(),
                    input!("Child.vue.txt"),
                    source,
                    cursor,
                    route,
                    false,
                    &[("foreign.d.ts", input!("foreign.d.ts.txt"))],
                )
                .await;
                assert!(raw.iter().any(|name| name == "__vizeFunctionalSlots"));
                assert!(raw.iter().any(|name| name == "__vizeForeignGlobal"));
                let mut actual = generated_member_labels(&labels);
                actual.sort_unstable();
                assert_eq!(actual, expected, "{source}");
            }
        }
    });
}
