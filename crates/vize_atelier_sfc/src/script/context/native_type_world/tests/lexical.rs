//! Original lexical refusals run before following the importing binding.
use super::super::{NativeTypeSnapshot, path_key};
use super::{files, options};
use crate::script::{ScriptCompileContext, TypeSourceSnapshot};
use vize_l0::Allocator;
use vize_l1_to_l2::native_file::lower_sfc_native;
use vize_l2::analysis::type_world::{TypeLookup, UnknownTypeReason};

#[test]
fn importing_scope_collisions_refuse_before_the_complete_target_declaration() {
    for conflict in ["class Props {}", "interface Props { local: number }"] {
        let body = format!(
            "import type {{ Props }} from './types'; {conflict} type Root = Props; type Known = {{ safe: boolean }}"
        );
        let (_directory, path, source) = files(
            &format!("<script setup lang='ts'>{body}</script>"),
            &[("types.ts", "export interface Props { leaked: string }")],
        );
        let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
        let arena = Allocator::new();
        let scope = NativeTypeSnapshot::new(&sources, &arena);
        let captured = scope.capture_root(&path).unwrap();
        let original = lower_sfc_native(&arena, captured.source(), options());
        let world = scope.observe(&captured, &original).unwrap();
        assert!(
            matches!(world.resolve(world.root_identity(),"Props"),TypeLookup::Unknown(unknown) if unknown.reason==UnknownTypeReason::UnsupportedDeclaration && unknown.module==world.root_identity())
        );
        assert!(
            !world
                .properties(&world.query(world.root_identity(), "Root").unwrap())
                .unwrap()
                .complete
        );
        assert!(
            world
                .properties(&world.query(world.root_identity(), "Known").unwrap())
                .unwrap()
                .complete
        );
        // Deliberate bug contrast: the old public string route follows one
        // binding or selects the interface while ignoring the scope collision.
        let old = ScriptCompileContext::new(&body).resolve_type_world_with_sources(
            path.to_str().unwrap(),
            None,
            false,
            &sources,
        );
        assert!(old.resolve_properties("Root").complete);
    }
}

#[test]
fn namespace_head_collision_cannot_be_hidden_by_a_valid_qualified_target() {
    let body = "import * as Api from './types'; class Api {} type Root = Api.Props; type Known = { safe: boolean }";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[("types.ts", "export interface Props { leaked: string }")],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    assert!(
        matches!(world.resolve(world.root_identity(),"Api.Props"),TypeLookup::Unknown(unknown) if unknown.reason==UnknownTypeReason::UnsupportedDeclaration && unknown.name=="Api.Props")
    );
    assert!(
        !world
            .properties(&world.query(world.root_identity(), "Root").unwrap())
            .unwrap()
            .complete
    );
    assert!(
        world
            .properties(&world.query(world.root_identity(), "Known").unwrap())
            .unwrap()
            .complete
    );
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    assert!(old.resolve_properties("Root").complete);
}

#[test]
fn local_forwarding_intermediate_checks_its_own_original_lexical_bindings() {
    let body = "import type { Props } from './barrel'; type Root = Props";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[
            (
                "barrel.ts",
                "import type { Props } from './types'; class Props {} export type { Props };",
            ),
            ("types.ts", "export interface Props { leaked: string }"),
        ],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let intermediate = path_key(
        &path
            .parent()
            .unwrap()
            .join("barrel.ts")
            .canonicalize()
            .unwrap(),
    );
    assert!(
        matches!(world.resolve(world.root_identity(),"Props"),TypeLookup::Unknown(unknown) if unknown.reason==UnknownTypeReason::UnsupportedDeclaration && unknown.module==intermediate)
    );
    assert!(
        !world
            .properties(&world.query(world.root_identity(), "Root").unwrap())
            .unwrap()
            .complete
    );
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    assert!(old.resolve_properties("Root").complete);
}

#[test]
fn valid_imports_with_value_only_names_keep_the_complete_old_ordered_result() {
    let body = "import type { Props } from './types'; const Props = 1; function Unrelated() {} type Root = Props";
    let (_directory, path, source) = files(
        &format!("<script setup lang='ts'>{body}</script>"),
        &[(
            "types.ts",
            "export interface Props { first: string; second?: number }",
        )],
    );
    let sources = TypeSourceSnapshot::new([(path.clone(), source)]);
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope.capture_root(&path).unwrap();
    let original = lower_sfc_native(&arena, captured.source(), options());
    let world = scope.observe(&captured, &original).unwrap();
    let actual = world
        .properties(&world.query(world.root_identity(), "Root").unwrap())
        .unwrap();
    let old = ScriptCompileContext::new(body).resolve_type_world_with_sources(
        path.to_str().unwrap(),
        None,
        false,
        &sources,
    );
    assert_eq!(actual, old.resolve_properties("Root"));
    assert!(actual.complete);
    assert_eq!(
        actual
            .properties
            .iter()
            .map(|property| property.name.as_str())
            .collect::<Vec<_>>(),
        ["first", "second"]
    );
}
