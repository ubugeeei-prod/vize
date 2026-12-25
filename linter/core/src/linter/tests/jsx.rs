//! End-to-end tests for linting `.jsx`/`.tsx` through [`Linter::lint_jsx`].
//!
//! [`Linter::lint_jsx`] runs two layers:
//!
//! 1. the **shared L2 pass** — rules with a
//!    [`MarkupRule`](vize_linter_rule::markup::MarkupRule) projection run over the same
//!    semantic view as the other lint products; and
//! 2. a **lowering fallback** — rules without a markup entry point run over the
//!    relief AST produced by `vize_compiler_jsx::lower_source`.
//!
//! The first group of tests targets the IR pass (the `#1499` common path); the
//! `fallback_*` tests keep a template-visitor-only test rule firing over the
//! lowering path; and `no_jsx_equivalent_*` documents that a directive with no
//! JSX analogue is silently skipped.

use crate::linter::{LintResult, Linter};
use crate::registry::RuleRegistry;
use crate::rules::a11y::{
    ImgAlt, NoAccessKey, NoAutofocus, NoDistractingElements, TabindexNoPositive,
};
use crate::rules::html::DeprecatedElement;
use crate::rules::vue::{A11yImgAlt, NoVHtml, RequireVForKey};
use vize_compiler_jsx::JsxLang;
use vize_linter_rule::rule::Rule;

fn linter_with(rule: Box<dyn Rule>) -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(rule);
    Linter::with_registry(registry)
}

fn diagnostic_rules(result: &LintResult) -> Vec<&str> {
    result
        .diagnostics
        .iter()
        .map(|diagnostic| diagnostic.rule_name.as_ref())
        .collect()
}

// ===========================================================================
// Zero-cost IR pass: migrated rules fire on JSX/TSX with no template AST.
// ===========================================================================

#[test]
fn ir_img_alt_jsx_without_alt_is_flagged() {
    // `a11y/img-alt` (the markup-migrated rule) runs over the OXC AST directly.
    let linter = linter_with(Box::new(ImgAlt));
    let result = linter.lint_jsx(
        r#"const A = () => <img src="/x.jpg"/>;"#,
        "test.jsx",
        JsxLang::Jsx,
    );

    assert_eq!(
        result.warning_count, 1,
        "<img> without alt must flag through the IR pass: {:?}",
        result.diagnostics
    );
    assert_eq!(diagnostic_rules(&result), vec!["a11y/img-alt"]);
}

#[test]
fn ir_img_alt_jsx_with_static_alt_is_clean() {
    let linter = linter_with(Box::new(ImgAlt));
    let result = linter.lint_jsx(
        r#"const A = () => <img src="/x.jpg" alt="hi"/>;"#,
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.warning_count, 0,
        "static alt must be clean: {:?}",
        result.diagnostics
    );
}

#[test]
fn ir_img_alt_jsx_with_dynamic_alt_is_clean() {
    let linter = linter_with(Box::new(ImgAlt));
    let result = linter.lint_jsx(
        r#"const A = () => <img src={photo} alt={caption}/>;"#,
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.warning_count, 0,
        "dynamic alt={{…}} must be clean: {:?}",
        result.diagnostics
    );
}

#[test]
fn ir_img_alt_tsx_is_flagged() {
    let linter = linter_with(Box::new(ImgAlt));
    let result = linter.lint_jsx(
        "const A = (p: Props): JSX.Element => <img src=\"/x.jpg\"/>;",
        "test.tsx",
        JsxLang::Tsx,
    );
    assert_eq!(
        result.warning_count, 1,
        "TSX <img> without alt must flag: {:?}",
        result.diagnostics
    );
}

#[test]
fn ir_img_alt_tsx_string_marker_is_inert() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/precise-suppression-12022/StringMarker.tsx.txt"
    ));
    let result = linter_with(Box::new(ImgAlt)).lint_jsx(source, "StringMarker.tsx", JsxLang::Tsx);

    assert_eq!(diagnostic_rules(&result), vec!["a11y/img-alt"]);
}

#[test]
fn ir_diagnostic_range_points_at_jsx_source() {
    // The reported range must address the original JSX bytes, so editor fixes
    // land on the written `<img>` and not some reconstructed offset.
    let source = r#"const A = () => <div><img src="/x.jpg"/></div>;"#;
    let linter = linter_with(Box::new(ImgAlt));
    let result = linter.lint_jsx(source, "test.jsx", JsxLang::Jsx);

    assert_eq!(result.diagnostics.len(), 1);
    let diag = &result.diagnostics[0];
    let img_start = source.find("<img").unwrap() as u32;
    assert_eq!(diag.start, img_start, "range must start at the <img> tag");
    assert_eq!(&source[diag.start as usize..diag.end as usize][..4], "<img");
}

#[test]
fn ir_no_distracting_elements_fires_on_jsx() {
    let linter = linter_with(Box::new(NoDistractingElements));
    let result = linter.lint_jsx(
        "const A = () => <marquee>hi</marquee>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.warning_count, 1,
        "<marquee> must flag: {:?}",
        result.diagnostics
    );

    let clean = linter.lint_jsx("const A = () => <div>hi</div>;", "test.jsx", JsxLang::Jsx);
    assert_eq!(
        clean.warning_count, 0,
        "<div> must be clean: {:?}",
        clean.diagnostics
    );
}

#[test]
fn ir_no_distracting_elements_skips_components() {
    // A PascalCase JSX tag is a component, never an intrinsic <marquee>.
    let linter = linter_with(Box::new(NoDistractingElements));
    let result = linter.lint_jsx(
        "const A = () => <Marquee>hi</Marquee>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.warning_count, 0,
        "component <Marquee> must be clean: {:?}",
        result.diagnostics
    );
}

#[test]
fn ir_deprecated_element_fires_on_jsx() {
    let linter = linter_with(Box::new(DeprecatedElement));
    let result = linter.lint_jsx(
        "const A = () => <center>hi</center>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.warning_count, 1,
        "<center> must flag: {:?}",
        result.diagnostics
    );
}

#[test]
fn ir_no_autofocus_fires_on_jsx() {
    let linter = linter_with(Box::new(NoAutofocus));
    // Boolean-shorthand prop.
    let shorthand = linter.lint_jsx(
        "const A = () => <input autofocus/>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        shorthand.warning_count, 1,
        "autofocus must flag: {:?}",
        shorthand.diagnostics
    );

    // JSX camelCase + expression value — still the same `autofocus` arg.
    let expr = linter.lint_jsx(
        "const A = () => <input autoFocus={true}/>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        expr.warning_count, 1,
        "autoFocus={{true}} must flag: {:?}",
        expr.diagnostics
    );

    let clean = linter.lint_jsx(
        "const A = () => <input type=\"text\"/>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        clean.warning_count, 0,
        "no autofocus must be clean: {:?}",
        clean.diagnostics
    );
}

#[test]
fn ir_no_access_key_fires_on_jsx() {
    let linter = linter_with(Box::new(NoAccessKey));
    let result = linter.lint_jsx(
        "const A = () => <div accessKey=\"h\">x</div>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.warning_count, 1,
        "accessKey must flag: {:?}",
        result.diagnostics
    );
}

#[test]
fn ir_tabindex_no_positive_fires_on_jsx() {
    let linter = linter_with(Box::new(TabindexNoPositive));
    let positive = linter.lint_jsx(
        "const A = () => <div tabIndex=\"1\">x</div>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        positive.warning_count, 1,
        "tabIndex=\"1\" must flag: {:?}",
        positive.diagnostics
    );

    let zero = linter.lint_jsx(
        "const A = () => <div tabIndex=\"0\">x</div>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        zero.warning_count, 0,
        "tabIndex=\"0\" must be clean: {:?}",
        zero.diagnostics
    );

    let negative = linter.lint_jsx(
        "const A = () => <div tabIndex=\"-1\">x</div>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        negative.warning_count, 0,
        "tabIndex=\"-1\" must be clean: {:?}",
        negative.diagnostics
    );
}

#[test]
fn ir_require_v_for_key_fires_on_jsx_map() {
    // `.map()` repeats without a `key` are the JSX shape of a keyless `v-for`.
    // The markup facade surfaces the repeated <li> and asks for a key binding.
    let linter = linter_with(Box::new(RequireVForKey));
    let missing = linter.lint_jsx(
        "const L = () => <ul>{items.map((item) => <li>{item}</li>)}</ul>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        missing.error_count, 1,
        ".map() without key must flag: {:?}",
        missing.diagnostics
    );

    let keyed = linter.lint_jsx(
        "const L = () => <ul>{items.map((item) => <li key={item.id}>{item}</li>)}</ul>;",
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        keyed.error_count, 0,
        ".map() with key must be clean: {:?}",
        keyed.diagnostics
    );
}

// ===========================================================================
// Each migrated rule fires exactly once (IR pass, no double-report via fallback).
// ===========================================================================

#[test]
fn migrated_rule_reports_once_not_per_backend() {
    // `a11y/img-alt` is markup-capable, so it must run on the IR pass only and
    // never additionally via the lowering fallback — exactly one diagnostic.
    let linter = linter_with(Box::new(ImgAlt));
    let result = linter.lint_jsx(
        r#"const A = () => <img src="/x.jpg"/>;"#,
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.diagnostics.len(),
        1,
        "a migrated rule must report once, not once per backend: {:?}",
        result.diagnostics
    );
}

// ===========================================================================
// Fallback pass: a rule with no markup entry still runs over the lowered
// relief AST.
// ===========================================================================

static LEGACY_IMG_META: vize_linter_rule::rule::RuleMeta = vize_linter_rule::rule::RuleMeta {
    name: "test/legacy-img",
    description: "Report every <img> through the template visitor only",
    category: vize_linter_rule::rule::RuleCategory::Recommended,
    fixable: false,
    default_severity: vize_linter_rule::diagnostic::Severity::Warning,
};

/// A template-visitor-only rule, so the fallback lane keeps a witness when
/// real rules move to the markup facade.
struct LegacyImg;

impl Rule for LegacyImg {
    fn meta(&self) -> &'static vize_linter_rule::rule::RuleMeta {
        &LEGACY_IMG_META
    }

    fn enter_element<'a>(
        &self,
        ctx: &mut vize_linter_rule::context::LintContext<'a>,
        element: &vize_ast::ElementNode<'a>,
    ) {
        if element.tag == "img" {
            ctx.warn("legacy img", &element.loc);
        }
    }
}

#[test]
fn fallback_rule_runs_over_the_lowered_root() {
    let linter = linter_with(Box::new(LegacyImg));
    for (filename, lang) in [("test.jsx", JsxLang::Jsx), ("test.tsx", JsxLang::Tsx)] {
        let source = r#"const A = () => <div><img src="/x.jpg"/></div>;"#;
        let result = linter.lint_jsx(source, filename, lang);
        assert_eq!(
            diagnostic_rules(&result),
            vec!["test/legacy-img"],
            "{filename}: {:?}",
            result.diagnostics
        );
        let diagnostic = &result.diagnostics[0];
        assert_eq!(
            &source[diagnostic.start as usize..diagnostic.end as usize],
            r#"<img src="/x.jpg"/>"#
        );
    }
}

// ===========================================================================
// `vue/a11y-img-alt` moved from the fallback to the markup facade.
// ===========================================================================

#[test]
fn migrated_a11y_img_alt_flags_img_without_alt() {
    let linter = linter_with(Box::new(A11yImgAlt));
    for (filename, lang) in [("test.jsx", JsxLang::Jsx), ("test.tsx", JsxLang::Tsx)] {
        let result = linter.lint_jsx(r#"const A = () => <img src="/x.jpg"/>;"#, filename, lang);
        assert_eq!(
            diagnostic_rules(&result),
            vec!["vue/a11y-img-alt"],
            "{filename}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn migrated_a11y_img_alt_accepts_static_and_bound_alt() {
    let linter = linter_with(Box::new(A11yImgAlt));
    for source in [
        r#"const A = () => <img src="/x.jpg" alt=""/>;"#,
        r#"const A = () => <img src="/x.jpg" alt={label}/>;"#,
        r#"const A = () => <Img src="/x.jpg"/>;"#,
    ] {
        let result = linter.lint_jsx(source, "test.jsx", JsxLang::Jsx);
        assert_eq!(
            result.warning_count, 0,
            "{source}: {:?}",
            result.diagnostics
        );
    }
}

// ===========================================================================
// No JSX equivalent: documented + skipped.
// ===========================================================================

#[test]
fn no_jsx_equivalent_v_html_is_skipped() {
    // `vue/no-v-html` matches the `v-html` directive, which has no JSX analogue
    // (`dangerouslySetInnerHTML` is a different prop entirely). It is not
    // migrated to the markup IR, and the lowering fallback finds no `v-html`
    // directive in JSX, so linting JSX produces no diagnostic. This is the
    // documented "rule with no JSX equivalent is skipped" behavior.
    let linter = linter_with(Box::new(NoVHtml::default()));
    let result = linter.lint_jsx(
        r#"const A = () => <div dangerouslySetInnerHTML={{ __html: x }}/>;"#,
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.error_count + result.warning_count,
        0,
        "no-v-html has no JSX equivalent and must stay silent on JSX: {:?}",
        result.diagnostics
    );
}

// ===========================================================================
// Combined: a markup rule + an unmigrated rule coexist on one lint pass.
// ===========================================================================

#[test]
fn ir_and_fallback_rules_coexist() {
    // ImgAlt (markup IR) and LegacyImg (fallback) both target <img> without
    // alt. A single `lint_jsx` call must fire both — one through each path —
    // proving the two passes compose without dropping or duplicating either.
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(ImgAlt));
    registry.register(Box::new(LegacyImg));
    let linter = Linter::with_registry(registry);

    let result = linter.lint_jsx(
        r#"const A = () => <img src="/x.jpg"/>;"#,
        "test.jsx",
        JsxLang::Jsx,
    );
    assert_eq!(
        result.warning_count, 2,
        "both the IR rule and the fallback rule must fire once each: {:?}",
        result.diagnostics
    );
    assert_eq!(
        diagnostic_rules(&result),
        vec!["a11y/img-alt", "test/legacy-img"]
    );
}
