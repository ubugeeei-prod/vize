use super::OriginalTypeDeclarations;
use alloc::{format, sync::Arc, vec::Vec};
use oxc_span::SourceType;
use vize_l0::{Allocator, CompactString, FxHashMap, SourceRoot};
use vize_l1::embed::authored_program::{AuthoredProgram, declarations::DeclarationSyntaxError};
use vize_l2::analysis::type_world::{TypeDeclarationKind, TypeExportBinding, TypeLookup};

fn observe(body: &str) -> OriginalTypeDeclarations {
    let text = format!("<!--帧🧪-->\r\n<script lang='ts'>{body}</script>");
    let start = text.find(body).unwrap();
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(&text)
            .unwrap()
            .block(&text[start..start + body.len()], start as u32)
            .unwrap(),
        SourceType::from_path("script.ts").unwrap(),
    );
    OriginalTypeDeclarations::observe(&original).unwrap()
}

#[test]
fn original_module_rows_keep_import_exports_generics_heritage_and_dependency_names() {
    let body = "import BaseDefault, { type Foreign as Alias } from './types'; import * as Api from './namespace'; export { Alias as Renamed }; export { Foreign as Forward } from './barrel'; export * from './star-a'; export * from './star-b'; export * as Namespace from './namespace'; export interface Props<T extends string = 'x'> extends Partial<Alias> { value: T; nested: Api.Member; direct: import('./inline', { with: { 'resolution-mode': 'import' } }).Remote<number> } export default interface Default { value: boolean } type Root = Props & import('./other').Other; interface Merged { first: string } interface Merged { second: number }";
    let owner = observe(body);
    let rows = owner.compatibility_rows();
    assert!(rows.complete);
    assert!(owner.block_span().start > 0);
    assert_eq!(
        rows.imports["BaseDefault"].exported.as_deref(),
        Some("default")
    );
    assert_eq!(rows.imports["Alias"].exported.as_deref(), Some("Foreign"));
    assert_eq!(rows.imports["Alias"].target.specifier, "./types");
    assert!(rows.imports["Alias"].target.module.is_none());
    assert!(rows.imports["Api"].exported.is_none());
    assert_eq!(
        rows.exports["Renamed"],
        TypeExportBinding::Local(CompactString::new("Alias"))
    );
    let TypeExportBinding::Forward { target, exported } = &rows.exports["Forward"] else {
        panic!("authored forwarded export")
    };
    assert_eq!(target.specifier, "./barrel");
    assert_eq!(exported, "Foreign");
    assert!(target.module.is_none());
    assert_eq!(
        rows.star_exports
            .iter()
            .map(|target| target.specifier.as_str())
            .collect::<Vec<_>>(),
        ["./star-a", "./star-b"]
    );
    let TypeExportBinding::Namespace(target) = &rows.exports["Namespace"] else {
        panic!("authored namespace export")
    };
    assert_eq!(target.specifier, "./namespace");
    assert_eq!(
        rows.exports["default"],
        TypeExportBinding::Local(CompactString::new("Default"))
    );
    let declaration = &rows.declarations["Props"];
    assert_eq!(declaration.kind, TypeDeclarationKind::Interface);
    assert_eq!(
        declaration.type_parameters.as_deref(),
        Some("<T extends string = 'x'>")
    );
    assert_eq!(declaration.extends, ["Partial<Alias>"]);
    let original = owner
        .declarations()
        .iter()
        .find(|row| row.name == "Props")
        .unwrap();
    assert_eq!(
        Some(declaration.body.as_str()),
        owner.text(original.body.span)
    );
    assert_eq!(
        Some(declaration.declaration_source.as_str()),
        owner.text(original.span)
    );
    assert!(rows.unsupported_declarations.contains("Merged"));
    assert_eq!(
        rows.unsupported_contracts["Merged"],
        [
            "interface Merged { first: string }",
            "interface Merged { second: number }"
        ]
    );
    let mut references = owner
        .needed_imports()
        .iter()
        .map(CompactString::as_str)
        .collect::<Vec<_>>();
    references.sort();
    assert_eq!(references, ["Alias", "Api", "Partial", "Props", "T"]);
    let mut imports = rows
        .direct_imports
        .keys()
        .map(CompactString::as_str)
        .collect::<Vec<_>>();
    imports.sort();
    assert_eq!(imports, ["./inline", "./other"]);
}

#[test]
fn compatibility_arc_rows_share_identity_then_cow_mutation_does_not_create_or_change_native_queries()
 {
    let owner = observe("export interface Props { value: string }");
    let first = owner.compatibility_rows();
    let retained = owner.compatibility_rows();
    assert!(Arc::ptr_eq(&first, &retained));
    let mut public = vize_croquis::types::ResolvedTypeWorld {
        root_module: CompactString::new("root"),
        modules: FxHashMap::from_iter([(CompactString::new("root"), first)]),
    };
    assert!(matches!(
        public.resolve("root", "Props"),
        TypeLookup::Found(_)
    ));
    Arc::make_mut(public.modules.get_mut("root").unwrap())
        .declarations
        .remove("Props");
    assert!(matches!(
        public.resolve("root", "Props"),
        TypeLookup::Unknown(_)
    ));
    assert!(!Arc::ptr_eq(&public.modules["root"], &retained));
    assert!(retained.declarations.contains_key("Props"));
    assert!(Arc::ptr_eq(&owner.compatibility_rows(), &retained));
    let query = owner.query(0).unwrap();
    let props = owner.local_properties(&query, "root").unwrap();
    assert!(props.complete);
    assert_eq!(props.properties[0].name, "value");
}

#[test]
fn recovered_compatibility_rows_stay_partial_and_cannot_publish_an_original_carrier() {
    let body = "export interface Before { known: string } const broken = ;";
    let (rows, _) = crate::script_type_module::parse_compatibility_module(
        body,
        SourceType::from_path("script.ts").unwrap(),
    );
    assert!(!rows.complete);
    assert!(rows.declarations.contains_key("Before"));
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(body).unwrap().whole_block(),
        SourceType::from_path("script.ts").unwrap(),
    );
    assert!(matches!(
        OriginalTypeDeclarations::observe(&original),
        Err(DeclarationSyntaxError::Recovered)
    ));
}

#[test]
fn compatibility_module_observation_keeps_the_real_ts_and_tsx_parse_profiles() {
    let body = "export interface Props { label: string } const view = <section />;";
    let (tsx, _) = crate::script_type_module::parse_compatibility_module(
        body,
        SourceType::from_path("module.tsx").unwrap(),
    );
    assert!(tsx.complete);
    assert_eq!(tsx.declarations["Props"].body, "{ label: string }");
    let (ts, _) = crate::script_type_module::parse_compatibility_module(
        body,
        SourceType::from_path("module.ts").unwrap(),
    );
    assert!(!ts.complete);
}
