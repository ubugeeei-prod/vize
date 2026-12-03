//! A loading bound is distinct from the final table of queued failure markers.
use super::super::{MAX_MODULES, NativeTypeModuleFailure, NativeTypeSnapshot, OriginalDependency};
use super::{files, options, same_rows};
use crate::script::{ScriptCompileContext, TypeSourceSnapshot};
use vize_l0::Allocator;
use vize_l1_to_l2::native_file::lower_sfc_native;

pub(super) fn wide_pending_exports_keep_all_old_marker_rows_without_more_parses() {
    let mut body = String::new();
    for index in 0..520 {
        body.push_str(&format!(
            "export type {{ Value{index} }} from './v{index}';"
        ));
    }
    body.push_str("type Root = { safe: string }");
    let (_directory, path, source) =
        files(&format!("<script setup lang='ts'>{body}</script>"), &[]);
    for index in 0..520 {
        std::fs::write(
            path.parent().unwrap().join(format!("v{index}.ts")),
            format!("export interface Value{index} {{ value: number }}"),
        )
        .unwrap();
    }
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let old = ScriptCompileContext::new(&body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    let actual = world.compatibility_world();
    assert_eq!(actual.modules.len(), 521);
    assert_eq!(actual.modules.len(), old.modules.len());
    for (identity, rows) in &old.modules {
        same_rows(actual.modules.get(identity).unwrap(), rows);
    }
    assert_eq!(scope.dependencies.borrow().len(), MAX_MODULES - 1);
    assert_eq!(
        world
            .dependencies
            .values()
            .filter(|dependency| matches!(
                &dependency.original,
                OriginalDependency::Script { facts: Ok(_), .. }
            ))
            .count(),
        MAX_MODULES - 1
    );
    assert_eq!(
        world
            .module_failures()
            .filter(|(_, error)| *error == NativeTypeModuleFailure::ModuleLimit)
            .count(),
        9
    );
    assert_eq!(
        actual
            .modules
            .values()
            .filter(|module| !module.complete)
            .count(),
        9
    );
    assert!(
        world
            .properties(&world.query(world.root_identity(), "Root").unwrap())
            .unwrap()
            .complete
    );
}
