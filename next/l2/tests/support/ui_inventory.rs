//! New UI sources join every semantic comparison without changing the older inventories.
use std::path::{Path, PathBuf};

/// Exact additions from the new-component commits; later sources remain pinned normally.
const NEW_UI: &[&str] = &[
    "ui/core/src/components/chat/chat-composer.vue",
    "ui/core/src/components/chat/chat-message.vue",
    "ui/core/src/components/chat/chat.vue",
    "ui/core/src/components/chat/examples/basic.vue",
    "ui/core/src/components/chat/stories/chat.art.vue",
    "ui/core/src/components/color-wheel/color-wheel.vue",
    "ui/core/src/components/color-wheel/examples/basic.vue",
    "ui/core/src/components/color-wheel/stories/color-wheel.art.vue",
    "ui/core/src/components/descriptions/descriptions-item.vue",
    "ui/core/src/components/descriptions/descriptions.vue",
    "ui/core/src/components/descriptions/examples/basic.vue",
    "ui/core/src/components/descriptions/stories/descriptions.art.vue",
    "ui/core/src/components/diff-view/diff-view.vue",
    "ui/core/src/components/diff-view/examples/basic.vue",
    "ui/core/src/components/diff-view/stories/diff-view.art.vue",
    "ui/core/src/components/input-group/examples/basic.vue",
    "ui/core/src/components/input-group/input-group-addon.vue",
    "ui/core/src/components/input-group/input-group-button.vue",
    "ui/core/src/components/input-group/input-group-input.vue",
    "ui/core/src/components/input-group/input-group-textarea.vue",
    "ui/core/src/components/input-group/input-group.vue",
    "ui/core/src/components/input-group/stories/input-group.art.vue",
    "ui/core/src/components/result/examples/basic.vue",
    "ui/core/src/components/result/result.vue",
    "ui/core/src/components/result/stories/result.art.vue",
    "ui/core/src/components/segmented/examples/basic.vue",
    "ui/core/src/components/segmented/segmented-item.vue",
    "ui/core/src/components/segmented/segmented.vue",
    "ui/core/src/components/segmented/stories/segmented.art.vue",
    "ui/core/src/components/statistic/examples/basic.vue",
    "ui/core/src/components/statistic/statistic.vue",
    "ui/core/src/components/statistic/stories/statistic.art.vue",
    "ui/core/src/components/watermark/examples/basic.vue",
    "ui/core/src/components/watermark/stories/watermark.art.vue",
    "ui/core/src/components/watermark/watermark.vue",
];

pub enum Inventory {
    Pinned,
    NewUi,
    Hydrated,
}

pub fn inventory(relative: &Path) -> Inventory {
    if NEW_UI.iter().any(|path| relative == Path::new(path)) {
        Inventory::NewUi
    } else if relative.starts_with("tests/_fixtures/_git") {
        // Hydrated checkouts vary by lane, but still join all mismatch checks.
        Inventory::Hydrated
    } else {
        Inventory::Pinned
    }
}

pub fn assert_new_ui_present(root: &Path, files: &[PathBuf]) {
    let mut expected: Vec<_> = NEW_UI.iter().map(|path| root.join(path)).collect();
    let mut actual: Vec<_> = files
        .iter()
        .filter(|path| matches!(path.strip_prefix(root).map(inventory), Ok(Inventory::NewUi)))
        .cloned()
        .collect();
    expected.sort();
    actual.sort();
    assert_eq!(
        actual, expected,
        "new UI corpus must match its exact inventory"
    );
}
