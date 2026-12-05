//! Complete resolve expectations from independent native bytes and known context.

use serde_json::{Value, json};
use tower_lsp::lsp_types::Url;

use super::Project;
use crate::ide::{IdeContext, corsa_support, position_to_offset};

const ISSUED: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/template-string-literal-completion/native-issued.expected.json"
));

struct Context<'a> {
    uri: &'a Url,
    revision: u64,
    request_uri: &'a str,
    native_path: String,
    position: Value,
    utf16_offset: usize,
}

pub(super) async fn expected(
    project: &Project,
    uri: &Url,
    offset: usize,
    previous: Value,
) -> Value {
    let ctx = IdeContext::at_completion(&project.state, uri, offset).expect("context");
    let document = corsa_support::open_canonical_virtual_document(&ctx, &project.bridge)
        .await
        .expect("canonical document");
    let projections = corsa_support::canonical_literal_projections(&document, &ctx.content, offset);
    let (line, character) = projections
        .primary
        .expect("literal projection")
        .position(&document, offset);
    let generated = &document.virtual_result.code;
    let generated_offset = position_to_offset(generated, line, character).expect("generated caret");
    let revision = project
        .state
        .documents
        .get(uri)
        .expect("document")
        .revision();
    let native_path = Url::parse(&document.request_uri)
        .expect("native URI")
        .to_file_path()
        .expect("native file")
        .to_string_lossy()
        .replace('\\', "/");
    let context = Context {
        uri,
        revision,
        request_uri: &document.request_uri,
        native_path,
        position: json!({"line": line, "character": character}),
        utf16_offset: generated
            .get(..generated_offset)
            .expect("generated UTF-8 caret boundary")
            .encode_utf16()
            .count(),
    };
    let issued: Value = serde_json::from_str(ISSUED).expect("independent native packet");
    wrap(&previous, &issued, &context).expect("closed native response and context")
}

fn wrap(previous: &Value, issued: &Value, ctx: &Context<'_>) -> Result<Value, &'static str> {
    if issued["schema"] != "vize.literal-completion.native-issued.v1"
        || issued["request"]["params"]["position"] != ctx.position
        || issued["nativeUtf16Offset"] != json!(ctx.utf16_offset)
    {
        return Err("pinned native context changed");
    }
    let previous = previous.as_array().ok_or("previous items")?;
    let native = issued["items"].as_array().ok_or("native items")?;
    if previous.len() != 2 || native.len() != previous.len() {
        return Err("complete two-item packet required");
    }
    previous
        .iter()
        .zip(native)
        .zip(["/", "/about"])
        .map(|((previous, native), label)| {
            validate_item(previous, native, label, ctx)?;
            let mut raw = native.clone();
            raw["data"]["fileName"] = json!(ctx.native_path);
            let mut expected = previous.clone();
            expected["data"] = json!({"vizeCompletion": {
                "uri": ctx.uri, "revision": ctx.revision,
                "requestUri": ctx.request_uri, "item": raw,
            }});
            Ok(expected)
        })
        .collect::<Result<Vec<_>, _>>()
        .map(Value::Array)
}

fn validate_item(
    previous: &Value,
    native: &Value,
    label: &str,
    ctx: &Context<'_>,
) -> Result<(), &'static str> {
    if !previous.is_object()
        || previous.get("data").is_some()
        || previous["label"] != label
        || native["label"] != label
        || native["data"]["name"] != label
        || native["data"]["fileName"] != "{{NATIVE_PATH}}"
        || native["data"]["position"] != json!(ctx.utf16_offset)
        || native["textEdit"]["newText"] != label
        || native["textEdit"]["range"]["start"] != ctx.position
        || native["textEdit"]["range"]["end"] != ctx.position
    {
        return Err("native item identity changed");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_context(run: impl FnOnce(&Context<'_>, Value, Value)) {
        let uri = Url::parse("file:///workspace/App.vue").unwrap();
        let context = Context {
            uri: &uri,
            revision: 7,
            request_uri: "file:///private/native%20space/App.vue.ts",
            native_path: "/private/native space/App.vue.ts".into(),
            position: json!({"line": 134, "character": 19}),
            utf16_offset: 14656,
        };
        let previous = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/lsp/template-string-literal-completion/response.expected.json"
        )))
        .unwrap();
        run(&context, previous, serde_json::from_str(ISSUED).unwrap());
    }

    #[test]
    fn complete_native_items_keep_unknown_opaque_fields_and_authored_fields() {
        with_context(|context, previous, mut issued| {
            issued["items"][0]["futureNativeField"] = json!({"unknown": [null, 2]});
            issued["items"][0]["data"]["futureOpaque"] = json!(["keep", {"all": true}]);
            let expected = wrap(&previous, &issued, context).unwrap();
            for index in 0..2 {
                let mut original = expected[index].clone();
                original.as_object_mut().unwrap().remove("data");
                assert_eq!(original, previous[index]);
                let mut native = issued["items"][index].clone();
                native["data"]["fileName"] = json!(context.native_path);
                assert_eq!(
                    expected[index]["data"],
                    json!({"vizeCompletion": {
                        "uri": context.uri, "revision": 7, "requestUri": context.request_uri,
                        "item": native,
                    }})
                );
            }
        });
    }

    #[test]
    fn incomplete_reordered_foreign_or_changed_native_contexts_refuse() {
        with_context(|context, previous, issued| {
            let mut changes = Vec::new();
            let mut packet = issued.clone();
            packet["items"].as_array_mut().unwrap().pop();
            changes.push(packet);
            let mut packet = issued.clone();
            packet["items"].as_array_mut().unwrap().reverse();
            changes.push(packet);
            for (pointer, value) in [
                ("/items/0/data/fileName", json!("/foreign/App.vue.ts")),
                ("/items/0/data", Value::Null),
                ("/items/0/data/name", json!("foreign")),
                ("/items/0/data/position", json!(14657)),
                ("/request/params/position/character", json!(20)),
            ] {
                let mut packet = issued.clone();
                *packet.pointer_mut(pointer).unwrap() = value;
                changes.push(packet);
            }
            for packet in changes {
                assert!(wrap(&previous, &packet, context).is_err());
            }
            let mut already_wrapped = previous;
            already_wrapped[0]["data"] = json!({"unissued": true});
            assert!(wrap(&already_wrapped, &issued, context).is_err());
        });
    }
}
