//! An open buffer reached through a symlink owns the component contract.

use super::component_contract_markdown_at_path;
use crate::{ide::IdeContext, server::ServerState};
use tower_lsp::lsp_types::Url;

const SAVED: &str = "<script setup lang=\"ts\">\ndefineProps<{ saved: string }>()\n</script>\n";
const EDITED: &str = "<script setup lang=\"ts\">\ndefineProps<{ edited: number }>()\n</script>\n";

#[test]
fn a_symlinked_open_component_supplies_its_unsaved_contract() {
    let directory = crate::test_support::tempdir().unwrap();
    let real = directory.path().join("real");
    std::fs::create_dir(&real).unwrap();
    std::fs::write(real.join("Child.vue"), SAVED).unwrap();
    std::os::unix::fs::symlink(&real, directory.path().join("alias")).unwrap();
    let parent = Url::from_file_path(directory.path().join("App.vue")).unwrap();
    let state = ServerState::new();
    state
        .documents
        .open(parent.clone(), "<template />".into(), 1, "vue".into());
    let ctx = IdeContext::new(&state, &parent, 0).unwrap();
    let contract = |ctx: &IdeContext<'_>| {
        component_contract_markdown_at_path(ctx, "Child", &real.join("Child.vue"))
    };
    let saved = contract(&ctx).unwrap();
    let alias = Url::from_file_path(directory.path().join("alias/Child.vue")).unwrap();
    state.documents.open(alias, EDITED.into(), 1, "vue".into());
    let ctx = IdeContext::new(&state, &parent, 0).unwrap();
    assert_eq!(
        [saved, contract(&ctx).unwrap()],
        [
            "```typescript\nconst Child: VueComponent &\n{\n  props: { saved: string };\n}\n```\n\nVue component: Child.vue",
            "```typescript\nconst Child: VueComponent &\n{\n  props: { edited: number };\n}\n```\n\nVue component: Child.vue",
        ]
    );
}
