//! Complete public-context results captured from the unchanged original product.

use serde_json::{Value, json};
use tower_lsp::lsp_types::Url;
use vize_maestro::{ide::IdeContext, server::ServerState};

#[test]
fn every_authored_byte_preserves_original_root_match_context_packets() {
    let fixture: Value = serde_json::from_str(include_str!(
        "fixtures/root-match-context-20261205/original-context-packets.json"
    ))
    .unwrap();
    assert_eq!(
        fixture["sourceRevision"],
        "ea036b317a5cc82caec22bfc930e3ededd15fd8a"
    );
    assert_eq!(fixture["caseCount"], 54);
    assert_eq!(fixture["rowCount"], 216);
    assert_eq!(fixture["packetCount"], 12564);
    let project = tempfile::tempdir().unwrap();
    std::fs::write(
        project.path().join("vite.config.mjs"),
        "export default { vue: { experimentals: { patternedTemplate: true } } };\n",
    )
    .unwrap();
    let rows = fixture["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 216);
    let mut count = 0;
    for row in rows {
        let name = row["case"].as_str().unwrap();
        let source = fixture["cases"][name].as_str().unwrap();
        let state = ServerState::new();
        if row["enabled"] == true {
            state.load_workspace_config(project.path());
        }
        let uri = Url::from_file_path(project.path().join(vize_l0::cstr!("{name}.vue"))).unwrap();
        let blocks = row["blocks"].as_array().unwrap();
        assert_eq!(blocks.len(), source.len() + 2);
        for (offset, block_type) in blocks.iter().enumerate() {
            let context = if row["completion"] == true {
                IdeContext::testing_completion(&state, &uri, offset, source.to_owned())
            } else {
                IdeContext::testing(&state, &uri, offset, source.to_owned())
            };
            let actual = json!({"offset":context.offset,"uri":context.uri.as_str(),
                "content":context.content.as_str(),"block_type":vize_l0::cstr!("{:?}",context.block_type),
                "has_virtual_docs":context.virtual_docs.is_some()});
            let expected = json!({"offset":offset,"uri":uri.as_str(),"content":source,
                "block_type":block_type,"has_virtual_docs":false});
            assert_eq!(actual, expected, "case {name}, offset {offset}, row {row}");
            count += 1;
        }
    }
    assert_eq!(count, 12564);
}
