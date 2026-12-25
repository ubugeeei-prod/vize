//! Real-checker qualification of the registered helper-module input packet.

use super::*;
use std::path::Path;

// Existing disk files keep their original identities. Untitled controls own
// virtual support files instead, so the host and every dependency materialize
// in the same private project rather than different configured projects.
pub(super) fn write_extra_sources(
    src: &Path,
    sources: &[(&str, &str)],
    route: MemberCompletionRoute,
) {
    if !matches!(route, MemberCompletionRoute::NonFileScript) {
        for (name, content) in sources {
            fs::write(src.join(name), content).unwrap();
        }
    }
}

// The non-canonical bridge retains only explicitly opened overlays in its
// private project. Open the real owned preamble and authored support files
// beside the host so its raw origin controls exercise actual declarations.
pub(super) async fn open_non_file_controls(
    bridge: &vize_typechecker_session::CorsaBridge,
    request_path: &str,
    code: &str,
    src: &Path,
    extra_sources: &[(&str, &str)],
) {
    let uri =
        |path: &Path| vize_shared_lib::String::from(Url::from_file_path(path).unwrap().as_str());
    let mut documents = vec![
        (
            uri(Path::new(request_path)),
            vize_shared_lib::String::from(code),
        ),
        (
            uri(&src.join("owned-control.d.ts")),
            vize_shared_lib::String::from(vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS),
        ),
    ];
    documents.extend(extra_sources.iter().map(|(name, content)| {
        (
            uri(&src.join(name)),
            vize_shared_lib::String::from(*content),
        )
    }));
    bridge
        .open_virtual_documents_batch(&documents)
        .await
        .unwrap();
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
                (input!("Parent.vue.txt"), "val", vec!["__vizeForeignGlobal"]),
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
                assert!(
                    raw.iter().any(|name| name == "__vizeFunctionalSlots"),
                    "{route:?}: {cursor}: {:?}",
                    generated_member_labels(&raw)
                );
                assert!(raw.iter().any(|name| name == "__vizeForeignGlobal"));
                let mut actual = generated_member_labels(&labels);
                actual.sort_unstable();
                assert_eq!(actual, expected, "{source}");
            }
        }
    });
}
