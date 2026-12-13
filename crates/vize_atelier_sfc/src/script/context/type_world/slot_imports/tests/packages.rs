use super::*;

fn package(root: &Path) {
    let package = root.join("node_modules/@tanstack/table-core");
    fs::create_dir_all(&package).unwrap();
    fs::write(
        package.join("package.json"),
        r#"{"name":"@tanstack/table-core","types":"index.d.ts"}"#,
    )
    .unwrap();
    fs::write(
        package.join("index.d.ts"),
        "export type { CellContext } from './cell'",
    )
    .unwrap();
    fs::write(
        package.join("cell.d.ts"),
        "export interface CellContext<Item, Value> { row: { original: Item }; getValue(): Value }",
    )
    .unwrap();
}

#[test]
fn package_slot_payload_uses_the_same_root_entry_and_declines_a_nested_copy() {
    for different in [false, true] {
        let project = tempfile::tempdir().unwrap();
        package(project.path());
        fs::create_dir(project.path().join("nested")).unwrap();
        if different {
            package(&project.path().join("nested"));
        }
        fs::write(project.path().join("nested/slots.ts"), "import type { CellContext } from '@tanstack/table-core'; export type Slots<Item> = { empty?: () => any } & { [K in `${keyof Item & string}-label`]?: (p: CellContext<Item, unknown>) => any }").unwrap();
        let mut context = ScriptCompileContext::new(
            "import type { Slots } from './nested/slots'; defineSlots<Slots<T>>()",
        );
        context.has_define_slots_call = true;
        let world = context.resolve_type_world_beyond_root(
            None,
            project.path().join("App.vue").to_str().unwrap(),
            None,
            false,
            &TypeSourceSnapshot::default(),
            |_| false,
        );
        let (resolved, arities) =
            world.resolve_slot_signatures_with_parameter_counts("Slots<T>", "T");
        assert_eq!(resolved.complete, !different);
        if different {
            assert!(resolved.signatures.is_empty());
            assert!(arities.is_empty());
        } else {
            assert_eq!(arities, vec![0, 1]);
            assert_eq!(
                resolved.signatures[1].payload_type,
                "(import(\"@tanstack/table-core\").CellContext<T, unknown>)"
            );
        }
    }
}
