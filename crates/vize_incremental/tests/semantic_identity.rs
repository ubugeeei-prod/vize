//! Native page keys retain roles; the public raw transport facade stays version4.

use vize_incremental::{
    StageConfig, artifact,
    snapshot::{SnapshotTree, Stages, cancel::CancelToken},
};
use vize_l0::key::schema;

const BASE: &str = "<template>\n<component :is=\"Chosen\"/>\n<div>tail</div>\n</template>";

#[test]
fn actual_resident_query_uses_the_same_semantic_recipe_as_native_clean_lowering() {
    let config = StageConfig::default();
    let db = vize_incremental::ResidentDatabase::new(config);
    let file = db.open("callee.vue", BASE);
    assert_eq!(
        db.file_artifacts(file),
        artifact::compute_semantic_file_artifacts(BASE, config)
    );
    assert_ne!(
        db.file_artifacts(file),
        artifact::compute_file_artifacts(BASE, config)
    );
}

#[test]
fn native_snapshot_and_clean_construction_use_semantic_keys_without_changing_wire() {
    let config = StageConfig::default();
    let native = artifact::compute_semantic_file_artifacts(BASE, config);
    let legacy = artifact::compute_file_artifacts(BASE, config);
    assert_eq!(native.len(), legacy.len());
    for (native, legacy) in native.iter().zip(&legacy) {
        if let (Some(native), Some(legacy)) = (&native.page, &legacy.page) {
            assert_eq!(native.folio, legacy.folio);
            assert_eq!(native.key.schema_version(), schema::L2_SEMANTIC_PAGE);
            assert_eq!(legacy.key.schema_version(), schema::L2_PAGE);
            assert_ne!(native.key, legacy.key);
        }
    }
    let (tree, _) = SnapshotTree::update_semantic(None, BASE, config, CancelToken::root()).unwrap();
    assert_eq!(tree.artifacts(), native);
    let (raw, _) =
        SnapshotTree::update(None, BASE, config, &Stages::DEFAULT, CancelToken::root()).unwrap();
    assert_eq!(raw.artifacts(), legacy);
}

#[test]
fn native_adoption_moves_real_framework_roles_and_matches_fresh_native_lowering() {
    let config = StageConfig::default();
    let (original, _) =
        SnapshotTree::update_semantic(None, BASE, config, CancelToken::root()).unwrap();
    let before = original.artifacts();
    let moved = BASE.replacen("<component", "<p>new</p>\n<component", 1);
    let (adopted, stats) =
        SnapshotTree::update_semantic(Some(&original), &moved, config, CancelToken::root())
            .unwrap();
    assert_eq!(stats.regions.adopted, 2);
    assert_eq!(stats.regions.computed, 1);
    assert_eq!(
        adopted.artifacts(),
        artifact::compute_semantic_file_artifacts(&moved, config)
    );
    assert_eq!(original.artifacts(), before);
}

#[test]
fn explicit_key_protocol_switch_never_adopts_captures_from_the_other_protocol() {
    let config = StageConfig::default();
    let (raw, _) =
        SnapshotTree::update(None, BASE, config, &Stages::DEFAULT, CancelToken::root()).unwrap();
    let (native, stats) =
        SnapshotTree::update_semantic(Some(&raw), BASE, config, CancelToken::root()).unwrap();
    assert_eq!(stats.blocks.adopted, 0);
    assert_eq!(stats.regions.adopted, 0);
    assert_eq!(
        native.artifacts(),
        artifact::compute_semantic_file_artifacts(BASE, config)
    );
    let (again, stats) = SnapshotTree::update(
        Some(&native),
        BASE,
        config,
        &Stages::DEFAULT,
        CancelToken::root(),
    )
    .unwrap();
    assert_eq!(stats.blocks.adopted, 0);
    assert_eq!(stats.regions.adopted, 0);
    assert_eq!(
        again.artifacts(),
        artifact::compute_file_artifacts(BASE, config)
    );
}
