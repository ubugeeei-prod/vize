use tower_lsp::lsp_types::{Hover, HoverContents, MarkupKind};

use super::HoverBuilder;
use crate::ide::IdeContext;
use crate::ide::completion::template::component_metadata;

mod native_signature;

pub(super) fn hover_attribute(ctx: &IdeContext<'_>) -> Option<Hover> {
    hover_attribute_documented(ctx, None)
}

pub(super) fn hover_attribute_documented(
    ctx: &IdeContext<'_>,
    native: Option<&Hover>,
) -> Option<Hover> {
    let (attr_name, component_name) =
        crate::ide::definition::helpers::get_attribute_and_component_at_offset(ctx)?;
    if !crate::ide::is_component_tag(&component_name) {
        return None;
    }

    let prop_name = crate::ide::definition::helpers::kebab_to_camel(&attr_name);
    if let Some(metadata) = component_metadata(ctx, &component_name) {
        let prop = metadata.props.iter().find(|prop| prop.name == prop_name)?;
        return Some(prop_card(&component_name, &attr_name, prop, native));
    }

    let import_path = crate::ide::definition::helpers::find_import_path(ctx, &component_name)?;
    let resolved_path = crate::ide::definition::helpers::resolve_import_path_in(ctx, &import_path)?;
    let component_uri = tower_lsp::lsp_types::Url::from_file_path(&resolved_path).ok()?;
    let component_content = ctx
        .state
        .documents
        .text(&component_uri)
        .or_else(|| std::fs::read_to_string(&resolved_path).ok())?;
    let descriptor = ctx
        .state
        .component_descriptor(&resolved_path, &component_content)?;
    let script_setup = descriptor.script_setup.as_ref()?;
    let script = script_setup.content.as_ref();
    let define_props_pos = script.find("defineProps")?;
    let after_define_props = script.get(define_props_pos..)?;
    let prop_pos =
        crate::ide::definition::helpers::find_prop_in_define_props(after_define_props, &prop_name)?;
    let signature = prop_signature_at(script, define_props_pos + prop_pos, &prop_name);

    Some(
        HoverBuilder::new()
            .title(&prop_name)
            .meta("Component prop")
            .code("typescript", &signature)
            .example("vue", &format!("<{component_name} {attr_name}=\"...\" />"))
            .docs(
                "Vue Component Props",
                "https://vuejs.org/guide/components/props.html",
            )
            .build(),
    )
}

fn prop_card(
    component_name: &str,
    attr_name: &str,
    prop: &crate::ide::completion::template::ComponentProp,
    native: Option<&Hover>,
) -> Hover {
    let type_detail = prop.type_detail.as_deref().unwrap_or("unknown");
    let required = native_signature::native_requirement(native).unwrap_or(prop.required);
    let optional = if required { "" } else { "?" };
    let signature = format!("{}{}: {}", prop.name, optional, type_detail);
    let requirement = if required { "Required" } else { "Optional" };
    let builder = HoverBuilder::new().title(&prop.name).meta("Component prop");
    let mut builder = native_signature::documented_prop_signature(builder, &signature, native)
        .section("Requirement", requirement)
        .example(
            "vue",
            &format!(
                "<{component_name} {attr_name}=\"...\" />\n<{component_name} :{attr_name}=\"value\" />"
            ),
        )
        .docs(
            "Vue Component Props",
            "https://vuejs.org/guide/components/props.html",
        );

    if let Some(default) = prop.default_value.as_deref() {
        builder = builder.section("Default", &format!("`{default}`"));
    }

    builder.build()
}

/// Only replace an empty/open generic native anchor. A concrete native answer
/// keeps its existing path and does not ask for another module definition.
#[cfg(feature = "native")]
pub(super) async fn native_attribute_hover(
    ctx: &IdeContext<'_>,
    native: Option<&Hover>,
    bridge: Option<&std::sync::Arc<vize_typechecker_session::CorsaBridge>>,
) -> Option<Hover> {
    if native.is_some_and(|hover| !native_signature::is_unknown_hover(hover)) {
        return None;
    }
    let raw = crate::ide::definition::helpers::raw_attribute_with_source_span_at_offset(ctx)?;
    if raw.raw_name.starts_with(['@', '#'])
        || raw.raw_name.starts_with("v-on:")
        || raw.raw_name.starts_with("v-slot:")
        || raw.raw_name.contains('[')
    {
        return None;
    }
    let (attr_name, component_name) =
        crate::ide::definition::helpers::get_attribute_and_component_at_offset(ctx)?;
    if !crate::ide::is_component_tag(&component_name) {
        return None;
    }
    let path = crate::ide::definition::component_import::resolve_native_component_file(
        ctx,
        &component_name,
        bridge?,
    )
    .await?;
    let metadata = crate::ide::completion::template::cached_component_metadata(ctx, &path)?;
    let prop_name = crate::ide::definition::helpers::kebab_to_camel(&attr_name);
    let prop = metadata.props.iter().find(|prop| prop.name == prop_name)?;
    Some(prop_card(&component_name, &attr_name, prop, native))
}

pub(super) fn hover_event(ctx: &IdeContext<'_>) -> Option<Hover> {
    hover_event_documented(ctx, None)
}

pub(super) fn hover_event_documented(
    ctx: &IdeContext<'_>,
    native: Option<&Hover>,
) -> Option<Hover> {
    let contract = crate::ide::definition::component_event::contract(ctx)?;
    let signature = format!("{}: {}", contract.name, contract.payload_type);

    Some(
        documented_signature(
            HoverBuilder::new()
                .title(&format!("@{}", contract.name))
                .meta("Component event"),
            &signature,
            native,
        )
        .section("Payload", &format!("`{}`", contract.payload_type))
        .example("vue", &format!("@{}=\"handler\"", contract.name))
        .docs(
            "Vue Component Events",
            "https://vuejs.org/guide/components/events.html",
        )
        .build_with_range(contract.authored_range),
    )
}

fn documented_signature(
    builder: HoverBuilder,
    signature: &str,
    native: Option<&Hover>,
) -> HoverBuilder {
    if let Some(Hover {
        contents: HoverContents::Markup(content),
        ..
    }) = native
        && content.kind == MarkupKind::Markdown
    {
        builder.description(&content.value)
    } else {
        builder.code("typescript", signature)
    }
}

fn prop_signature_at(script: &str, offset: usize, prop_name: &str) -> String {
    let Some((before, after)) = script.split_at_checked(offset) else {
        return prop_name.to_string();
    };
    let line_start = before.rfind('\n').map_or(0, |index| index + 1);
    let line_end = after
        .find('\n')
        .map_or(script.len(), |index| offset + index);
    let line = script
        .get(line_start..line_end)
        .unwrap_or_default()
        .trim()
        .trim_end_matches(',')
        .trim();
    if line.is_empty() {
        prop_name.to_string()
    } else {
        line.to_string()
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::super::HoverService;
    use crate::{ide::IdeContext, server::ServerState};
    use tower_lsp::lsp_types::{HoverContents, TextDocumentContentChangeEvent, Url};

    #[test]
    fn hover_component_prop_follows_unsaved_child_rename() {
        let dir = tempfile::tempdir().unwrap();
        let child_path = dir.path().join("Child.vue");
        let parent_path = dir.path().join("Parent.vue");
        let child = "<script setup lang='ts'>defineProps<{ label: string }>()</script>";
        let parent = "<script setup lang='ts'>import Child from './Child.vue'</script><template><Child label='old' title='new' /></template>";
        fs::write(&child_path, child).unwrap();
        fs::write(&parent_path, parent).unwrap();
        let child_uri = Url::from_file_path(&child_path).unwrap();
        let parent_uri = Url::from_file_path(&parent_path).unwrap();
        let state = ServerState::new();
        state
            .documents
            .open(parent_uri.clone(), parent.into(), 1, "vue".into());
        state
            .documents
            .open(child_uri.clone(), child.into(), 1, "vue".into());

        let hover_at = |name: &str| {
            let offset = parent.find(&format!("{name}='")).unwrap() + 1;
            let ctx = IdeContext::new(&state, &parent_uri, offset).unwrap();
            super::hover_attribute(&ctx).map(hover_markdown)
        };
        assert!(hover_at("label").unwrap().contains("Component prop"));
        assert!(hover_at("title").is_none());

        assert!(state.documents.apply_changes(
            &child_uri,
            vec![TextDocumentContentChangeEvent {
                range: None,
                range_length: None,
                text: child.replace("label", "title"),
            }],
            2,
        ));
        assert!(
            hover_at("label").is_none(),
            "removed prop must not fall back to disk"
        );
        assert!(hover_at("title").unwrap().contains("Component prop"));
    }

    #[test]
    fn hover_component_prop_uses_croquis_metadata() {
        let dir = tempfile::tempdir().unwrap();
        let child_path = dir.path().join("Child.vue");
        let parent_path = dir.path().join("Parent.vue");

        fs::write(
            &child_path,
            r#"<script setup lang="ts">
defineModel<string>({ required: true })
</script>
"#,
        )
        .unwrap();
        let source = r#"<script setup lang="ts">
import Child from './Child.vue'
</script>

<template>
  <Child model-value="draft" />
</template>
"#;
        fs::write(&parent_path, source).unwrap();

        let uri = Url::from_file_path(&parent_path).unwrap();
        let state = ServerState::new();
        state
            .documents
            .open(uri.clone(), source.to_string(), 1, "vue".to_string());
        state.update_virtual_docs(&uri, source);

        let offset = source.find("model-value").unwrap() + "model-value".len();
        let ctx = IdeContext::new(&state, &uri, offset).unwrap();
        let hover = HoverService::hover(&ctx).unwrap();
        let value = hover_markdown(hover);

        assert!(value.contains("modelValue: string"), "got {value:?}");
        assert!(value.contains("Required"), "got {value:?}");
        assert!(
            value.contains("<Child model-value=\"...\" />"),
            "got {value:?}"
        );
        assert!(value.contains("Vue Component Props"), "got {value:?}");
        assert!(value.contains("**Example**"), "got {value:?}");
        assert!(value.contains("```vue"), "got {value:?}");
    }

    fn hover_markdown(hover: tower_lsp::lsp_types::Hover) -> String {
        match hover.contents {
            HoverContents::Markup(content) => content.value,
            HoverContents::Scalar(marked) => match marked {
                tower_lsp::lsp_types::MarkedString::String(value) => value,
                tower_lsp::lsp_types::MarkedString::LanguageString(value) => value.value,
            },
            HoverContents::Array(items) => items
                .into_iter()
                .map(|item| match item {
                    tower_lsp::lsp_types::MarkedString::String(value) => value,
                    tower_lsp::lsp_types::MarkedString::LanguageString(value) => value.value,
                })
                .collect::<Vec<_>>()
                .join("\n\n"),
        }
    }
}
