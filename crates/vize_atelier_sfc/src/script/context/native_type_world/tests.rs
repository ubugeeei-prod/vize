use super::super::{ScriptCompileContext, TypeSourceSnapshot};
use super::{
    NativeTypeModuleFailure, NativeTypeQueryError, NativeTypeSnapshot, NativeTypeWorldError,
};
use std::{path::PathBuf, rc::Rc, sync::Arc};
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
};
use vize_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_l1_to_l2::native_file::lower_sfc_native;
use vize_l2::analysis::type_world::{TypeLookup, TypeModule, UnknownTypeReason};

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
fn files(source: &str, dependencies: &[(&str, &str)]) -> (tempfile::TempDir, PathBuf, Arc<str>) {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("Root.vue");
    std::fs::write(&path, source).unwrap();
    for (name, text) in dependencies {
        let path = directory.path().join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    (directory, path, Arc::from(source))
}
fn same_rows(actual: &TypeModule, expected: &TypeModule) {
    assert_eq!(actual.declarations, expected.declarations);
    assert_eq!(
        actual.unsupported_declarations,
        expected.unsupported_declarations
    );
    assert_eq!(actual.unsupported_contracts, expected.unsupported_contracts);
    assert_eq!(actual.imports, expected.imports);
    assert_eq!(actual.exports, expected.exports);
    assert_eq!(actual.star_exports, expected.star_exports);
    assert_eq!(actual.direct_imports, expected.direct_imports);
    assert_eq!(actual.complete, expected.complete);
}

#[test]
fn retained_snapshot_queries_match_complete_old_world_rows_properties_and_events() {
    let body = "import type { Props } from './public'; type Root = Props & { local?: boolean }; type Events = import('./events').Events; const state = ref([]);";
    let text = format!("<!--🧪-->\r\n<script setup lang='ts'>{body}</script>");
    let (_directory, path, source) = files(
        &text,
        &[
            ("public.ts", "export { Props } from './actual'"),
            (
                "actual.ts",
                "export interface Props { title: string; count?: number }",
            ),
            (
                "events.ts",
                "export type Events = { save: [id: number]; 'update:title': [title: string] }",
            ),
        ],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    assert!(original.admitted().is_none());
    let world = scope.observe(&captured, &original).unwrap();
    assert!(core::ptr::eq(world.original(), &original));
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    let actual = world.compatibility_world();
    assert_eq!(actual.root_module, old.root_module);
    assert_eq!(actual.modules.len(), old.modules.len());
    for (identity, rows) in &old.modules {
        same_rows(actual.modules.get(identity).unwrap(), rows);
    }
    let props = world
        .properties(&world.query(world.root_identity(), "Root").unwrap())
        .unwrap();
    let events = world
        .events(&world.query(world.root_identity(), "Events").unwrap())
        .unwrap();
    assert_eq!(props, old.resolve_properties("Root"));
    assert_eq!(events, old.resolve_events("Events"));
    assert!(props.complete && events.complete);
    assert_eq!(
        props
            .properties
            .iter()
            .map(|property| property.name.as_str())
            .collect::<Vec<_>>(),
        ["title", "count", "local"]
    );
    assert_eq!(events.events, ["save", "update:title"]);
    assert!(original.admitted().is_none());
}

#[test]
fn foreign_equal_bytes_or_foreign_snapshot_cannot_bind_a_root_version() {
    let text = "<script setup lang='ts'>interface Props { value: string }</script>";
    let (_directory, path, source) = files(text, &[]);
    let sources = TypeSourceSnapshot::new([(path.clone(), Arc::clone(&source))]);
    let other_sources = TypeSourceSnapshot::new([(path.clone(), Arc::clone(&source))]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let other = NativeTypeSnapshot::new(&other_sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let foreign_text = String::from(text);
    let foreign = lower_sfc_native(&arena, &foreign_text, options());
    assert_eq!(
        scope.observe(&captured, &foreign).err(),
        Some(NativeTypeWorldError::ForeignSource)
    );
    let original = lower_sfc_native(&arena, captured.source(), options());
    assert_eq!(
        other.observe(&captured, &original).err(),
        Some(NativeTypeWorldError::ForeignSnapshot)
    );
    assert!(scope.observe(&captured, &original).is_ok());
}

#[test]
fn native_query_owner_and_public_cow_mutation_are_separate() {
    let (_directory, path, source) = files(
        "<script setup lang='ts'>interface Props { value: string }</script>",
        &[],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let first = scope.observe(&captured, &original).unwrap();
    let second = scope.observe(&captured, &original).unwrap();
    let query = first.query(first.root_identity(), "Props").unwrap();
    assert_eq!(
        second.properties(&query).err(),
        Some(NativeTypeQueryError::ForeignWorld)
    );
    let before = first.properties(&query).unwrap();
    let mut public = first.compatibility_world();
    Arc::make_mut(public.modules.get_mut(first.root_identity()).unwrap())
        .declarations
        .clear();
    assert!(matches!(
        public.resolve(first.root_identity(), "Props"),
        TypeLookup::Unknown(_)
    ));
    assert_eq!(first.properties(&query).unwrap(), before);
    assert!(before.complete);
}

#[test]
fn private_dependency_cache_keeps_actual_programs_and_new_snapshot_does_not_reuse_them() {
    let body = "import type { Props } from './props'; type Root = Props";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[("props.ts", "export interface Props { before: string }")],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), Arc::clone(&source))]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let first = scope.observe(&captured, &original).unwrap();
    let second = scope.observe(&captured, &original).unwrap();
    let identity = path_key(
        &path
            .parent()
            .unwrap()
            .join("props.ts")
            .canonicalize()
            .unwrap(),
    );
    assert!(Rc::ptr_eq(
        first.dependencies.get(&identity).unwrap(),
        second.dependencies.get(&identity).unwrap()
    ));
    assert!(core::ptr::eq(
        first.dependency_program(&identity).unwrap(),
        second.dependency_program(&identity).unwrap()
    ));
    assert_eq!(
        first.dependency_source(&identity),
        Some("export interface Props { before: string }")
    );
    let next_sources = TypeSourceSnapshot::new([
        (path.clone(), source),
        (
            path.parent().unwrap().join("props.ts"),
            Arc::from("export interface Props { after: number }"),
        ),
    ]);
    let next_scope = NativeTypeSnapshot::new(&next_sources, &arena);
    let next_capture = next_scope.capture_root(&path).unwrap();
    let next_original = lower_sfc_native(&arena, next_capture.source(), options());
    let next = next_scope.observe(&next_capture, &next_original).unwrap();
    let query = next.query(next.root_identity(), "Root").unwrap();
    assert_eq!(next.properties(&query).unwrap().properties[0].name, "after");
    assert!(!Rc::ptr_eq(
        first.dependencies.get(&identity).unwrap(),
        next.dependencies.get(&identity).unwrap()
    ));
}

#[test]
fn missing_ambiguous_and_cyclic_exports_remain_explicit_native_lookup_results() {
    let body = "import type { Shared } from './ambiguous'; import type { Cycle } from './cycle-a'; import type { Missing } from './absent'; type Root = Shared; type Loop = Cycle; type Gone = Missing";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[
            (
                "ambiguous.ts",
                "export * from './left'; export * from './right'",
            ),
            ("left.ts", "export interface Shared { left: string }"),
            ("right.ts", "export interface Shared { right: number }"),
            ("cycle-a.ts", "export { Cycle } from './cycle-b'"),
            ("cycle-b.ts", "export { Cycle } from './cycle-a'"),
        ],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    for (name, reason) in [
        ("Shared", UnknownTypeReason::AmbiguousExport),
        ("Cycle", UnknownTypeReason::ResolutionCycle),
        ("Missing", UnknownTypeReason::MissingModule),
    ] {
        let actual = world.resolve(world.root_identity(), name);
        assert_eq!(actual, old.resolve(&old.root_module, name));
        assert!(matches!(actual,TypeLookup::Unknown(unknown) if unknown.reason == reason));
    }
    for name in ["Root", "Loop", "Gone"] {
        assert!(
            !world
                .properties(&world.query(world.root_identity(), name).unwrap())
                .unwrap()
                .complete
        );
    }
}

#[test]
fn imported_sfc_keeps_two_actual_original_frames_and_whole_module_rows() {
    let body = "import type { Props } from './Component.vue'; type Root = Props";
    let component = "<!--帧🧪-->\r\n<script lang='ts'>interface Base { base: string }</script>\r\n<script setup lang='ts'>export type Props = Base & { local?: number }; const state = ref([]);</script>";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[("Component.vue", component)],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let identity = path_key(
        &path
            .parent()
            .unwrap()
            .join("Component.vue")
            .canonicalize()
            .unwrap(),
    );
    let dependency = world.dependency_sfc(&identity).unwrap();
    assert!(dependency.admitted().is_none());
    assert_eq!(dependency.scripts().len(), 2);
    assert!(
        dependency.scripts()[0].block().span().end < dependency.scripts()[1].block().span().start
    );
    assert!(core::ptr::eq(
        dependency.scripts()[0].block().root_source(),
        dependency.scripts()[1].block().root_source()
    ));
    assert_eq!(dependency.l1ir().source(), component);
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    let actual = world.compatibility_world();
    for (identity, rows) in &old.modules {
        same_rows(actual.modules.get(identity).unwrap(), rows);
    }
    assert_eq!(
        world
            .properties(&world.query(world.root_identity(), "Root").unwrap())
            .unwrap(),
        old.resolve_properties("Root")
    );
}

#[test]
fn recovered_dependency_keeps_real_diagnostics_and_cannot_publish_complete_props() {
    let body = "import type { Props } from './broken'; type Root = Props";
    let broken = "export interface Props { value: string } function broken(...args,) {}";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[("broken.ts", broken)],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let identity = path_key(
        &path
            .parent()
            .unwrap()
            .join("broken.ts")
            .canonicalize()
            .unwrap(),
    );
    let parsed = world.dependency_program(&identity).unwrap();
    assert!(!parsed.parsed().panicked);
    assert!(!parsed.parsed().diagnostics.is_empty());
    assert_eq!(parsed.parsed().program.source_text, broken);
    assert!(world.module_failures().any(|(module,error)| module==identity && error==NativeTypeModuleFailure::ScriptSyntax(vize_l1::embed::authored_program::declarations::DeclarationSyntaxError::Recovered)));
    assert!(
        !world
            .properties(&world.query(world.root_identity(), "Root").unwrap())
            .unwrap()
            .complete
    );
}

#[test]
fn lexical_type_shadows_and_observed_ambient_scopes_do_not_become_builtin_utilities() {
    for prefix in [
        "import type { Partial } from './missing';",
        "class Partial<T> {}",
        "declare module 'host' { global { interface Partial<T> { custom: T } } }",
    ] {
        let body = format!("{prefix} type Root = Partial<{{ exposed: string }}>");
        let (_directory, path, source) =
            files(&format!("<script setup lang='ts'>{body}</script>"), &[]);
        let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
        let arena = Allocator::new();
        let scope = NativeTypeSnapshot::new(&sources, &arena);
        let captured = scope.capture_root(&path).unwrap();
        let original = lower_sfc_native(&arena, captured.source(), options());
        let world = scope.observe(&captured, &original).unwrap();
        assert!(
            !world
                .properties(&world.query(world.root_identity(), "Root").unwrap())
                .unwrap()
                .complete
        );
    }
}

#[test]
fn unshadowed_utilities_and_value_only_names_keep_the_old_complete_ordered_result() {
    let body = "const Partial = 1; function Required() {} type Root = Partial<{ a: string }> & Required<{ b?: number }> & Readonly<{ c: boolean }> & Pick<{ d: string; hidden: number }, 'd'> & Omit<{ e: number; hidden: string }, 'hidden'>";
    let (_directory, path, source) =
        files(&format!("<script setup lang='ts'>{body}</script>"), &[]);
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let props = world
        .properties(&world.query(world.root_identity(), "Root").unwrap())
        .unwrap();
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    assert_eq!(props, old.resolve_properties("Root"));
    assert!(props.complete);
    assert_eq!(
        props
            .properties
            .iter()
            .map(|property| property.name.as_str())
            .collect::<Vec<_>>(),
        ["a", "b", "c", "d", "e"]
    );
}

#[test]
fn generics_keep_old_raw_catalog_policy_and_import_options_remain_explicitly_unqualified() {
    let body = "import type { Box } from './types'; type Props = Box<string>; type WithOptions = import('./types', { with: { 'resolution-mode': 'import' } }).Box<number>";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[(
            "types.ts",
            "export interface Box<T extends string | number = string> { value: T }",
        )],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let props = world
        .properties(&world.query(world.root_identity(), "Props").unwrap())
        .unwrap();
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    assert_eq!(props, old.resolve_properties("Props"));
    assert_eq!(props.properties[0].prop_type.as_deref(), Some("T"));
    // These APIs catalog raw member types; this test grants no generic
    // substitution or TypeScript resolution-mode authority to either route.
    let with_options = world
        .properties(&world.query(world.root_identity(), "WithOptions").unwrap())
        .unwrap();
    assert!(!with_options.complete);
    assert_eq!(with_options.properties[0].prop_type.as_deref(), Some("T"));
}

#[test]
fn module_cap_uses_the_same_follow_order_and_retains_a_typed_incomplete_boundary() {
    let body = "import type { Props } from './m0'; type Root = Props";
    let (_directory, path, source) =
        files(&format!("<script setup lang='ts'>{body}</script>"), &[]);
    for index in 0..520 {
        let text = if index == 519 {
            "export interface Props { last: string }".to_owned()
        } else {
            format!("export {{ Props }} from './m{}'", index + 1)
        };
        std::fs::write(path.parent().unwrap().join(format!("m{index}.ts")), text).unwrap();
    }
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    let actual = world.compatibility_world();
    assert_eq!(actual.modules.len(), old.modules.len());
    assert_eq!(actual.modules.len(), super::MAX_MODULES + 1);
    for (identity, rows) in &old.modules {
        same_rows(actual.modules.get(identity).unwrap(), rows);
    }
    assert!(
        world
            .module_failures()
            .any(|(_, error)| error == NativeTypeModuleFailure::ModuleLimit)
    );
    assert!(
        !world
            .properties(&world.query(world.root_identity(), "Root").unwrap())
            .unwrap()
            .complete
    );
    cap::wide_pending_exports_keep_all_old_marker_rows_without_more_parses();
}

use super::path_key;

mod cap;
mod lexical;
