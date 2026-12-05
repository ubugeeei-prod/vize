//! Literal candidates and their authored edits through the real checker.

use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tower_lsp::lsp_types::{CompletionItem, CompletionResponse, CompletionTextEdit, Url};

use crate::ide::{CompletionService, IdeContext, position_to_offset};
use crate::server::ServerState;

const TSCONFIG: &str = r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true},"include":["src/**/*"]}"#;

const CHILD: &str = r#"<script setup lang="ts">
defineProps<{
  kind: 'alpha' | 'beta';
  nested?: { name: 'one' | 'two' };
  quoted?: 'a"b' | '/path/one';
  label?: string;
}>();
defineSlots<{ default(props: { mode: 'dark' | 'light' }): unknown }>();
</script>
<template><slot mode="dark" /></template>
"#;

const GENERIC: &str = r#"<script setup lang="ts" generic="T extends 'aa' | 'bb'">
defineProps<{ kind: T }>();
</script>
<template><i /></template>
"#;

const PAGE: &str = r#"<script setup lang="ts">
import Child from './Child.vue';
import Generic from './Generic.vue';
import type { Directive } from 'vue';
type Key = 'green' | 'red';
declare function t(key: Key): string;
declare function many(key: Key): string[];
declare const current: Key;
declare const some: 'alpha' | undefined;
declare const plain: string | undefined;
declare const ready: boolean;
const vTip: Directive<HTMLElement, { place: 'bottom' | 'top' }> = {};
t('gr');
</script>
<template>
  <Child :kind="''" />
  <Child kind="alpha" :nested="{ name: '' }" />
  <Child v-if="ready" :kind="some ?? ''" />
  <Child :kind='"雪 al"' />
  <Child kind="alpha" :quoted="'/pa'" />
  <Child kind="alpha" :label="'free'" />
  <Child kind="alpha" :label="some ?? 'left'" />
  <Child kind="alpha" :label="plain ?? 'neither'" />
  <Child kind="alpha" :aria-live="'aria'" :undeclared="'attr'" />
  <Generic :kind="'zz'" :undeclared="'generic'" />
  <Child kind="alpha" #default="{ mode }">{{ mode === '' }}</Child>
  <Generic :kind="  ''" />
  <p v-tip="{ place: '' }">{{ t('') }}</p>
  <p v-if="current === ''" @click="t( '')" />
  <p v-for="item in many('')" :key="item" :title="'plain ' + item" />
</template>
"#;

fn workspace() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn locked_vue() -> Option<PathBuf> {
    ["playground/node_modules/vue", "node_modules/vue"]
        .into_iter()
        .find_map(|path| workspace().join(path).canonicalize().ok())
}

struct Project {
    dir: tempfile::TempDir,
    state: ServerState,
    bridge: Arc<vize_canon::CorsaBridge>,
}

impl Project {
    async fn new(files: &[(&str, &str)]) -> Option<Self> {
        let corsa_path = crate::test_support::tsgo()?;
        let vue = locked_vue()?;
        let dir = crate::test_support::tempdir().expect("temp project");
        let modules = dir.path().join("node_modules");
        std::fs::create_dir(&modules).expect("node_modules");
        let scope = vue.parent().expect("vue scope").join("@vue");
        for (name, target) in [("vue", &vue), ("@vue", &scope)] {
            #[cfg(unix)]
            std::os::unix::fs::symlink(target, modules.join(name)).expect("link");
            #[cfg(windows)]
            std::os::windows::fs::symlink_dir(target, modules.join(name)).expect("link");
        }
        for (name, text) in files {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().expect("parent")).expect("dir");
            std::fs::write(path, text).expect("write");
        }
        let state = ServerState::new();
        state.set_workspace_root(dir.path().to_path_buf());
        let bridge = Arc::new(vize_canon::CorsaBridge::with_config(
            vize_canon::CorsaBridgeConfig {
                corsa_path: Some(corsa_path),
                working_dir: Some(dir.path().to_path_buf()),
                timeout_ms: 30_000,
                enable_profiling: true,
                ..Default::default()
            },
        ));
        bridge.spawn().await.expect("checker");
        Some(Self { dir, state, bridge })
    }

    fn open(&self, name: &str, text: &str) -> Url {
        let uri = Url::from_file_path(self.dir.path().join(name)).expect("uri");
        self.state
            .documents
            .open(uri.clone(), text.into(), 1, "vue".into());
        self.state.update_virtual_docs(&uri, text);
        uri
    }

    /// Completion requests that reached the checker so far.
    fn requests(&self) -> u64 {
        let summary = self.bridge.profiler().summary();
        let mut entries = summary.entries.iter();
        entries
            .find(|entry| entry.name == "corsa_completion")
            .map_or(0, |entry| entry.count)
    }

    async fn complete(&self, uri: &Url, offset: usize) -> Option<Vec<CompletionItem>> {
        let ctx = IdeContext::at_completion(&self.state, uri, offset).expect("context");
        match CompletionService::complete_with_corsa(&ctx, Some(self.bridge.clone())).await? {
            CompletionResponse::Array(items) => Some(items),
            CompletionResponse::List(list) => Some(list.items),
        }
    }
}

/// `needle` with the caret written as `|`.
fn caret(source: &str, needle: &str) -> usize {
    let (before, after) = needle.split_once('|').expect("caret");
    let text = [before, after].concat();
    let mut found = source.match_indices(&text).map(|hit| hit.0);
    let start = found.next().expect("needle");
    assert_eq!(found.next(), None, "unique {needle}");
    start + before.len()
}

/// `label|new text|replaced authored text` of every item, in response order.
fn rows(source: &str, items: Option<Vec<CompletionItem>>) -> Vec<String> {
    items
        .unwrap_or_default()
        .into_iter()
        .map(|item| {
            let Some(CompletionTextEdit::Edit(edit)) = item.text_edit else {
                return [item.label.as_str(), "no edit"].join("|");
            };
            let offset = |line, character| position_to_offset(source, line, character);
            let start = offset(edit.range.start.line, edit.range.start.character).expect("start");
            let end = offset(edit.range.end.line, edit.range.end.character).expect("end");
            let replaced = source.get(start..end).expect("authored range");
            [item.label.as_str(), edit.new_text.as_str(), replaced].join("|")
        })
        .collect()
}

#[test]
fn every_template_expression_position_offers_literals_with_authored_edits() {
    crate::runtime::block_on(async {
        let Some(project) = Project::new(&[
            ("tsconfig.json", TSCONFIG),
            ("src/Child.vue", CHILD),
            ("src/Generic.vue", GENERIC),
            ("src/Page.vue", PAGE),
        ])
        .await
        else {
            return;
        };
        let uri = project.open("src/Page.vue", PAGE);
        let cases: &[(&str, &[&str])] = &[
            ("t('gr|')", &["green|green|gr", "red|red|gr"]),
            ("<Child :kind=\"'|'\"", &["alpha|alpha|", "beta|beta|"]),
            ("{ name: '|' }", &["one|one|", "two|two|"]),
            ("some ?? '|'", &["alpha|alpha|", "beta|beta|"]),
            ("\"雪 al|\"", &["alpha|alpha|雪 al", "beta|beta|雪 al"]),
            (
                "'/pa|'",
                &["/path/one|/path/one|/pa", r#"a\"b|a\&quot;b|/pa"#],
            ),
            // An unconstrained string has no candidates, not identifiers.
            ("'free|'", &[]),
            ("mode === '|'", &["dark|dark|", "light|light|"]),
            (":kind=\"  '|'", &["aa|aa|", "bb|bb|"]),
            ("{ place: '|' }", &["bottom|bottom|", "top|top|"]),
            ("{{ t('|') }}", &["green|green|", "red|red|"]),
            ("current === '|'", &["green|green|", "red|red|"]),
            ("t( '|')", &["green|green|", "red|red|"]),
            ("many('|')", &["green|green|", "red|red|"]),
            ("'plain |'", &[]),
        ];
        for (needle, expected) in cases {
            let items = project.complete(&uri, caret(PAGE, needle)).await;
            if expected.is_empty() {
                assert_eq!(items, None, "{needle}");
            }
            assert_eq!(rows(PAGE, items), *expected, "{needle}");
        }
        let _ = project.bridge.shutdown().await;
    });
}

/// An unanswered literal costs what the context-free route cost: one request.
/// Only the right operand of `??` and `||` can have a second answer to ask for.
#[test]
fn an_unanswered_literal_is_asked_once() {
    crate::runtime::block_on(async {
        let Some(project) = Project::new(&[
            ("tsconfig.json", TSCONFIG),
            ("src/Child.vue", CHILD),
            ("src/Generic.vue", GENERIC),
            ("src/Page.vue", PAGE),
        ])
        .await
        else {
            return;
        };
        let uri = project.open("src/Page.vue", PAGE);
        let cases: &[(&str, u64, &[&str])] = &[
            ("'free|'", 1, &[]),
            ("'attr|'", 1, &[]),
            ("'generic|'", 1, &[]),
            ("'aria|'", 1, &[]),
            ("'plain |'", 1, &[]),
            // Answered carets keep their single request.
            ("<Child :kind=\"'|'\"", 1, &["alpha|alpha|", "beta|beta|"]),
            (":kind=\"'zz|'", 1, &["aa|aa|zz", "bb|bb|zz"]),
            ("some ?? '|'", 1, &["alpha|alpha|", "beta|beta|"]),
            ("{{ t('|') }}", 1, &["green|green|", "red|red|"]),
            ("{ place: '|' }", 1, &["bottom|bottom|", "top|top|"]),
            // A declared `string` hides the left operand, which main answered.
            ("'left|'", 2, &["alpha|alpha|left"]),
            ("'neither|'", 2, &[]),
        ];
        for (needle, requests, expected) in cases {
            let before = project.requests();
            let items = project.complete(&uri, caret(PAGE, needle)).await;
            assert_eq!(project.requests() - before, *requests, "{needle}");
            assert_eq!(rows(PAGE, items), *expected, "{needle}");
        }
        let _ = project.bridge.shutdown().await;
    });
}

#[test]
fn the_pinned_component_prop_response_is_complete() {
    const APP: &str = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp/template-string-literal-completion/App.vue.txt"
    ));
    const ROUTER_LINK: &str = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp/template-string-literal-completion/RouterLink.vue.txt"
    ));
    const EXPECTED: &str = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp/template-string-literal-completion/response.expected.json"
    ));
    crate::runtime::block_on(async {
        let Some(project) = Project::new(&[
            ("tsconfig.json", TSCONFIG),
            ("src/RouterLink.vue", ROUTER_LINK),
            ("src/App.vue", APP),
        ])
        .await
        else {
            return;
        };
        let uri = project.open("src/App.vue", APP);
        let offset = caret(APP, "{ name: '|' }");
        let items = json!(project.complete(&uri, offset).await);
        let mut expected: Value = serde_json::from_str(EXPECTED).expect("pinned response");
        let ctx = IdeContext::at_completion(&project.state, &uri, offset).expect("context");
        let document =
            crate::ide::corsa_support::open_canonical_virtual_document(&ctx, &project.bridge)
                .await
                .expect("canonical request owner");
        let projections = crate::ide::corsa_support::canonical_literal_projections(
            &document,
            &ctx.content,
            ctx.offset,
        );
        assert!(projections.fallback.is_none(), "ordinary prop literal");
        let (line, character) = projections.primary.as_ref().map_or_else(
            || {
                crate::ide::corsa_support::canonical_source_offset_to_position(&document, offset)
                    .expect("canonical caret")
            },
            |projection| projection.position(&document, offset),
        );
        let position = position_to_offset(&document.virtual_result.code, line, character)
            .expect("native caret");
        let revision = project
            .state
            .documents
            .get(&uri)
            .expect("document")
            .revision();
        let actual = items.as_array().expect("complete candidate array");
        let expected_items = expected.as_array_mut().expect("complete pinned array");
        assert_eq!(actual.len(), expected_items.len());
        for (actual, expected) in actual.iter().zip(expected_items) {
            let file_name = actual["data"]["vizeCompletion"]["item"]["data"]["fileName"]
                .as_str()
                .expect("native resolve file");
            assert_eq!(
                Url::from_file_path(file_name)
                    .expect("native file URI")
                    .as_str(),
                document.request_uri.as_str(),
                "resolve identity belongs to this canonical request"
            );
            let mut native = expected.clone();
            native["data"] = json!({
                "fileName": file_name, "name": expected["label"], "position": position,
            });
            native["textEdit"]["range"] = json!({
                "start": { "line": line, "character": character },
                "end": { "line": line, "character": character },
            });
            expected["data"] = json!({ "vizeCompletion": {
                "uri": uri, "revision": revision, "requestUri": document.request_uri,
                "item": native,
            }});
        }
        assert_eq!(items, expected);
        let _ = project.bridge.shutdown().await;
    });
}
