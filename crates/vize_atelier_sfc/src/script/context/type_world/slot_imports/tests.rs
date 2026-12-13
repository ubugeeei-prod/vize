use super::super::super::{ScriptCompileContext, TypeSourceSnapshot};
use std::{fs, path::Path};

fn vue(root: &Path) {
    let package = root.join("node_modules/vue");
    fs::create_dir_all(&package).unwrap();
    fs::write(
        package.join("package.json"),
        r#"{"name":"vue","types":"index.d.ts"}"#,
    )
    .unwrap();
    fs::write(
        package.join("index.d.ts"),
        "export interface Ref<Item> { value: Item }",
    )
    .unwrap();
}

#[test]
fn generic_slots_bind_imported_vue_interfaces_only_to_the_same_root_package() {
    let project = tempfile::tempdir().unwrap();
    vue(project.path());
    fs::create_dir(project.path().join("nested")).unwrap();
    let slots = project.path().join("nested/slots.ts");
    fs::write(&slots, "import type { Ref as Reference } from 'vue'; export type Slots<Item> = { empty?: () => any } & { [K in `${keyof Item & string}-label`]?: (p: Reference<Item>) => any }").unwrap();
    let filename = project.path().join("App.vue");
    let mut context = ScriptCompileContext::new(
        "import type { Slots } from './nested/slots'; defineSlots<Slots<T>>()",
    );
    context.has_define_slots_call = true;
    let snapshot = TypeSourceSnapshot::default();
    let world = context.resolve_type_world_beyond_root(
        None,
        filename.to_str().unwrap(),
        None,
        false,
        &snapshot,
        |_| false,
    );
    let (resolved, arities) = world.resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
    assert!(resolved.complete);
    assert_eq!(arities, vec![0, 1]);
    assert_eq!(
        resolved.signatures[1].payload_type,
        "(import(\"vue\").Ref<T>)"
    );
    assert!(
        world.modules[&world.root_module]
            .direct_imports
            .contains_key("vue")
    );
    // A fresh immutable view must observe a different nested package identity.
    vue(&project.path().join("nested"));
    let other = context.resolve_type_world_beyond_root(
        None,
        filename.to_str().unwrap(),
        None,
        false,
        &TypeSourceSnapshot::default(),
        |_| false,
    );
    let resolved = other.resolve_slot_signatures("Slots<T>", "T");
    assert!(!resolved.complete);
    assert_eq!(resolved.signatures, Vec::new());
    // Recording the use-site identity must not mutate the earlier snapshot.
    assert!(world.resolve_slot_signatures("Slots<T>", "T").complete);
}

#[test]
fn settled_root_slot_contracts_do_not_resolve_a_vue_package() {
    let project = tempfile::tempdir().unwrap();
    let mut context = ScriptCompileContext::new(
        "type Slots<T> = { [K in `cell-${string}`]: (p: T) => any }; defineSlots<Slots<T>>()",
    );
    context.has_define_slots_call = true;
    let world = context.resolve_type_world_beyond_root(
        None,
        project.path().join("App.vue").to_str().unwrap(),
        None,
        false,
        &TypeSourceSnapshot::default(),
        |_| true,
    );
    assert_eq!(world.modules.len(), 1);
    assert!(world.modules[&world.root_module].direct_imports.is_empty());
    assert!(world.resolve_slot_signatures("Slots<T>", "T").complete);
}
