use super::super::declaration_outputs::strip_internal_vue_declaration_fields;

#[test]
fn strips_internal_fallthrough_fields_from_vue_declarations() {
    let source = "\
declare const __vize_component__: {
    readonly __vizeComponentMarker: true;
    readonly __vizeRawProps?: Props;
    readonly __vizeNativeFallthroughRoot: true;
    readonly __vizeFallthroughSource?: Partial<$NativeElement<\"button\">>;
    readonly __vizeHasFallthroughProps: true;
    readonly __vizeFallthroughProps?: Partial<$NativeElement<\"button\">>;
} & $ComponentConstructor;
";

    let stripped = strip_internal_vue_declaration_fields(source).unwrap();

    assert_eq!(
        stripped,
        "\
declare const __vize_component__: {
    readonly __vizeRawProps?: Props;
} & $ComponentConstructor;
"
    );
}

#[test]
fn strips_multiline_internal_fallthrough_fields_from_vue_declarations() {
    let source = "\
declare const __vize_component__: {
    readonly __vizeComponentMarker: true;
    readonly __vizeHasFallthroughProps: true;
    readonly __vizeFallthroughProps?:
        Partial<$NativeElement<\"button\">> &
        Partial<$NativeElement<\"a\">>;
    readonly __vizeRawProps?: Props;
} & $ComponentConstructor;
";

    let stripped = strip_internal_vue_declaration_fields(source).unwrap();

    assert_eq!(
        stripped,
        "\
declare const __vize_component__: {
    readonly __vizeRawProps?: Props;
} & $ComponentConstructor;
"
    );
}

#[test]
fn strips_internal_marker_from_raw_props_vue_declarations() {
    let source = "\
declare const __vize_component__: {
    readonly __vizeComponentMarker: true;
    readonly __vizeRawProps?: Props;
} & $ComponentConstructor;
";

    let stripped = strip_internal_vue_declaration_fields(source).unwrap();

    assert_eq!(
        stripped,
        "\
declare const __vize_component__: {
    readonly __vizeRawProps?: Props;
} & $ComponentConstructor;
"
    );
}

#[test]
fn strips_instance_witness_without_removing_authored_or_nested_members() {
    let source = r#"declare const __vize_component__: {
    readonly __vizeComponentMarker: true;
    readonly __vizeComponentSelf?: (() => typeof __vize_component__) & {
        readonly raw: Instance extends { readonly __vizeRawProps?: infer P } ? P : unknown;
        readonly props: Props;
    };
    readonly __vizeRawProps?: Props;
    nested: { readonly __vizeComponentSelf?: () => string };
} & Constructor;
export interface PublicProps { readonly __vizeComponentSelf?: () => number; }
"#;
    assert_eq!(
        strip_internal_vue_declaration_fields(source).unwrap(),
        r#"declare const __vize_component__: {
    readonly __vizeRawProps?: Props;
    nested: { readonly __vizeComponentSelf?: () => string };
} & Constructor;
export interface PublicProps { readonly __vizeComponentSelf?: () => number; }
"#
    );
}

fn separate_self_declaration() -> &'static str {
    r#"declare const __vize_component__: {
    readonly __vizeComponentMarker: true;
    readonly __vizeRawProps?: Props;
    nested: { readonly __vizeComponentSelf?: () => string };
} & {
    readonly __vizeComponentSelf?: (() => typeof __vize_component__) & {
        readonly raw: $ComponentInstance extends { readonly __vizeRawProps?: infer __P } ? __P : unknown;
        readonly props: Props;
    };
} & $ComponentConstructor & $VueComponentOptions;
export default __vize_component__;
export interface PublicProps { readonly __vizeComponentSelf?: () => number; }
"#
}

fn separate_self_declaration_expected() -> &'static str {
    r#"declare const __vize_component__: {
    readonly __vizeRawProps?: Props;
    nested: { readonly __vizeComponentSelf?: () => string };
} & $ComponentConstructor & $VueComponentOptions;
export default __vize_component__;
export interface PublicProps { readonly __vizeComponentSelf?: () => number; }
"#
}

#[test]
fn strips_only_connected_separate_self_operand_and_its_separator() {
    assert_eq!(
        strip_internal_vue_declaration_fields(separate_self_declaration()).unwrap(),
        separate_self_declaration_expected()
    );
}

#[test]
fn separate_self_accepts_only_the_generated_named_value_connection() {
    let original = separate_self_declaration();
    let named = original.replace("export default __vize_component__;",
        "declare const NamedVueComponent_: typeof __vize_component__;\nexport default NamedVueComponent_;");
    let expected = separate_self_declaration_expected().replace(
        "export default __vize_component__;",
        "declare const NamedVueComponent_: typeof __vize_component__;\nexport default NamedVueComponent_;");
    assert_eq!(
        strip_internal_vue_declaration_fields(&named).unwrap(),
        expected
    );
    let two_hops = named.replace(
        "export default NamedVueComponent_;",
        "declare const _default_1: typeof NamedVueComponent_;\nexport default _default_1;",
    );
    assert_eq!(
        strip_internal_vue_declaration_fields(&two_hops).unwrap(),
        expected.replace(
            "export default NamedVueComponent_;",
            "declare const _default_1: typeof NamedVueComponent_;\nexport default _default_1;"
        )
    );
    for refused in [
        named.replace(
            "NamedVueComponent_: typeof __vize_component__",
            "NamedVueComponent_: typeof Authored",
        ),
        named.replace(
            "NamedVueComponent_: typeof __vize_component__",
            "NamedVueComponent_: typeof Namespace.__vize_component__",
        ),
        named.replace(
            "declare const NamedVueComponent_",
            "declare let NamedVueComponent_",
        ),
        named.replace(
            "declare const NamedVueComponent_",
            "const NamedVueComponent_",
        ),
        named.replace(
            "export default NamedVueComponent_;",
            "declare const NamedVueComponent_: unknown;\nexport default NamedVueComponent_;",
        ),
        two_hops.replace(
            "export default _default_1;",
            "declare const Third: typeof _default_1;\nexport default Third;",
        ),
        two_hops.replace(
            "_default_1: typeof NamedVueComponent_",
            "_default_1: typeof Namespace.NamedVueComponent_",
        ),
        two_hops.replace("declare const _default_1", "declare let _default_1"),
    ] {
        let rewritten = strip_internal_vue_declaration_fields(&refused).unwrap();
        assert_eq!(
            rewritten,
            refused.replacen("    readonly __vizeComponentMarker: true;\n", "", 1),
            "{refused}"
        );
    }
}

#[test]
fn separate_self_preserves_authored_constructor_fallback_and_owned_setup_grammar() {
    const EMITTED: &str = "$AuthoredComponent extends { setup?: { (this: void, props: infer A, ...args: any[]): any; (this: void, props: infer B, ...args: any[]): any; (this: void, props: infer D, ...args: any[]): any; (this: void, props: infer E, ...args: any[]): any } } ? { [K in (A extends unknown ? keyof A : never) | (B extends unknown ? keyof B : never) | (D extends unknown ? keyof D : never) | (E extends unknown ? keyof E : never)]: unknown } : {}";
    const PRINTED: &str = "$AuthoredComponent extends { setup?: { (this: void, props: infer A, ...args: any[]): any; (this: void, props: infer B, ...args: any[]): any; (this: void, props: infer D, ...args: any[]): any; (this: void, props: infer E, ...args: any[]): any; }; } ? { [K in (A extends unknown ? keyof A : never) | (B extends unknown ? keyof B : never) | (D extends unknown ? keyof D : never) | (E extends unknown ? keyof E : never)]: unknown; } : {}";
    for extension in [EMITTED, PRINTED] {
        let source = separate_self_declaration()
            .replace("__vize_component__: {", "__vize_component__: $AuthoredComponent extends infer A extends object ? {")
            .replace("} & $ComponentConstructor & $VueComponentOptions;", "} & A & $ComponentConstructor & $VueComponentOptions : $AuthoredComponent;")
            .replace("$ComponentInstance extends { readonly __vizeRawProps?: infer __P } ? __P : unknown", "unknown")
            .replace("readonly props: Props;", &format!("readonly props: Props & ({extension});"));
        let start = source
            .find("} & {\n    readonly __vizeComponentSelf")
            .unwrap()
            + 1;
        let end = source[start..]
            .find(" & A & $ComponentConstructor")
            .unwrap()
            + start;
        let mut expected = source.clone();
        expected.replace_range(start..end, "");
        expected = expected.replacen("    readonly __vizeComponentMarker: true;\n", "", 1);
        assert_eq!(
            strip_internal_vue_declaration_fields(&source).unwrap(),
            expected
        );
        for refused in [
            source.replace(
                "readonly props: Props &",
                "readonly props: AuthoredMismatch &",
            ),
            source.replace("readonly raw: unknown", "readonly raw: never"),
            source.replace("props: infer E", "props: infer Other"),
            source.replace("keyof E : never", "keyof E : string"),
            source.replace(
                "readonly props: Props &",
                "readonly props: Props & { authored: string } &",
            ),
            source.replace("} & A & $ComponentConstructor", "} & $ComponentConstructor"),
            source.replace(" : $AuthoredComponent;", " : AuthoredMismatch;"),
            source.replace("setup?:", "/* authored */ setup?:"),
        ] {
            assert_eq!(
                strip_internal_vue_declaration_fields(&refused).unwrap(),
                refused.replacen("    readonly __vizeComponentMarker: true;\n", "", 1),
                "{refused}"
            );
        }
    }
    let options = separate_self_declaration()
        .replace(
            "__vize_component__: {",
            "__vize_component__: $AuthoredComponent extends object ? {",
        )
        .replace(
            "} & $ComponentConstructor & $VueComponentOptions;",
            "} & $ComponentConstructor & $VueComponentOptions : $AuthoredComponent;",
        );
    let result = strip_internal_vue_declaration_fields(&options).unwrap();
    assert_eq!(
        result,
        separate_self_declaration_expected()
            .replace(
                "__vize_component__: {",
                "__vize_component__: $AuthoredComponent extends object ? {"
            )
            .replace(
                "} & $ComponentConstructor & $VueComponentOptions;",
                "} & $ComponentConstructor & $VueComponentOptions : $AuthoredComponent;"
            )
    );
}

#[test]
fn retains_separate_self_when_owner_payload_or_placement_is_unproven() {
    let source = separate_self_declaration();
    let variants = [
        source.replace("readonly props: Props", "readonly props: number"),
        source.replace("readonly raw: $ComponentInstance", "readonly raw: Authored"),
        source.replace("? __P : unknown", "? __P : never"),
        source.replace(
            "readonly __vizeComponentSelf?: (()",
            "__vizeComponentSelf?: (()",
        ),
        source.replace(
            "readonly __vizeComponentSelf?: (()",
            "readonly __vizeComponentSelf: (()",
        ),
        source.replace(
            "(() => typeof __vize_component__)",
            "((value: string) => typeof __vize_component__)",
        ),
        source.replace("typeof __vize_component__", "typeof Authored"),
        source.replace(
            "} & {\n    readonly __vizeComponentSelf",
            "} & /* authored */ {\n    readonly __vizeComponentSelf",
        ),
        source.replace(
            "readonly props: Props",
            "/* authored */ readonly props: Props",
        ),
        source.replace(
            "readonly props: Props;",
            "readonly props: Props; readonly authored: string;",
        ),
        source.replace(
            "} & $ComponentConstructor & $VueComponentOptions",
            "} & $VueComponentOptions & $ComponentConstructor",
        ),
        source.replace(
            "} & $ComponentConstructor & $VueComponentOptions",
            "} & $ComponentConstructor & $ComponentConstructor & $VueComponentOptions",
        ),
        source.replace(
            "} & {\n    readonly __vizeComponentSelf",
            "} & Authored & {\n    readonly __vizeComponentSelf",
        ),
        source.replace(
            "export default __vize_component__;",
            "export default Authored;",
        ),
        source.replace("export default __vize_component__;", ""),
        source
            .replace(
                "declare const __vize_component__:",
                "declare const __vize_component__: Authored extends true ?",
            )
            .replace(";\nexport default", " : Authored;\nexport default"),
    ];
    for variant in variants {
        // The established leading-marker policy is independent. The separate
        // operand must remain byte-for-byte when its stronger proof fails.
        let rewritten = strip_internal_vue_declaration_fields(&variant).unwrap();
        let marker = "    readonly __vizeComponentMarker: true;\n";
        assert_eq!(rewritten, variant.replacen(marker, "", 1), "{variant}");
    }
}

#[test]
fn separate_self_requires_a_single_nongeneric_connected_component_alias() {
    let source = separate_self_declaration();
    let named = source
        .replace("declare const __vize_component__: ", "type PublicComponent = ")
        .replace("export default __vize_component__;", "declare const __vize_component__: PublicComponent;\nexport default __vize_component__;");
    let witness_start = named
        .find("} & {\n    readonly __vizeComponentSelf")
        .unwrap()
        + 1;
    let witness_end = named[witness_start..]
        .find(" & $ComponentConstructor")
        .unwrap()
        + witness_start;
    let mut expected = named.clone();
    expected.replace_range(witness_start..witness_end, "");
    assert_eq!(
        strip_internal_vue_declaration_fields(&named).unwrap(),
        expected
    );

    for refused in [
        named.replace("type PublicComponent =", "type PublicComponent<T> ="),
        named.replace(
            "type PublicComponent =",
            "type PublicComponent = string;\ntype PublicComponent =",
        ),
        named.replace(
            "__vize_component__: PublicComponent",
            "__vize_component__: PublicComponent<string>",
        ),
        named.replace(
            "__vize_component__: PublicComponent",
            "__vize_component__: Namespace.PublicComponent",
        ),
        named
            .replace(
                "__vize_component__: PublicComponent",
                "__vize_component__: Indirect",
            )
            .replace(
                "export default",
                "type Indirect = PublicComponent;\nexport default",
            ),
    ] {
        assert_eq!(
            strip_internal_vue_declaration_fields(&refused),
            None,
            "{refused}"
        );
    }
}

#[test]
fn separate_self_map_composes_imports_unicode_and_retained_authored_members() {
    use oxc_sourcemap::{SourceMap, SourceMapBuilder};
    use vize_carton::line_index::LineIndex;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Separate.vue.d.ts");
    let before = format!(
        "import type {{ Remote }} from './Remote.vue.ts'; /* é🙂 */\r\n{}",
        separate_self_declaration().replace('\n', "\r\n")
    );
    let before_index = LineIndex::new(&before);
    let mut builder = SourceMapBuilder::default();
    let source_id = builder.add_source_and_content("Separate.vue", "authored é🙂 source");
    for (line, needle) in [
        "Remote }",
        "readonly __vizeComponentMarker",
        "readonly __vizeRawProps?: Props",
        "nested:",
        "readonly raw:",
        "$ComponentConstructor &",
        "export interface PublicProps",
    ]
    .iter()
    .enumerate()
    {
        let (dst_line, dst_col) = before_index.line_col(before.find(needle).unwrap());
        builder.add_token(dst_line, dst_col, line as u32 + 1, 7, Some(source_id), None);
    }
    std::fs::write(&path, &before).unwrap();
    let map_path = dir.path().join("Separate.vue.d.ts.map");
    std::fs::write(&map_path, builder.into_sourcemap().to_json_string()).unwrap();
    super::super::declaration_outputs::rewrite_declaration_outputs(dir.path()).unwrap();
    let after = std::fs::read_to_string(&path).unwrap();
    assert_eq!(
        after,
        format!(
            "import type {{  }} from \"./__vize_helpers.js\";\nimport type {{ Remote }} from './Remote.vue'; /* é🙂 */\r\n{}",
            separate_self_declaration_expected().replace('\n', "\r\n")
        )
    );
    let after_index = LineIndex::new(&after);
    let map_text = std::fs::read_to_string(map_path).unwrap();
    let map = SourceMap::from_json_string(&map_text).unwrap();
    let actual: Vec<_> = map
        .get_tokens()
        .map(|token| {
            (
                token.get_dst_line(),
                token.get_dst_col(),
                token.get_src_line(),
                token.get_src_col(),
                token.get_source_id(),
            )
        })
        .collect();
    let expected: Vec<_> = [
        ("Remote }", 1),
        ("readonly __vizeRawProps?: Props", 3),
        ("nested:", 4),
        ("$ComponentConstructor &", 6),
        ("export interface PublicProps", 7),
    ]
    .iter()
    .map(|(needle, src_line)| {
        let (line, col) = after_index.line_col(after.find(needle).unwrap());
        (line, col, *src_line, 7, Some(source_id))
    })
    .collect();
    assert_eq!(actual, expected);
    assert_eq!(map.get_source_content(0), Some("authored é🙂 source"));
}

#[test]
fn retains_authored_marker_text_outside_generated_metadata() {
    let source = r#"export interface PublicProps {
    label: "__vizeComponentMarker";
    __vizeComponentMarkerSuffix: string;
    prefix__vizeHasFallthroughProps: number;
    nested: { readonly __vizeFallthroughProps?: string };
    /** __vizeFallthroughProps is ordinary documentation; */
    multiline:
        "__vizeFallthroughProps" |
        "ordinary";
}
"#;
    assert_eq!(strip_internal_vue_declaration_fields(source), None);
}

#[test]
fn removes_only_direct_generated_properties_preserving_inline_neighbors() {
    let source = r#"declare const __vize_component__: {
    readonly __vizeComponentMarker: true; readonly __vizeRawProps?: Props;
    readonly __vizeHasFallthroughProps: true;
    readonly __vizeFallthroughProps?: { label: ";" } &
        Partial<NativeElement>;
    /** __vizeComponentMarker belongs to this public literal. */
    label: "__vizeComponentMarker";
    nested: { readonly __vizeFallthroughProps?: string };
} & Constructor;
"#;
    assert_eq!(
        strip_internal_vue_declaration_fields(source).unwrap(),
        r#"declare const __vize_component__: {
     readonly __vizeRawProps?: Props;
    /** __vizeComponentMarker belongs to this public literal. */
    label: "__vizeComponentMarker";
    nested: { readonly __vizeFallthroughProps?: string };
} & Constructor;
"#
    );
}

#[test]
fn strips_only_generated_true_branch_of_options_api_component() {
    let source = r#"declare const __vize_component__: Authored extends object ? ({
    readonly __vizeComponentMarker: true;
    readonly __vizeRawProps?: Props;
} & Constructor) : { readonly __vizeComponentMarker: "authored" };
"#;
    assert_eq!(
        strip_internal_vue_declaration_fields(source).unwrap(),
        r#"declare const __vize_component__: Authored extends object ? ({
    readonly __vizeRawProps?: Props;
} & Constructor) : { readonly __vizeComponentMarker: "authored" };
"#
    );
}

#[test]
fn declaration_map_composes_import_rewrite_owned_deletions_and_helper_prefix() {
    use oxc_sourcemap::{SourceMap, SourceMapBuilder};
    use vize_carton::line_index::LineIndex;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Button.vue.d.ts");
    let before = "import type { Remote } from './Remote.vue.ts'; /* 💥 */ export type Alias = Remote;\r\ndeclare const __vize_component__: {\r\n    readonly __vizeComponentMarker: true;\r\n    readonly __vizeFallthroughProps?: Partial<Remote>;\r\n    readonly __vizeRawProps?: PublicProps;\r\n} & Constructor;\r\nexport interface PublicProps {\r\n    label: \"__vizeComponentMarker\";\r\n}\r\n";
    let index = LineIndex::new(before);
    let mut builder = SourceMapBuilder::default();
    let source_id = builder.add_source_and_content("Button.vue", "authored 💥 source");
    for (position, needle) in ["Alias", "__vizeComponentMarker: true", "label:"]
        .iter()
        .enumerate()
    {
        let (line, col) = index.line_col(before.find(needle).unwrap());
        builder.add_token(line, col, position as u32 + 11, 13, Some(source_id), None);
    }
    std::fs::write(&path, before).unwrap();
    let map_path = dir.path().join("Button.vue.d.ts.map");
    std::fs::write(&map_path, builder.into_sourcemap().to_json_string()).unwrap();
    super::super::declaration_outputs::rewrite_declaration_outputs(dir.path()).unwrap();
    let after = std::fs::read_to_string(&path).unwrap();
    let raw_map = std::fs::read_to_string(map_path).unwrap();
    let map = SourceMap::from_json_string(&raw_map).unwrap();
    let after_index = LineIndex::new(&after);
    let actual: Vec<_> = map
        .get_tokens()
        .map(|token| {
            (
                token.get_dst_line(),
                token.get_dst_col(),
                token.get_src_line(),
                token.get_src_col(),
                token.get_source_id(),
            )
        })
        .collect();
    let expected: Vec<_> = [("Alias", 11), ("label:", 13)]
        .iter()
        .map(|(needle, source_line)| {
            let (line, col) = after_index.line_col(after.find(needle).unwrap());
            (line, col, *source_line, 13, Some(source_id))
        })
        .collect();
    assert_eq!(actual, expected);
    assert_eq!(
        after,
        concat!(
            "import type {  } from \"./__vize_helpers.js\";\n",
            "import type { Remote } from './Remote.vue'; /* 💥 */ export type Alias = Remote;\r\n",
            "declare const __vize_component__: {\r\n",
            "    readonly __vizeRawProps?: PublicProps;\r\n",
            "} & Constructor;\r\n",
            "export interface PublicProps {\r\n",
            "    label: \"__vizeComponentMarker\";\r\n",
            "}\r\n",
        )
    );
    assert_eq!(map.get_source(0), Some("Button.vue"));
    assert_eq!(map.get_source_content(0), Some("authored 💥 source"));
}

#[test]
fn declaration_emit_rehomes_only_checker_qualified_emit_props_types() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Public.vue.d.ts");
    std::fs::write(
        &path,
        concat!(
            "export type __EmitProps = \"authored\";\n",
            "export type Public = import(\"vize:virtual-ts\").__EmitProps<{ save: [] }>;\n",
            "export type ValueQuery = typeof import(\"vize:virtual-ts\").__EmitProps;\n",
            "export type Prefix = import(\"vize:virtual-ts\").__EmitPropsAuthored;\n",
            "export type UnicodePrefix = import(\"vize:virtual-ts\").__EmitPropsé;\n",
            "export type EscapedPrefix = import(\"vize:virtual-ts\").__EmitProps\\u0061;\n",
            "export type Foreign = import(\"authored\").__EmitProps<{ close: [] }>;\n",
        ),
    )
    .unwrap();

    super::super::declaration_outputs::rewrite_declaration_outputs(dir.path()).unwrap();

    assert_eq!(
        std::fs::read_to_string(path).unwrap(),
        concat!(
            "import type {  } from \"./__vize_helpers.js\";\n",
            "export type __EmitProps = \"authored\";\n",
            "export type Public = import(\"./__vize_helpers.js\").__EmitProps<{ save: [] }>;\n",
            "export type ValueQuery = typeof import(\"./__vize_helpers.js\").__EmitProps;\n",
            "export type Prefix = import(\"vize:virtual-ts\").__EmitPropsAuthored;\n",
            "export type UnicodePrefix = import(\"vize:virtual-ts\").__EmitPropsé;\n",
            "export type EscapedPrefix = import(\"vize:virtual-ts\").__EmitProps\\u0061;\n",
            "export type Foreign = import(\"authored\").__EmitProps<{ close: [] }>;\n",
        )
    );
    let helpers = std::fs::read_to_string(dir.path().join("__vize_helpers.d.ts")).unwrap();
    assert_eq!(helpers.matches("type __EmitProps<T>").count(), 1);
    let export_line = helpers.lines().next_back().unwrap();
    assert_eq!(
        export_line
            .split(|character: char| !character.is_alphanumeric() && character != '_')
            .filter(|identifier| *identifier == "__EmitProps")
            .count(),
        1
    );
}

#[test]
fn declaration_emit_rehomes_emit_props_at_nested_depth() {
    let dir = tempfile::tempdir().unwrap();
    let nested = dir.path().join("nested");
    std::fs::create_dir_all(&nested).unwrap();
    let path = nested.join("Nested.vue.d.ts");
    std::fs::write(
        &path,
        "export type Public = import(\"vize:virtual-ts\").__EmitProps<{ save: [] }>;\n",
    )
    .unwrap();

    super::super::declaration_outputs::rewrite_declaration_outputs(dir.path()).unwrap();

    assert_eq!(
        std::fs::read_to_string(path).unwrap(),
        concat!(
            "import type {  } from \"../__vize_helpers.js\";\n",
            "export type Public = import(\"../__vize_helpers.js\").__EmitProps<{ save: [] }>;\n",
        )
    );
}

#[test]
fn declaration_map_tracks_rehomed_emit_props_identity() {
    use oxc_sourcemap::{SourceMap, SourceMapBuilder};
    use vize_carton::line_index::LineIndex;

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Mapped.vue.d.ts");
    let before = "export type Public = import(\"vize:virtual-ts\").__EmitProps<{ save: [] }>;\n";
    std::fs::write(&path, before).unwrap();

    let before_index = LineIndex::new(before);
    let helper_offset = before.find("__EmitProps").unwrap();
    let (line, col) = before_index.line_col(helper_offset);
    let mut builder = SourceMapBuilder::default();
    let source_id = builder.add_source_and_content("Mapped.vue", "authored source");
    builder.add_token(line, col, 7, 11, Some(source_id), None);
    let map_path = dir.path().join("Mapped.vue.d.ts.map");
    std::fs::write(&map_path, builder.into_sourcemap().to_json_string()).unwrap();

    super::super::declaration_outputs::rewrite_declaration_outputs(dir.path()).unwrap();

    let after = std::fs::read_to_string(path).unwrap();
    let after_index = LineIndex::new(&after);
    let helper_offset = after.rfind("__EmitProps").unwrap();
    let (expected_line, expected_col) = after_index.line_col(helper_offset);
    let raw_map = std::fs::read_to_string(map_path).unwrap();
    let map = SourceMap::from_json_string(&raw_map).unwrap();
    let tokens = map.get_tokens().collect::<Vec<_>>();
    assert_eq!(tokens.len(), 1);
    assert_eq!(tokens[0].get_dst_line(), expected_line);
    assert_eq!(tokens[0].get_dst_col(), expected_col);
    assert_eq!(tokens[0].get_src_line(), 7);
    assert_eq!(tokens[0].get_src_col(), 11);
    assert_eq!(tokens[0].get_source_id(), Some(source_id));
}

#[test]
fn retains_marker_properties_on_other_or_authored_declarations() {
    for source in [
        "declare const Other: { readonly __vizeComponentMarker: true };\n",
        "export declare const __vize_component__: { readonly __vizeComponentMarker: true };\n",
        "declare let __vize_component__: { readonly __vizeComponentMarker: true };\n",
        "const __vize_component__: { readonly __vizeComponentMarker: true } = value;\n",
        "declare namespace Public { const __vize_component__: { readonly __vizeComponentMarker: true }; }\n",
    ] {
        assert_eq!(
            strip_internal_vue_declaration_fields(source),
            None,
            "{source}"
        );
    }
}
