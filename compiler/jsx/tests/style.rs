//! `<style scoped>` JSX/TSX blocks (#1495).
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    clippy::string_slice,
    clippy::unwrap_used,
    reason = "tests assert by panicking; insta and fixtures use format!; fixtures use std strings"
)]

use std::fmt::Write as _;
use vize_compiler_jsx::{
    JsxLang, VaporCompileOptions, VdomCompileOptions, compile_to_vapor, compile_to_vdom,
    lower_source,
};
use vize_shared_lib::Allocator;

const SCOPED: &str = r#"
const Comp = () => (
  <>
    <div class="box">hi</div>
    <style scoped>{`
      .box {
        color: red;
      }
    `}</style>
  </>
);
"#;

const PLAIN: &str = r#"
const Comp = () => (
  <>
    <div class="box">hi</div>
  </>
);
"#;

fn vdom(src: &str, lang: JsxLang) -> vize_compiler_jsx::VdomComponent {
    let bump = Allocator::new();
    let out = compile_to_vdom(&bump, src, lang, VdomCompileOptions::default());
    assert!(!out.has_errors(), "diagnostics: {:?}", out.diagnostics);
    assert_eq!(out.components.len(), 1, "expected one component");
    out.components.into_iter().next().unwrap()
}

fn vapor(src: &str) -> vize_compiler_jsx::VaporComponent {
    let bump = Allocator::new();
    let out = compile_to_vapor(&bump, src, JsxLang::Jsx, VaporCompileOptions::default());
    assert!(!out.has_errors(), "diagnostics: {:?}", out.diagnostics);
    assert_eq!(out.components.len(), 1, "expected one component");
    out.components.into_iter().next().unwrap()
}

fn vdom_snapshot(component: &vize_compiler_jsx::VdomComponent) -> std::string::String {
    let mut snapshot = std::string::String::new();
    writeln!(snapshot, "## code").unwrap();
    snapshot.push_str(component.code.as_str());
    writeln!(snapshot, "\n## scoped_style").unwrap();
    match &component.scoped_style {
        Some(style) => {
            writeln!(snapshot, "scope_id: {}", style.scope_id).unwrap();
            writeln!(snapshot, "css:").unwrap();
            snapshot.push_str(style.css.as_str());
        }
        None => snapshot.push_str("none"),
    }
    snapshot
}

fn vapor_snapshot(component: &vize_compiler_jsx::VaporComponent) -> std::string::String {
    let mut snapshot = std::string::String::new();
    writeln!(snapshot, "## code").unwrap();
    snapshot.push_str(component.code.as_str());
    writeln!(snapshot, "\n## templates").unwrap();
    for template in &component.templates {
        writeln!(snapshot, "{template}").unwrap();
    }
    writeln!(snapshot, "## scoped_style").unwrap();
    match &component.scoped_style {
        Some(style) => {
            writeln!(snapshot, "scope_id: {}", style.scope_id).unwrap();
            writeln!(snapshot, "css:").unwrap();
            snapshot.push_str(style.css.as_str());
        }
        None => snapshot.push_str("none"),
    }
    snapshot
}

#[test]
fn vdom_scoped_style_snapshot() {
    let component = vdom(SCOPED, JsxLang::Jsx);

    insta::assert_snapshot!(vdom_snapshot(&component));
}

#[test]
fn vapor_scoped_style_snapshot() {
    let component = vapor(SCOPED);

    insta::assert_snapshot!(vapor_snapshot(&component));
}

#[test]
fn vdom_without_scoped_style_snapshot() {
    let component = vdom(PLAIN, JsxLang::Jsx);

    assert!(component.scoped_style.is_none());
    insta::assert_snapshot!(vdom_snapshot(&component));
}

#[test]
fn vapor_without_scoped_style_snapshot() {
    let component = vapor(PLAIN);

    assert!(component.scoped_style.is_none());
    insta::assert_snapshot!(vapor_snapshot(&component));
}

#[test]
fn vdom_and_vapor_agree_on_scope_id() {
    let d = vdom(SCOPED, JsxLang::Jsx);
    let v = vapor(SCOPED);

    assert_eq!(
        d.scoped_style.unwrap().scope_id,
        v.scoped_style.unwrap().scope_id
    );
}

#[test]
fn scoped_style_interpolations_are_recovered_with_source_spans() {
    let bump = Allocator::new();
    let src = r#"const Comp = (props: { color: string }) => (
  <>
    <div class="box"/>
    <style scoped>{`.box { color: ${props.color}; border: ${props.color}; }`}</style>
  </>
);
"#;
    let out = lower_source(&bump, bump.as_oxc(), src, JsxLang::Tsx);
    assert!(!out.has_errors(), "diagnostics: {:?}", out.diagnostics);
    let root = &out.roots[0];

    let exprs: Vec<_> = root
        .scoped_style_exprs
        .iter()
        .map(|expr| {
            (
                expr.content.as_str(),
                &src[expr.start as usize..expr.end as usize],
            )
        })
        .collect();
    assert_eq!(
        exprs,
        vec![
            ("props.color", "props.color"),
            ("props.color", "props.color")
        ]
    );
    insta::assert_snapshot!(root.scoped_css.as_deref().expect("scoped css"));
}

#[test]
fn static_scoped_style_has_no_interpolations() {
    let bump = Allocator::new();
    let out = lower_source(&bump, bump.as_oxc(), SCOPED, JsxLang::Jsx);

    assert!(!out.has_errors(), "diagnostics: {:?}", out.diagnostics);
    assert!(out.roots[0].scoped_style_exprs.is_empty());
}

#[test]
fn non_scoped_style_element_still_renders() {
    let src = r#"const C = () => <div><style>{`.x{}`}</style></div>;"#;
    let component = vdom(src, JsxLang::Jsx);

    assert!(component.scoped_style.is_none());
    insta::assert_snapshot!(
        "non_scoped_style_element_still_renders_vdom_child_values_6890",
        component.code.as_str()
    );
}

#[test]
fn tsx_components_support_scoped_styles() {
    let src = r#"
const Comp = (): any => (
  <>
    <div class="box">hi</div>
    <style scoped>{`
      .box {
        color: red;
      }
    `}</style>
  </>
);
"#;
    let component = vdom(src, JsxLang::Tsx);

    insta::assert_snapshot!(vdom_snapshot(&component));
}
