use super::PluginDocument;

#[test]
fn model_nodes_expose_the_authored_expression_like_bind_nodes() {
    let source = r#"<script setup>const tab = ref('a')</script>
<template>
  <UTabs v-model="tab" />
  <UTabs v-model:model-value="tab" />
  <UTabs :model-value="tab" />
  <input v-model.trim="state['名前']" />
</template>"#;
    let document = PluginDocument::build(source, "Tabs.vue").unwrap();
    let nodes: Vec<_> = document
        .nodes
        .iter()
        .filter(|node| matches!(node.kind, "ui.model" | "ui.bind"))
        .collect();
    assert_eq!(nodes.len(), 4);
    assert_eq!(
        nodes
            .iter()
            .map(|node| (node.kind, node.name.as_deref(), node.value.as_deref()))
            .collect::<Vec<_>>(),
        vec![
            ("ui.model", None, Some("tab")),
            ("ui.model", Some("model-value"), Some("tab")),
            ("ui.bind", Some("model-value"), Some("tab")),
            ("ui.model", None, Some("state['名前']")),
        ]
    );
    for node in nodes {
        let packet = serde_json::to_value(node).unwrap();
        assert_eq!(packet["value"], node.value.as_deref().unwrap());
        assert!(packet.get("start").is_none());
        assert!(packet.get("end").is_none());
        let parent = &document.nodes[node.parent.unwrap() as usize];
        assert!(matches!(parent.kind, "ui.component" | "ui.element"));
        assert!(
            source[node.start as usize..node.end as usize].contains(node.value.as_deref().unwrap())
        );
    }
}
