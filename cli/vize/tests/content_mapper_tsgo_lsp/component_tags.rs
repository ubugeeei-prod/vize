use crate::content_mapper_lsp_support::{
    contains_text_edit, file_uri, position, references, rename,
};
use corsa_lsp::{LspClient, VirtualDocument};
use lsp_types::Uri;
use serde_json::json;
use std::{path::Path, str::FromStr};

const PARENT: &str = include_str!(
    "../../../../tests/_fixtures/differential/typechecker/component-tag-navigation-14311/Parent.vue.txt"
);
const CHILD: &str = include_str!(
    "../../../../tests/_fixtures/differential/typechecker/component-tag-navigation-14311/MyCard.vue.txt"
);

pub(super) fn write_fixture(project: &Path) {
    std::fs::write(project.join("src/Parent.vue"), PARENT).unwrap();
    std::fs::write(project.join("src/MyCard.vue"), CHILD).unwrap();
}

pub(super) async fn assert_navigation(client: &LspClient, project: &Path) {
    for (name, source) in [("MyCard.vue", CHILD), ("Parent.vue", PARENT)] {
        let uri = Uri::from_str(&file_uri(&project.join("src").join(name))).unwrap();
        client
            .overlay()
            .open(VirtualDocument::new(uri, "vue", source))
            .unwrap();
    }
    let uri = file_uri(&project.join("src/Parent.vue"));
    let import = position(PARENT, PARENT.find("import MyCard").unwrap() + 7);
    let mut expected = vec![
        json!({"start":import,"end":position(PARENT,PARENT.find("import MyCard").unwrap()+13)}),
    ];
    for (at, tag) in PARENT
        .match_indices("MyCard")
        .chain(PARENT.match_indices("my-card"))
    {
        if at > PARENT.find("<template>").unwrap() {
            expected
                .push(json!({"start":position(PARENT, at), "end":position(PARENT,at+tag.len())}));
        }
    }
    let key = |range: &serde_json::Value| {
        (
            range["start"]["line"].as_u64().unwrap(),
            range["start"]["character"].as_u64().unwrap(),
        )
    };
    expected.sort_by_key(key);
    for origin in [
        import.clone(),
        position(PARENT, PARENT.find("</MyCard>").unwrap() + 2),
        position(PARENT, PARENT.find("</my-card>").unwrap() + 2),
    ] {
        let refs = references(client, &uri, &origin).await;
        let mut actual = refs
            .as_array()
            .expect("reference list")
            .iter()
            .filter(|entry| entry["uri"].as_str() == Some(uri.as_str()))
            .map(|entry| entry["range"].clone())
            .collect::<Vec<_>>();
        actual.sort_by_key(key);
        assert_eq!(
            actual, expected,
            "import and closing-tag cursors must resolve to the same six references: {origin}"
        );
    }

    let edits = rename(client, &uri, &import, "NewName").await;
    for (at, _) in PARENT.match_indices("MyCard") {
        if at == PARENT.find("import MyCard").unwrap() + 7
            || at > PARENT.find("<template>").unwrap()
        {
            assert!(
                contains_text_edit(
                    &edits,
                    &uri,
                    &position(PARENT, at),
                    &position(PARENT, at + 6),
                    "NewName"
                ),
                "{edits:#}"
            );
        }
    }
    // Case-changing write-back is unsupported by protocol v1. Keep the issue
    // open for that host capability instead of advertising unsafe edit spans.
}
