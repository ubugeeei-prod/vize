use vize_croquis::{Analyzer, AnalyzerOptions};

use crate::virtual_ts::generate_virtual_ts;

// Exact complete frames extracted from hosted de702/e414 Typechecker141236260560.
const RESOLVER_FRAME: &str = r#"const __vize_resolved_Child_props_0 = (undefined as unknown as $ResolvedContextProps)((undefined as unknown as <__R, __I>(resolved: __R, instance: __I) => "__vizeResolveProps" extends keyof typeof Child ? __R : "__vizeRawProps" extends keyof typeof Child ? __R : "__vizeCheck" extends keyof typeof Child ? __R : [([$IsLibraryGenericExport<typeof Child>] extends [true] ? false : [$IsLibraryGenericExport<typeof Child>] extends [false] ? [typeof Child] extends [never] ? false : $IsAny<typeof Child> extends true ? false : [typeof Child, typeof Child] extends [infer __Whole, infer __Member] ? [__Member extends unknown ? [__Whole] extends [__Member] ? false : true : never] extends [false] ? [typeof Child] extends [{ readonly __vizeComponentMarker: true }] ? false : [typeof Child] extends [new (...args: any[]) => any] ? true : false : false : false : false)] extends [true] ? $IsAny<__I> extends true ? __R : [__I] extends [never] ? __R : __I extends { $props: infer __P } ? $IsAny<__P> extends true ? __R : unknown extends __P ? __R : __P : __R : __R)((undefined as unknown as $PropsResolver<typeof Child>)({"#;
const SELECTOR_FRAME: &str = r#"const __vize_selected_Child_props_0 = (undefined as unknown as ("__vizeResolveProps" extends keyof typeof Child ? $PropsSelector<typeof __vize_resolved_Child_props_0> : "__vizeRawProps" extends keyof typeof Child ? $PropsSelector<typeof __vize_resolved_Child_props_0> : "__vizeCheck" extends keyof typeof Child ? $PropsSelector<typeof __vize_resolved_Child_props_0> : [([$IsLibraryGenericExport<typeof Child>] extends [true] ? false : [$IsLibraryGenericExport<typeof Child>] extends [false] ? [typeof Child] extends [never] ? false : $IsAny<typeof Child> extends true ? false : [typeof Child, typeof Child] extends [infer __Whole, infer __Member] ? [__Member extends unknown ? [__Whole] extends [__Member] ? false : true : never] extends [false] ? [typeof Child] extends [{ readonly __vizeComponentMarker: true }] ? false : [typeof Child] extends [new (...args: any[]) => any] ? true : false : false : false : false)] extends [true] ? [typeof __vize_resolved_Child_props_0] extends [infer __R] ? $IsAny<__R> extends true ? $PropsSelector<typeof __vize_resolved_Child_props_0> : [__R] extends [never] ? $PropsSelector<typeof __vize_resolved_Child_props_0> : unknown extends __R ? $PropsSelector<typeof __vize_resolved_Child_props_0> : [__R] extends [object] ? [keyof __R] extends [never] ? $PropsSelector<typeof __vize_resolved_Child_props_0> : <__A>(props: __A & { [__K in keyof __R]?: __R[__K] }) => __A : $PropsSelector<typeof __vize_resolved_Child_props_0> : $PropsSelector<typeof __vize_resolved_Child_props_0> : $PropsSelector<typeof __vize_resolved_Child_props_0>))({"#;

#[test]
fn callback_resolution_keeps_inference_and_branch_selection_separate() {
    let script = r#"import Child from "./Child.vue"
"#;
    let callback = "(item) => item.id";
    let template = r#"<Child kind="text" :items="[{ id: 1 }]" :pick="(item) => item.id" />"#;

    let allocator = vize_l0::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();

    let output = generate_virtual_ts(&summary, Some(script), Some(&root), 0);
    assert_eq!(
        output.code.matches(RESOLVER_FRAME).count(),
        1,
        "inference resolver must keep the authored callback:\n{}",
        output.code
    );
    assert_eq!(
        output.code.matches(SELECTOR_FRAME).count(),
        1,
        "selector must be constrained by the inferred props union:\n{}",
        output.code
    );
    assert_eq!(
        output
            .code
            .matches("$ResolvedProp<typeof __vize_resolved_Child_props_0, typeof __vize_selected_Child_props_0, 'pick'")
            .count(),
        1,
        "mapped owner must use both inference and selected-branch types:\n{}",
        output.code
    );
    let copies: Vec<_> = output
        .code
        .lines()
        .map(str::trim)
        .filter(|line| line.contains(callback))
        .collect();
    assert_eq!(
        copies,
        [
            "\"pick\": (item) => item.id,",
            "\"pick\": (item) => item.id,",
            "const __vize_prop_check_0_pick: $ResolvedProp<typeof __vize_resolved_Child_props_0, typeof __vize_selected_Child_props_0, 'pick', __Child_0_prop_pick> = (item) => item.id;"
        ],
        "original resolver, exact private constructor, sole contextual owner"
    );
    let constructor = "// @ts-ignore Inference-only constructor argument; canonical props own diagnostics.\n  new (undefined as unknown as typeof Child)({\n    \"kind\": \"text\",\n    \"items\": [{ id: 1 }],\n    \"pick\": (item) => item.id,\n  })));";
    assert_eq!(output.code.matches(constructor).count(), 1);
    let private = output.code.find(constructor).unwrap() + constructor.find(callback).unwrap();
    assert!(
        output
            .mapping
            .spans()
            .iter()
            .all(|row| row.gen_range.end <= private
                || private + callback.len() <= row.gen_range.start),
        "the new constructor argument owns no authored mapping"
    );
    assert_eq!(
        output
            .code
            .matches(
                "// @ts-ignore Inference-only callback prop; mapped prop owner checks diagnostics.\n    \"pick\": (item) => item.id,"
            )
            .count(),
        1,
        "inference-only callback line must not own duplicate diagnostics:\n{}",
        output.code
    );
    assert_eq!(
        output.code.matches(r#""pick": undefined as any"#).count(),
        1,
        "the selector must erase the callback"
    );
    assert_eq!(
        output.code.matches(r#""pick": undefined as never"#).count(),
        1,
        "the whole-props checker must not diagnose the erased callback"
    );
    assert_eq!(
        output
            .code
            .matches("type $MissingProp = { readonly __vizeMissingProp: unique symbol };")
            .count(),
        1,
        "present `never` must remain distinguishable from a missing key:\n{}",
        output.code
    );
    assert_eq!(
        output
            .code
            .matches("K extends keyof R ? { value: R[K] } : $MissingProp")
            .count(),
        1,
        "present `never` must remain distinguishable from a missing key:\n{}",
        output.code
    );

    let callback_start = template.find(callback).expect("callback present");
    let callback_range = callback_start..callback_start + callback.len();
    assert_eq!(
        output
            .mapping
            .spans()
            .iter()
            .flat_map(|mapping| &mapping.sub_spans)
            .filter(|span| span.src_range == callback_range)
            .count(),
        1,
        "the mapped per-prop owner must remain the sole diagnostic owner"
    );
}

#[test]
fn multiline_callback_starts_on_the_ignored_property_line() {
    let script = "import Guard from './Guard.vue'\n";
    let template = r#"<Guard
  :check="
    (params) =>
      !!params.id
  "
/>"#;

    let allocator = vize_l0::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();

    let output = generate_virtual_ts(&summary, Some(script), Some(&root), 0);
    assert_eq!(
        output
            .code
            .matches(
                "// @ts-ignore Inference-only callback prop; mapped prop owner checks diagnostics.\n    \"check\": (params) =>"
            )
            .count(),
        1,
        "the ignored line must contain the callback parameter token:\n{}",
        output.code
    );
}

#[test]
fn callback_parameter_after_a_broken_parenthesis_stays_on_the_ignored_line() {
    let script = "import Guard from './Guard.vue'\n";
    let template = "<Guard\n  :check=\"(\n  params\n) => !!params.id\"\n/>";

    let allocator = vize_l0::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();

    let output = generate_virtual_ts(&summary, Some(script), Some(&root), 0);
    let ignored = output
        .code
        .lines()
        .find(|line| line.contains("\"check\":"))
        .unwrap_or("");
    assert_eq!(
        ignored, "    \"check\": (   params ) => !!params.id,",
        "the ignored property line must keep the parameter:\n{ignored}\n{}",
        output.code
    );
}
