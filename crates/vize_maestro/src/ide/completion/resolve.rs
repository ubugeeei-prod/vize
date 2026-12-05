//! Lazy checker documentation without exposing backend edits to the editor.
#![expect(
    clippy::disallowed_types,
    reason = "completion resolve data round-trips std `String` values through serde_json"
)]

use serde_json::{Value, json};
use tower_lsp::lsp_types::{CompletionItem, Url};
use vize_canon::{CorsaBridge, LspCompletionItem};

use super::CompletionService;
use crate::{
    ide::{IdeContext, corsa_support},
    server::ServerState,
};

const RESOLVE_DATA: &str = "vizeCompletion";

#[cfg(test)]
mod tests;
mod visibility;

impl CompletionService {
    /// Native edits may be withheld from authored coordinates during display.
    /// Their presence still prevents a fallback snippet from taking ownership.
    pub(super) fn has_native_insertion(item: &CompletionItem) -> bool {
        item.data
            .as_ref()
            .and_then(|data| data.get(RESOLVE_DATA)?.get("item"))
            .is_some_and(|raw| {
                ["insertText", "textEdit", "additionalTextEdits"]
                    .into_iter()
                    .any(|key| raw.get(key).is_some_and(|value| !value.is_null()))
            })
    }

    /// Keep authored Vue labels and snippets while deferring native JSDoc.
    pub(super) fn attach_native_documentation(item: &mut CompletionItem, native: &CompletionItem) {
        if let Some(mut data) = native.data.clone()
            && let Some(payload) = data.get_mut(RESOLVE_DATA)
        {
            payload["label"] = json!(item.label);
            item.data = Some(data);
        }
        if native.documentation.is_some() {
            item.documentation = native.documentation.clone();
        }
    }

    pub(super) async fn request_canonical(
        ctx: &IdeContext<'_>,
        bridge: &CorsaBridge,
    ) -> Option<Vec<CompletionItem>> {
        // Sharing the diagnostic document avoids duplicate global declarations
        // and stale JSDoc from a second per-block TypeScript projection.
        let document = corsa_support::open_canonical_virtual_document(ctx, bridge).await?;
        let (line, character) =
            corsa_support::canonical_source_offset_to_position(&document, ctx.offset)?;
        let mut items =
            Self::request_resolvable(ctx, bridge, &document.request_uri, line, character).await;
        visibility::retain_authored_bindings(ctx, &document, line, character, &mut items);
        Some(items)
    }

    pub(in crate::ide) async fn request_resolvable(
        ctx: &IdeContext<'_>,
        bridge: &CorsaBridge,
        uri: &str,
        line: u32,
        character: u32,
    ) -> Vec<CompletionItem> {
        Self::request_presented(ctx, bridge, uri, line, character, |_, _| {}).await
    }

    /// [`Self::request_resolvable`] with a presentation step that sees the
    /// whole native item beside the converted one.
    pub(super) async fn request_presented(
        ctx: &IdeContext<'_>,
        bridge: &CorsaBridge,
        uri: &str,
        line: u32,
        character: u32,
        present: impl Fn(&Value, &mut CompletionItem),
    ) -> Vec<CompletionItem> {
        let revision = ctx.state.documents.get(ctx.uri).and_then(|document| {
            document
                .has_text(ctx.content.as_str())
                .then(|| document.revision())
        });
        let Some(revision) = revision else {
            return vec![];
        };
        let Ok(Some(response)) = bridge.completion_raw(uri, line, character).await else {
            return vec![];
        };
        if !is_current(ctx.state, ctx.uri, revision) {
            return vec![];
        }
        completion_items(response)
            .into_iter()
            .filter_map(|raw| {
                let item = serde_json::from_value::<LspCompletionItem>(raw.clone()).ok()?;
                let mut item = Self::convert_lsp_completion(item);
                // Legacy clients can resolve detail/documentation without the
                // later resolveSupport capability. Keep their native identity.
                if raw.get("data").is_some_and(|data| !data.is_null()) {
                    item.data = Some(json!({ RESOLVE_DATA: {
                        "uri": ctx.uri, "revision": revision, "requestUri": uri, "item": raw,
                    }}));
                }
                present(&raw, &mut item);
                Some(item)
            })
            .collect()
    }

    /// Resolve only documentation and detail. Insertion fields remain exactly
    /// as returned by completion until authored edit mapping supports them.
    pub(crate) async fn resolve(state: &ServerState, mut item: CompletionItem) -> CompletionItem {
        if crate::ide::style::resolve(&mut item) {
            return item;
        }
        let Some(data) = item.data.as_ref().and_then(|data| data.get(RESOLVE_DATA)) else {
            return item;
        };
        let Some((uri, revision, request_uri, raw)) = resolve_data(data, &item.label) else {
            return item;
        };
        if !can_resolve(state, &uri, revision) {
            return item;
        }
        let Some(bridge) = state.get_corsa_bridge().await else {
            return item;
        };
        if !can_resolve(state, &uri, revision) {
            return item;
        }
        let native_label = raw.get("label").and_then(Value::as_str).map(str::to_owned);
        let Ok(Some(resolved)) = bridge.completion_resolve(&request_uri, raw).await else {
            return item;
        };
        if !can_resolve(state, &uri, revision) {
            return item;
        }
        if let Ok(resolved) = serde_json::from_value::<LspCompletionItem>(resolved)
            && Some(resolved.label.as_str()) == native_label.as_deref()
        {
            let resolved = Self::convert_lsp_completion(resolved);
            item.detail = resolved.detail.or(item.detail);
            item.documentation = resolved.documentation.or(item.documentation);
        }
        item
    }
}

fn completion_items(response: Value) -> Vec<Value> {
    let Value::Object(mut list) = response else {
        return match response {
            Value::Array(items) => items,
            _ => vec![],
        };
    };
    let Some(Value::Array(mut items)) = list.remove("items") else {
        return vec![];
    };
    if let Some(defaults) = list.get("itemDefaults").and_then(Value::as_object) {
        for item in items.iter_mut().filter_map(Value::as_object_mut) {
            for key in ["data", "insertTextFormat"] {
                if let Some(value) = defaults.get(key) {
                    item.entry(key).or_insert_with(|| value.clone());
                }
            }
        }
    }
    items
}

fn can_resolve(state: &ServerState, uri: &Url, revision: u64) -> bool {
    state.lsp_features().completion
        && state.is_lsp_typecheck_enabled()
        && is_current(state, uri, revision)
}

fn is_current(state: &ServerState, uri: &Url, revision: u64) -> bool {
    state
        .documents
        .get(uri)
        .is_some_and(|document| document.revision() == revision)
}

fn resolve_data(data: &Value, label: &str) -> Option<(Url, u64, String, Value)> {
    let uri = Url::parse(data.get("uri")?.as_str()?).ok()?;
    let revision = data.get("revision")?.as_u64()?;
    let raw = data.get("item")?;
    let request_uri = data.get("requestUri")?.as_str()?.to_owned();
    let presented_label = data.get("label").unwrap_or(raw.get("label")?).as_str()?;
    (presented_label == label).then(|| (uri, revision, request_uri, raw.clone()))
}
