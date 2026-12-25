//! Complete public wire packets, runnable unchanged on the frozen predecessor.

use std::fs;
use std::io::Write;
use std::path::Path;
use tower_lsp::lsp_types::Url;

use crate::ide::{IdeContext, completion::CompletionService};
use crate::server::ServerState;

const ORIGINAL_NAV: &str = r#"<script setup lang="ts">
definePage({ name: "home" })
router.push({ name: "" })
</script>
<route lang="json">
{ "name": "legacy" }
</route>
"#;

const ORIGINAL_ROUTER: &str = r#"import { createRouter, createWebHistory } from "vue-router";
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home" },
    { path: "/users/:userId", children: [{ path: "posts/:postId", name: "user-post" }] },
  ],
});
"#;

fn copy_project(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        if entry.file_type().unwrap().is_dir() {
            copy_project(&entry.path(), &to.join(entry.file_name()));
        } else if entry.file_name() != "expected.txt" {
            fs::copy(entry.path(), to.join(entry.file_name())).unwrap();
        }
    }
}

#[test]
fn original_router_completion_whole_wire_packets() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/_fixtures/davinci-routes");
    let expected: serde_json::Value = serde_json::from_str(include_str!(
        "../router_project/original-completion-packets.json"
    ))
    .unwrap();
    let packets = expected["packets"].as_object().unwrap();
    assert_eq!(packets.len(), 6);
    // Optional first-campaign evidence records each complete response before
    // its assertion, including adverse/partial output. Never an expected file.
    let mut output = std::env::var_os("VIZE_ROUTER_PACKET_OUT").map(|path| {
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .unwrap()
    });
    for (name, expected) in packets {
        let project = tempfile::tempdir().unwrap();
        let source = if name == "original-reported" {
            fs::create_dir_all(project.path().join("src/router")).unwrap();
            fs::write(project.path().join("src/router/index.ts"), ORIGINAL_ROUTER).unwrap();
            ORIGINAL_NAV
        } else {
            copy_project(&root.join(name), project.path());
            "<script setup lang=\"ts\">router.push({ name: \"\" })</script>"
        };
        fs::write(project.path().join("package.json"), "{}").unwrap();
        let source_root = if project.path().join("src").is_dir() {
            project.path().join("src")
        } else {
            project.path().to_path_buf()
        };
        fs::create_dir_all(source_root.join("components")).unwrap();
        let path = source_root.join("components/__NativeRouterPacket.vue");
        fs::write(&path, source).unwrap();
        let uri = Url::from_file_path(&path).unwrap();
        let state = ServerState::new();
        state.apply_lsp_initialization_options(Some(&serde_json::json!({"ecosystem":true})));
        state
            .documents
            .open(uri.clone(), source.to_string(), 1, "vue".to_string());
        state.update_virtual_docs(&uri, source);
        let offset = source.find("name: \"\"").unwrap() + "name: \"".len();
        let ctx = IdeContext::new(&state, &uri, offset).unwrap();
        let response = CompletionService::complete(&ctx).unwrap();
        let actual = serde_json::to_value(response).unwrap();
        if let Some(output) = &mut output {
            writeln!(
                output,
                "{}",
                serde_json::json!({"case":name,"response":actual})
            )
            .unwrap();
            output.sync_all().unwrap();
        }
        assert_eq!(
            actual, *expected,
            "{name}: complete public CompletionResponse"
        );
    }
}
