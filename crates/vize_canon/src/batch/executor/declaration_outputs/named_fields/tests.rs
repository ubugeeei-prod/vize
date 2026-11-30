use crate::batch::executor::declaration_outputs::strip_internal_vue_declaration_fields;

const SOURCE: &str = r#"type __vizeComponent3_Original = Authored extends object ? {
  readonly __vizeComponentMarker: true;
  readonly __vizeRawProps?: Props;
  readonly __vizeFallthroughSource?: Partial<$NativeElement<"button">>;
  nested: { readonly __vizeFallthroughProps: "public" };
} & Constructor : { readonly __vizeComponentMarker: "authored" };
export interface __vizeComponent3_Named extends Base {
  readonly __vizeComponentMarker: "public-interface";
}
declare const __vize_component__: __vizeComponent3_Equal<__vizeComponent3_Original, __vizeComponent3_Named> extends true ? __vizeComponent3_Named : __vizeComponent3_Original;
"#;

#[test]
fn named_component_strips_only_the_original_direct_metadata() {
    let expected = SOURCE
        .replace("  readonly __vizeComponentMarker: true;\n", "")
        .replace(
            "  readonly __vizeFallthroughSource?: Partial<$NativeElement<\"button\">>;\n",
            "",
        );
    assert_eq!(
        strip_internal_vue_declaration_fields(SOURCE).unwrap(),
        expected
    );
}

#[test]
fn arbitrary_alias_references_do_not_grant_metadata_ownership() {
    for source in [
        SOURCE.replace(
            "extends true ? __vizeComponent3_Named",
            "extends true ? Other",
        ),
        SOURCE.replace("__vizeComponent3_Equal<", "Other<"),
        SOURCE.replace("extends true ?", "extends false ?"),
        SOURCE.replace("__vizeComponent3_", "__vizeComponent16_"),
        SOURCE.replace("__vize_component__:", "publicValue:"),
        SOURCE.replace("declare const", "declare let"),
    ] {
        assert_eq!(strip_internal_vue_declaration_fields(&source), None);
    }
}
