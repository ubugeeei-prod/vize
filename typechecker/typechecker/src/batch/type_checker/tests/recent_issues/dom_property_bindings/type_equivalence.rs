//! The shared DOM lookup must retain the original structural conditional.
use super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::{String, append};

#[test]
fn shared_dom_lookup_matches_inline_and_published_helpers() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let mut source = String::from("export {};\n");
    source.push_str(include_str!(
        "../../../../../../../generator/src/virtual_ts/helpers/declarations/native-elements.d.ts.txt"
    ));
    source.push_str(include_str!(
        "../../../../../../../generator/src/virtual_ts/scope/native_prop_names/dom-name-lookup.d.ts.txt"
    ));
    let sdk = include_str!("../../../../../../../../cli/npm/vize/virtual-ts-globals.d.ts");
    let public = sdk
        .split_once("type $DomElementProp")
        .unwrap()
        .1
        .split_once(';')
        .unwrap()
        .0;
    append!(source, "type PublicDom{public};\n");
    source.push_str("type Equal<A,B> = (<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2) ? true:false;\ntype Assert<T extends true> = T;\n");
    let cases = [
        ("HTMLElementTagNameMap", "video", "srcObject"),
        ("HTMLElementTagNameMap", "video", "width"),
        ("SVGElementTagNameMap", "a", "href"),
        ("MathMLElementTagNameMap", "math", "className"),
        ("HTMLElementTagNameMap", "__missing", "width"),
        ("HTMLElementTagNameMap", "video", "__missing"),
        ("{v:{p:string}}", "v", "p"),
        ("{readonly v:{readonly p:string}}", "v", "p"),
        ("{v?:{p:string}}", "v", "p"),
        ("{v?:any}", "v", "p"),
        ("{v:any}", "v", "p"),
        ("{v:never}", "v", "p"),
        ("{v:unknown}", "v", "p"),
        ("{v:null}", "v", "p"),
        ("{v:{p?:number}}", "v", "p"),
        ("{}", "v", "p"),
        ("any", "v", "p"),
        ("never", "v", "p"),
        ("unknown", "v", "p"),
        ("null", "v", "p"),
        ("undefined", "v", "p"),
        ("Record<string,{p:string}>", "v", "p"),
        ("({v:{p:string}}|{v:{p:number}})", "v", "p"),
        ("({v:{p:string}}|{})", "v", "p"),
        ("({v:{p:string}}&{v:{q:number}})", "v", "p"),
    ];
    for (index, (map, tag, prop)) in cases.iter().enumerate() {
        append!(
            source,
            "type Original{index} = ({map}) extends {{ \"{tag}\": infer E }} ? \"{prop}\" extends keyof E ? E[\"{prop}\"] : unknown : unknown;\n"
        );
        append!(
            source,
            "type Case{index} = Assert<Equal<Original{index}, $DomElementProp<{map}, \"{tag}\", \"{prop}\">>>;\n"
        );
        append!(
            source,
            "type Public{index} = Assert<Equal<Original{index}, PublicDom<{map}, \"{tag}\", \"{prop}\">>>;\n"
        );
        append!(
            source,
            "type OriginalName{index} = Partial<({map}) extends {{ \"{tag}\": infer E }} ? E : {{ [key: string]: unknown }}>;\ntype Name{index} = Assert<Equal<OriginalName{index}, Partial<__vize_dom_name<{map}, \"{tag}\">>>>;\n"
        );
    }
    source.push_str("export type Proofs = [");
    for index in 0..cases.len() {
        append!(source, "Case{index}, Public{index}, Name{index},");
    }
    source.push_str("];\n");
    let root = create_project_case(
        "dom-property-type-equivalence",
        &[
            (
                "tsconfig.json",
                r#"{"compilerOptions":{"strict":true,"noEmit":true,"skipLibCheck":true,"noUnusedLocals":true,"noUnusedParameters":true,"target":"ES2022","module":"ESNext","moduleResolution":"Bundler","lib":["ES2022","DOM","DOM.Iterable"]},"include":["src/**/*.ts","src/**/*.vue"]}"#,
            ),
            ("src/probe.ts", &source),
            (
                "src/Collision.vue",
                r#"<script setup lang="ts">
type $DomElementProp = never;
const proof = null as unknown as $DomElementProp; void proof;
</script><template><video :srcObject.prop="null" /></template>"#,
            ),
            (
                "src/Generic.vue",
                r#"<script setup lang="ts" generic="$DomElementProp">
const proof = null as unknown as $DomElementProp; void proof;
</script><template><video :srcObject.prop="null" /></template>"#,
            ),
            (
                "src/NameCollision.vue",
                r#"<script setup lang="ts">
type __vize_dom_name = never;
const proof = null as unknown as __vize_dom_name; void proof;
</script><template><video :srcObject.prop="null" /></template>"#,
            ),
            (
                "src/NameGeneric.vue",
                r#"<script setup lang="ts" generic="__vize_dom_name">
const proof = null as unknown as __vize_dom_name; void proof;
</script><template><video :srcObject.prop="null" /></template>"#,
            ),
            (
                "src/control.ts",
                "const planted: number = \"wrong\"; void planted; export {};\n",
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    assert_eq!(
        diagnostics,
        vec![(
            "src/control.ts".into(),
            Some(2322),
            "1:7:error Type 'string' is not assignable to type 'number'.".into()
        )]
    );
}
