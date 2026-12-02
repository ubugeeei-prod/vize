#![cfg(feature = "original-preprocessor-products")]
#![expect(
    clippy::unwrap_used,
    reason = "fixed input observer; external driver checks every complete result"
)]

use serde::Deserialize;
use serde_json::{Value, json};
use vize_atelier_sfc::{
    NativeSfcCompileOptions,
    preprocessor::{LiteralStyleRefusal, PreprocessorProducts},
};
use vize_l0::{Allocator, Span};
use vize_l1::container::vue::Vue;
use vize_l4::{module::ScopeId, write::EmitDocument};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    id: String,
    language: String,
    source: String,
}

fn range(span: Span) -> [u32; 2] {
    [span.start, span.end]
}

fn issue(issue: LiteralStyleRefusal) -> Value {
    let (code, span) = match issue {
        LiteralStyleRefusal::Language => ("language", None),
        LiteralStyleRefusal::IncompleteStructure => ("incomplete-structure", None),
        LiteralStyleRefusal::Comment(span) => ("comment", Some(span)),
        LiteralStyleRefusal::Selector(span) => ("selector", Some(span)),
        LiteralStyleRefusal::Statement(span) => ("statement", Some(span)),
        LiteralStyleRefusal::Indentation(span) => ("indentation", Some(span)),
        LiteralStyleRefusal::Value(span) => ("value", Some(span)),
        LiteralStyleRefusal::DeclarationAfterNestedRule(span) => {
            ("declaration-after-nested-rule", Some(span))
        }
        LiteralStyleRefusal::Expansion(span) => ("expansion", Some(span)),
    };
    json!({"code": code, "span": span.map(range)})
}

fn snapshot(document: EmitDocument, source: &str, mapped: bool) -> Value {
    let links: Vec<_> = document
        .links()
        .iter()
        .map(|link| {
            json!({
                "generated": range(link.generated), "authored": range(link.authored),
                "name": link.name, "segment": link.segment,
            })
        })
        .collect();
    json!({
        "code": document.as_str(), "links": links,
        "sourceMap": mapped.then(|| document.source_map("Original.vue", source)),
    })
}

fn output(products: &PreprocessorProducts<'_>, source: &str) -> Value {
    let program = match products.program() {
        Ok(program) => program,
        Err(error) => return json!({"kind":"refusal", "issue":issue(error)}),
    };
    let rules: Vec<_> = program
        .runs()
        .iter()
        .map(|rule| {
            let declarations: Vec<_> = rule
                .declarations
                .iter()
                .map(|property| {
                    json!({
                        "name":property.name, "value":property.value,
                        "nameSpan":range(property.name_span), "valueSpan":range(property.value_span),
                    })
                })
                .collect();
            json!({
                "selector":rule.selector, "selectorSpan":range(rule.selector_span),
                "group":rule.group, "declarations":declarations,
            })
        })
        .collect();
    let classes = products.classes().map(|classes| {
        json!({
            "names":classes.names().iter().map(|name| name.as_str()).collect::<Vec<_>>(),
            "complete":classes.is_complete(),
        })
    });
    let scope = ScopeId::new("data-v-literal").unwrap();
    json!({
        "kind":"output", "block":products.block().source(), "rules":rules, "classes":classes,
        "plain":snapshot(products.document(None, false, false).unwrap(), source, false),
        "mapped":snapshot(products.document(None, false, true).unwrap(), source, true),
        "scoped":snapshot(products.document(Some(scope), false, false).unwrap(), source, false),
        "scopedMapped":snapshot(products.document(Some(scope), false, true).unwrap(), source, true),
        "trimmed":snapshot(products.document(Some(scope), true, false).unwrap(), source, false),
        "trimmedMapped":snapshot(products.document(Some(scope), true, true).unwrap(), source, true),
        "diagnostics":[], "fallbackCount":0,
    })
}

#[test]
fn capture_original_contracts() {
    let inputs: Vec<Input> =
        serde_json::from_str(include_str!("preprocessor_products/reference/inputs.json")).unwrap();
    assert_eq!(inputs.len(), 46);
    let rows: Vec<_> = inputs
        .iter()
        .map(|input| {
            let allocator = Allocator::default();
            let descriptor = Vue.observe_descriptor(
                &allocator,
                &input.source,
                NativeSfcCompileOptions::default().descriptor,
            );
            let view = descriptor.admitted_styles().unwrap();
            let mut styles = view.styles();
            let style = styles.next().unwrap();
            assert!(styles.next().is_none());
            let result = match PreprocessorProducts::from_style(style) {
                Ok(products) => output(&products, &input.source),
                Err(error) => json!({"kind":"refusal", "issue":issue(error)}),
            };
            json!({"id":input.id, "language":input.language, "source":input.source, "result":result})
        })
        .collect();
    let capture = json!({"schema":"vize-literal-style-capture-v1", "rows":rows});
    if let Some(path) = std::env::var_os("VIZE_LITERAL_STYLE_CAPTURE") {
        std::fs::write(path, serde_json::to_vec_pretty(&capture).unwrap()).unwrap();
    }
}
