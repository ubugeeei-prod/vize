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
    // Construct both identities before resolving: the compatibility package
    // resolver holds its batch view independently of a TypeSourceSnapshot.
    let separate = tempfile::tempdir().unwrap();
    vue(separate.path());
    vue(&separate.path().join("nested"));
    fs::write(
        separate.path().join("nested/slots.ts"),
        fs::read_to_string(&slots).unwrap(),
    )
    .unwrap();
    let other = context.resolve_type_world_beyond_root(
        None,
        separate.path().join("App.vue").to_str().unwrap(),
        None,
        false,
        &TypeSourceSnapshot::default(),
        |_| false,
    );
    let resolved = other.resolve_slot_signatures("Slots<T>", "T");
    assert!(!resolved.complete);
    assert_eq!(resolved.signatures, Vec::new());
    // A world for another project must not mutate the earlier snapshot.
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

#[test]
fn the_installed_vue_ref_export_retains_its_real_declaration_identity() {
    let package = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../npm/cli/node_modules/vue");
    if !package.join("package.json").is_file() {
        eprintln!("installed Vue package is absent; actual mapper host tests remain required");
        return;
    }
    let project = tempfile::tempdir().unwrap();
    fs::create_dir(project.path().join("node_modules")).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(
        package.canonicalize().unwrap(),
        project.path().join("node_modules/vue"),
    )
    .unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(
        package.canonicalize().unwrap(),
        project.path().join("node_modules/vue"),
    )
    .unwrap();
    fs::write(project.path().join("types.ts"), "import type { Ref } from 'vue'; export type Slots<T> = { empty?: () => any } & { [K in `${keyof T & string}-label`]?: (p: Ref<T>) => any }").unwrap();
    let mut context =
        ScriptCompileContext::new("import type { Slots } from './types'; defineSlots<Slots<T>>()");
    context.has_define_slots_call = true;
    let world = context.resolve_type_world_beyond_root(
        None,
        project.path().join("List.vue").to_str().unwrap(),
        None,
        false,
        &TypeSourceSnapshot::default(),
        |_| false,
    );
    let slots = world.resolve(&world.root_module, "Slots");
    let payload = if let vize_croquis::types::TypeLookup::Found(id) = &slots {
        Some(world.resolve(&id.module, "Ref"))
    } else {
        None
    };
    let root_vue = world.modules[&world.root_module].direct_imports.get("vue");
    let resolved = world.resolve_slot_signatures("Slots<T>", "T");
    assert!(
        resolved.complete,
        "modules={}, slots={slots:?}, payload={payload:?}, root_vue={root_vue:?}, resolved={resolved:?}",
        world.modules.len()
    );
}

fn table_package(dir: &Path) {
    let package = dir.join("node_modules/@tanstack/table-core");
    fs::create_dir_all(&package).unwrap();
    fs::write(
        package.join("package.json"),
        r#"{"name":"@tanstack/table-core","types":"index.d.ts"}"#,
    )
    .unwrap();
    fs::write(package.join("index.d.ts"), "export * from './cell'").unwrap();
    fs::write(
        package.join("cell.d.ts"),
        "export interface CellContext<T, V> { row: { original: T }; getValue(): V }",
    )
    .unwrap();
}

#[test]
fn mapped_slots_keep_a_reexported_package_interface_with_its_type_arguments() {
    for separate in [false, true] {
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        let nested = root.join("nested");
        fs::create_dir(&nested).unwrap();
        fs::write(
            nested.join("slots.ts"),
            r#"import type { CellContext as Cell } from '@tanstack/table-core'
export type Slots<Item> = { empty?: () => any } & {
  [K in `${keyof Item & string}-label`]?: (p: Cell<Item, unknown>) => any
}"#,
        )
        .unwrap();
        table_package(root);
        if separate {
            table_package(&nested);
        }
        let mut context = ScriptCompileContext::new(
            "import type { Slots } from './nested/slots'; defineSlots<Slots<T>>()",
        );
        context.has_define_slots_call = true;
        let world = context.resolve_type_world_beyond_root(
            None,
            root.join("List.vue").to_str().unwrap(),
            None,
            false,
            &TypeSourceSnapshot::default(),
            |_| false,
        );
        let (resolved, arities) =
            world.resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
        if !separate {
            assert!(resolved.complete);
            assert_eq!(arities, vec![0, 1]);
            assert_eq!(
                resolved.signatures[1].payload_type,
                r#"(import("@tanstack/table-core").CellContext<T, unknown>)"#
            );
        } else {
            assert!(!resolved.complete);
            assert!(arities.is_empty());
        }
    }
}

#[test]
fn relative_slot_interfaces_require_the_same_declaration_at_the_root() {
    for nested in [false, true] {
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        let owner = if nested {
            root.join("nested")
        } else {
            root.to_owned()
        };
        fs::create_dir_all(&owner).unwrap();
        let group = "export interface Group<T> { rows: T[] }";
        fs::write(root.join("group.ts"), group).unwrap();
        if nested {
            fs::write(owner.join("group.ts"), group).unwrap();
        }
        fs::write(
            owner.join("slots.ts"),
            r#"import type { Group } from './group'
export type Slots<T> = { label?: (p: Group<T>) => any }"#,
        )
        .unwrap();
        let import = if nested { "./nested/slots" } else { "./slots" };
        let script = vize_carton::cstr!(
            "import type {{ Group }} from './group'; import type {{ Slots }} from '{import}'; defineSlots<Slots<T>>()"
        );
        let mut context = ScriptCompileContext::new(&script);
        context.has_define_slots_call = true;
        let world = context.resolve_type_world_beyond_root(
            None,
            root.join("List.vue").to_str().unwrap(),
            None,
            false,
            &TypeSourceSnapshot::default(),
            |_| false,
        );
        let result = world.resolve_slot_signatures("Slots<T>", "T");
        assert_eq!(result.complete, !nested);
        if !nested {
            assert_eq!(
                result.signatures[0].payload_type,
                r#"(import("./group").Group<T>)"#
            );
        }
    }
}
