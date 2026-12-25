use serde_json::{Value, json};
use vize_shared_lib::{cstr, path::canonicalize_non_verbatim};

use super::mode::ProjectionMode;
use super::test_support::{
    close_project_request, exchange, frames, initialize_request, open_project_request,
    transform_request,
};

#[test]
fn inferred_project_returns_dynamic_config_identity_without_file_discovery() {
    let input = frames(&[
        initialize_request(),
        open_project_request(2, json!({ "optionsApi": true }), json!({})),
    ]);
    let responses = exchange(&input);

    assert!(
        responses[1]["result"]["configIdentity"]
            .as_str()
            .unwrap()
            .starts_with("vize-content-mapper-v1:")
    );
    assert!(responses[1]["result"].get("watchedFiles").is_none());
    assert!(responses[1]["result"].get("optionDiagnostics").is_none());
}

#[test]
fn directly_selected_nuxt_import_manifest_can_own_vue_template_ref() {
    let directory = tempfile::tempdir().unwrap();
    let generated = directory.path().join(".nuxt/imports.d.ts");
    std::fs::create_dir_all(generated.parent().unwrap()).unwrap();
    std::fs::write(
        &generated,
        r#"export {};
declare global {
  const useTemplateRef: typeof import("vue").useTemplateRef;
}
"#,
    )
    .unwrap();
    let config = directory.path().join("tsconfig.json");
    std::fs::write(&config, r#"{"files":[".nuxt/imports.d.ts"]}"#).unwrap();

    let responses = exchange(&frames(&[
        initialize_request(),
        configured_open(2, "nuxt", &config),
    ]));
    let result = &responses[1]["result"];
    let config_identity = result["configIdentity"].as_str().unwrap();
    let (identity_prefix, ambient_template_ref) = config_identity.rsplit_once(':').unwrap();
    assert_eq!(ambient_template_ref, "1");
    assert_eq!(
        identity_prefix.rsplit_once(':').unwrap().1,
        "ambient-vue-template-ref"
    );
    let watched = result["watchedFiles"].as_array().unwrap();
    let generated = canonicalize_non_verbatim(&generated);
    assert!(
        watched
            .iter()
            .any(|path| path.as_str() == generated.to_str())
    );
}

#[test]
fn rejects_open_project_before_initialize() {
    let input = frames(&[open_project_request(1, Value::Null, json!({}))]);
    let responses = exchange(&input);

    assert_eq!(responses[0]["error"]["code"], -32002);
}

#[test]
fn unknown_options_are_reported_as_option_diagnostics() {
    let source = r#"<script lang="ts">
export default { data() { return { count: 1 } } }
</script>
<template>{{ count }}</template>
"#;
    let input = frames(&[
        initialize_request(),
        open_project_request(2, json!({ "optionApi": true }), json!({})),
        transform_request(3, source),
    ]);
    let responses = exchange(&input);

    assert_eq!(
        responses[1]["result"]["optionDiagnostics"],
        json!([{
            "path": ["optionApi"],
            "messageText": "Unknown option 'optionApi'",
            "code": 2
        }])
    );
    // The unknown option degrades to defaults instead of failing the project.
    assert!(
        responses[2]["result"]["text"]
            .as_str()
            .unwrap()
            .contains("$OptionsBinding"),
        "{}",
        responses[2]
    );
}

#[test]
fn mistyped_options_are_reported_as_option_diagnostics() {
    let input = frames(&[
        initialize_request(),
        open_project_request(2, json!({ "optionsApi": "yes" }), json!({})),
    ]);
    let responses = exchange(&input);

    assert_eq!(
        responses[1]["result"]["optionDiagnostics"],
        json!([{
            "path": ["optionsApi"],
            "messageText": "Option 'optionsApi' requires a value of type boolean",
            "code": 3
        }])
    );
}

#[test]
fn non_object_options_are_reported_against_the_options_entry() {
    let input = frames(&[
        initialize_request(),
        open_project_request(2, json!(true), json!({})),
    ]);
    let responses = exchange(&input);

    assert!(responses[1].get("error").is_none());
    assert_eq!(
        responses[1]["result"]["optionDiagnostics"],
        json!([{
            "path": [],
            "messageText": "Content mapper options must be an object",
            "code": 1
        }])
    );
}

#[test]
fn transform_requires_an_opened_project_handle() {
    let input = frames(&[initialize_request(), transform_request(2, "<template />")]);
    let responses = exchange(&input);

    assert_eq!(responses[1]["error"]["code"], -32602);
    assert!(
        responses[1]["error"]["message"]
            .as_str()
            .unwrap()
            .contains("Unknown content mapper project")
    );
}

#[test]
fn close_project_releases_the_handle() {
    let input = frames(&[
        initialize_request(),
        open_project_request(2, Value::Null, json!({})),
        close_project_request(3),
        transform_request(4, "<template />"),
    ]);
    let responses = exchange(&input);

    assert!(responses[2]["result"].is_null());
    assert!(responses[2].get("error").is_none());
    assert_eq!(responses[3]["error"]["code"], -32602);
}

#[test]
fn reopening_a_handle_replaces_its_settings() {
    let source = r#"<script lang="ts">
export default { data() { return { count: 1 } } }
</script>
<template>{{ count }}</template>
"#;
    let input = frames(&[
        initialize_request(),
        open_project_request(2, json!({ "optionsApi": true }), json!({})),
        transform_request(3, source),
        open_project_request(4, json!({ "optionsApi": false }), json!({})),
        transform_request(5, source),
    ]);
    let responses = exchange(&input);

    assert!(
        responses[2]["result"]["text"]
            .as_str()
            .unwrap()
            .contains("$OptionsBinding")
    );
    assert!(
        !responses[4]["result"]["text"]
            .as_str()
            .unwrap()
            .contains("$OptionsBinding")
    );
}

const UNKNOWN_PROP_SOURCE: &str = r#"<script setup lang="ts">
import Child from './Child.vue';
</script>
<template><Child :count="1" :typo="2" /></template>"#;

fn configured_open(id: u8, handle: &str, path: &std::path::Path) -> Value {
    let mut request = open_project_request(id, Value::Null, json!({}));
    request["params"]["projectHandle"] = json!(handle);
    request["params"]["configFileName"] = json!(path);
    request
}

fn handled_transform(id: u8, handle: &str) -> Value {
    let mut request = transform_request(id, UNKNOWN_PROP_SOURCE);
    request["params"]["projectHandle"] = json!(handle);
    request
}

#[test]
fn host_selected_configs_keep_unknown_prop_checks_scoped_by_project_handle() {
    let directory = tempfile::tempdir().unwrap();
    let strict = directory.path().join("tsconfig.strict.json");
    let loose = directory.path().join("tsconfig.loose.json");
    std::fs::write(
        &strict,
        r#"{"vueCompilerOptions":{"checkUnknownProps":true}}"#,
    )
    .unwrap();
    std::fs::write(
        &loose,
        r#"{"vueCompilerOptions":{"strictTemplates":true,"checkUnknownProps":false}}"#,
    )
    .unwrap();
    let input = frames(&[
        initialize_request(),
        configured_open(2, "strict", &strict),
        configured_open(3, "loose", &loose),
        handled_transform(4, "strict"),
        handled_transform(5, "loose"),
        handled_transform(6, "strict"),
        configured_open(7, "strict", &loose),
        handled_transform(8, "strict"),
    ]);
    let responses = exchange(&input);
    let strict_code = responses[3]["result"]["text"].as_str().unwrap();
    let loose_code = responses[4]["result"]["text"].as_str().unwrap();
    let tail = |code: &str| {
        code.lines()
            .find(|line| line.contains("type $ComponentCheckTail"))
            .unwrap()
            .to_owned()
    };
    assert!(!tail(strict_code).contains("Record<string, unknown>"));
    assert!(tail(loose_code).contains("Record<string, unknown>"));
    assert_eq!(responses[3]["result"], responses[5]["result"]);
    assert_eq!(responses[4]["result"], responses[7]["result"]);
    assert_ne!(
        responses[1]["result"]["configIdentity"],
        responses[2]["result"]["configIdentity"]
    );
}

#[test]
fn reopening_after_inherited_config_change_replaces_the_transform_snapshot() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("tsconfig.json");
    let base = directory.path().join("base.json");
    std::fs::write(&path, r#"{"extends":"./base.json"}"#).unwrap();
    std::fs::write(
        &base,
        r#"{"vueCompilerOptions":{"checkUnknownProps":true}}"#,
    )
    .unwrap();
    let first = exchange(&frames(&[
        initialize_request(),
        configured_open(2, "p1", &path),
        handled_transform(3, "p1"),
    ]));
    std::fs::write(
        &base,
        r#"{"vueCompilerOptions":{"checkUnknownProps":false}}"#,
    )
    .unwrap();
    let second = exchange(&frames(&[
        initialize_request(),
        configured_open(2, "p1", &path),
        handled_transform(3, "p1"),
    ]));
    assert_ne!(
        first[1]["result"]["configIdentity"],
        second[1]["result"]["configIdentity"]
    );
    assert_ne!(first[2]["result"]["text"], second[2]["result"]["text"]);
    assert_eq!(
        first[1]["result"]["watchedFiles"],
        second[1]["result"]["watchedFiles"]
    );
}

#[test]
fn malformed_inherited_config_does_not_open_a_default_settings_project() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("tsconfig.json");
    std::fs::write(&path, r#"{"extends":"./base.json"}"#).unwrap();
    std::fs::write(directory.path().join("base.json"), "{ bad JSON").unwrap();
    let good = directory.path().join("good.json");
    std::fs::write(&good, "{}").unwrap();
    let responses = exchange(&frames(&[
        initialize_request(),
        configured_open(2, "p1", &good),
        handled_transform(3, "p1"),
        configured_open(4, "p1", &path),
        handled_transform(5, "p1"),
    ]));
    assert!(responses[2]["result"]["text"].is_string());
    assert_eq!(responses[3]["error"]["code"], -32603);
    assert!(
        responses[3]["error"]["message"]
            .as_str()
            .unwrap()
            .contains("base.json")
    );
    assert_eq!(responses[4]["error"]["code"], -32602);
}

const NAVIGATED_SOURCE: &str = r#"<script setup lang="ts">
import { ref } from 'vue'
import Child from './Child.vue'
const count = ref(1)
function onChange() {}
</script>
<template>
  <Child :count="count" @change="onChange"><template #footer>{{ count }}</template></Child>
</template>
"#;

/// Editor and check counts of each navigation marker. A slot reference also
/// rejects a missing slot name, so the check projection keeps it.
const NAVIGATION_MARKERS: [(&str, usize, usize); 5] = [
    ("__vize_template_use", 2, 0),
    ("Component template navigation references", 1, 0),
    ("__vize_props_nav_", 2, 0),
    ("__vize_events_nav_", 2, 0),
    ("__vize_slots_nav_", 2, 2),
];

/// The open reply's identity, the transform's text and its span tuple widths
/// for one openProject.
fn open_and_transform(
    request: Value,
) -> (vize_shared_lib::String, vize_shared_lib::String, Vec<usize>) {
    let responses = exchange(&frames(&[
        initialize_request(),
        request,
        transform_request(3, NAVIGATED_SOURCE),
    ]));
    let field = |value: &Value| vize_shared_lib::String::from(value.as_str().unwrap());
    let mut widths: Vec<usize> = responses[2]["result"]["mappings"]
        .as_array()
        .unwrap()
        .iter()
        .map(|span| span.as_array().unwrap().len())
        .collect();
    widths.sort_unstable();
    widths.dedup();
    (
        field(&responses[1]["result"]["configIdentity"]),
        field(&responses[2]["result"]["text"]),
        widths,
    )
}

#[test]
fn command_line_hosts_get_the_check_projection_under_its_own_identity() {
    let directory = tempfile::tempdir().unwrap();
    let config = directory.path().join("tsconfig.json");
    std::fs::write(&config, "{}").unwrap();
    // What TypeScript 7.1's language server sends for this project.
    let editor_options = json!({
        "configFilePath": config,
        "runExternalCode": true,
        "strict": true
    });
    let mut editor = configured_open(2, "p1", &config);
    editor["params"]["compilerOptions"] = editor_options.clone();
    let (editor_identity, editor_text, editor_widths) = open_and_transform(editor);
    // The editor reads span features; a command-line check maps by geometry.
    assert_eq!(editor_widths, [5, 6]);

    for cli_flag in [
        json!({ "project": config }),
        json!({ "project": directory.path() }),
        json!({ "watch": true }),
        json!({ "build": true }),
        json!({ "project": config, "noEmit": true }),
    ] {
        let mut options = editor_options.clone();
        options
            .as_object_mut()
            .unwrap()
            .extend(cli_flag.as_object().unwrap().clone());
        let mut check = configured_open(2, "p1", &config);
        check["params"]["compilerOptions"] = options;
        let (check_identity, check_text, check_widths) = open_and_transform(check);
        assert_eq!(check_widths, [5], "{cli_flag}");
        // Only a host that emits nothing gets generated trivia collapsed.
        let no_emit = cli_flag.get("noEmit").is_some();
        // Only the note that closes the user's setup code marks a section and stays.
        let notes = check_text.matches("// @vize-map: ").count();
        assert_eq!(notes <= 1, no_emit, "{cli_flag}: {check_text}");
        assert_eq!(
            check_identity,
            cstr!("{editor_identity}:check"),
            "{cli_flag}"
        );
        for (marker, _, check) in NAVIGATION_MARKERS {
            assert_eq!(
                check_text.matches(marker).count(),
                check,
                "{cli_flag} {marker}: {check_text}"
            );
        }
    }
    for (marker, editor, _) in NAVIGATION_MARKERS {
        assert_eq!(
            editor_text.matches(marker).count(),
            editor,
            "{marker}: {editor_text}"
        );
    }
}

#[test]
fn tsconfig_options_the_editor_host_forwards_keep_the_editor_projection() {
    let directory = tempfile::tempdir().unwrap();
    let config = directory.path().join("tsconfig.json");
    std::fs::write(&config, "{}").unwrap();
    let mut plain = configured_open(2, "p1", &config);
    plain["params"]["compilerOptions"] = json!({ "configFilePath": config });
    let (plain_identity, plain_text, _) = open_and_transform(plain);
    // TypeScript 7.1's language server forwards these from a tsconfig; only
    // `watch`, `listFilesOnly`, `showConfig`, `help` and `locale` are refused.
    let mut forwarded = configured_open(2, "p1", &config);
    forwarded["params"]["compilerOptions"] = json!({
        "configFilePath": config,
        "project": directory.path().join("x"),
        "checkers": 2,
        "listFiles": true,
        "extendedDiagnostics": true,
        "pretty": false,
        "runExternalCode": true
    });
    let (forwarded_identity, forwarded_text, _) = open_and_transform(forwarded);
    assert_eq!(forwarded_identity, plain_identity);
    assert_eq!(forwarded_text, plain_text);
}

#[test]
fn an_explicit_mode_overrides_detection() {
    let project = json!({ "project": "/project/tsconfig.json" });
    for (explicit, options, expected) in [
        (
            Some(ProjectionMode::Editor),
            &project,
            ProjectionMode::Editor,
        ),
        (
            Some(ProjectionMode::Check),
            &json!({}),
            ProjectionMode::Check,
        ),
        (None, &project, ProjectionMode::Check),
        (None, &json!({}), ProjectionMode::Editor),
    ] {
        assert_eq!(
            ProjectionMode::resolve(explicit, "/project/tsconfig.json", options),
            expected,
            "{explicit:?} {options}"
        );
    }
    // An inferred project has no config for `-p` to name.
    assert_eq!(
        ProjectionMode::resolve(None, "", &project),
        ProjectionMode::Editor
    );
    assert_eq!(
        ["check", "editor", "Check", "", "diagnostics"].map(ProjectionMode::parse),
        [
            Some(ProjectionMode::Check),
            Some(ProjectionMode::Editor),
            None,
            None,
            None
        ]
    );
}
