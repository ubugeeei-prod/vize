//! Untimed whole public assembly packets and isolated markup observations.
//! Overlay unchanged as a Canon example on the old and proposed source.

use std::io;

use serde_json::{Value, json};
use vize_atelier_core::{ParserOptions, parser::parse_with_options};
use vize_canon::ImportSourceMap;
use vize_canon::projection::{
    AssembledDiagnostic, AssembledOrigin, AssemblyPolicy, AuthoredSource, FinishedDiagnostic,
    ProjectedDocument, assemble_diagnostics,
};
use vize_carton::{Allocator, cstr};
use vize_l1::markup::{SurfaceChild, SurfaceTree};
use vize_relief::{ExpressionNode, TemplateChildNode};

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn number(value: &Value, name: &str) -> io::Result<usize> {
    value[name]
        .as_u64()
        .and_then(|n| usize::try_from(n).ok())
        .ok_or_else(|| invalid(name))
}

fn packet(diagnostic: AssembledDiagnostic<Value>) -> Value {
    let origin = match diagnostic.origin {
        AssembledOrigin::Checker(payload) => json!({"kind":"Checker", "payload":payload}),
        AssembledOrigin::MissingVueImport(payload) => {
            json!({"kind":"MissingVueImport", "payload":payload})
        }
        AssembledOrigin::UnusedExpectation => json!({"kind":"UnusedExpectation"}),
        AssembledOrigin::GeneratedGiveUp(payload) => {
            json!({"kind":"GeneratedGiveUp", "payload":payload})
        }
    };
    json!({
        "start":diagnostic.start,
        "end":diagnostic.end,
        "code":diagnostic.code,
        "severity":diagnostic.severity,
        "message":diagnostic.message,
        "origin":origin,
    })
}

fn raw_surface_spans(tree: &SurfaceTree<'_>) -> Vec<Value> {
    let mut nodes: Vec<_> = tree.children.iter().collect();
    let mut spans = Vec::new();
    while let Some(node) = nodes.pop() {
        match node {
            SurfaceChild::Element(element) => nodes.extend(element.children.iter()),
            SurfaceChild::Interpolation(interpolation) => {
                let raw = interpolation.content.text;
                let trimmed = raw.trim();
                let start = trimmed.as_ptr() as usize - tree.source.as_ptr() as usize;
                spans.push(json!({
                    "start":start,
                    "end":start+trimmed.len(),
                    "rawTrimmed":trimmed,
                }));
            }
            _ => {}
        }
    }
    spans.sort_by_key(|span| span["start"].as_u64().unwrap());
    spans
}

fn markup_observations(source: &str) -> Value {
    let old_arena = Allocator::new();
    let (old, old_errors) = parse_with_options(&old_arena, source, ParserOptions::default());
    let mut nodes: Vec<_> = old.children.iter().collect();
    let mut original_exact_interpolations = Vec::new();
    while let Some(node) = nodes.pop() {
        match node {
            TemplateChildNode::Element(element) => nodes.extend(element.children.iter()),
            TemplateChildNode::Interpolation(interpolation) => {
                if let ExpressionNode::Simple(expression) = &interpolation.content {
                    let start = expression.loc.span.start as usize;
                    let end = expression.loc.span.end as usize;
                    if source.get(start..end) == Some(expression.content) {
                        original_exact_interpolations.push(json!({
                            "start":start,"end":end,"rawTrimmed":expression.content,
                        }));
                    }
                }
            }
            _ => {}
        }
    }
    original_exact_interpolations.sort_by_key(|span| span["start"].as_u64().unwrap());

    let diagnostics_arena = Allocator::new();
    let (diagnostics_tree, _, diagnostics) =
        vize_l1::markup::parse_with_authored_diagnostics(&diagnostics_arena, source);
    let component_arena = Allocator::new();
    let component = vize_l1::markup::parse_component(&component_arena, source).unwrap();

    json!({
        "scope":"isolated supplied templateBody; no SFC selection or native completion authority",
        "legacy":{
            "fullErrors":cstr!("{old_errors:?}"),
            "refusesWholeTemplate":!old_errors.is_empty(),
            "originalExactInterpolationSpans":original_exact_interpolations,
        },
        "l1AuthoredDiagnostics":{
            "fullErrors":cstr!("{diagnostics:?}"),
            "hasReportedErrors":!diagnostics.is_empty(),
            "rawInterpolationSpans":raw_surface_spans(&diagnostics_tree),
        },
        "l1Component":{
            "fullErrors":cstr!("{:?}",component.errors),
            "unsupportedHeads":cstr!("{:?}",component.unsupported),
            "hasReportedErrors":!component.errors.is_empty(),
            "rawInterpolationSpans":raw_surface_spans(&component.tree),
        },
    })
}

fn main() -> io::Result<()> {
    let input_path = std::env::args()
        .nth(1)
        .ok_or_else(|| invalid("expected one frozen input JSON path"))?;
    let bytes = std::fs::read(input_path)?;
    let input: Value =
        serde_json::from_slice(&bytes).map_err(|error| invalid(&cstr!("{error}")))?;
    if input["schema"] != "vize.canon.template-directive-public-inputs" || input["version"] != 1 {
        return Err(invalid("unexpected fixture schema"));
    }
    let mut rows = Vec::new();
    for case in input["cases"].as_array().ok_or_else(|| invalid("cases"))? {
        let source = case["source"].as_str().ok_or_else(|| invalid("source"))?;
        let template = case["templateBody"]
            .as_str()
            .ok_or_else(|| invalid("templateBody"))?;
        let mut finished = Vec::new();
        for item in case["finished"]
            .as_array()
            .ok_or_else(|| invalid("finished"))?
        {
            let start = number(item, "start")?;
            let end = number(item, "end")?;
            if source.get(start..end).is_none() {
                return Err(invalid("diagnostic range is not an authored UTF-8 slice"));
            }
            finished.push(FinishedDiagnostic {
                document: 0,
                start,
                end,
                code: Some(u32::try_from(number(item, "code")?).map_err(|_| invalid("code"))?),
                severity: Some(
                    u8::try_from(number(item, "severity")?).map_err(|_| invalid("severity"))?,
                ),
                message: item["message"]
                    .as_str()
                    .ok_or_else(|| invalid("message"))?
                    .into(),
                payload: item["payload"].clone(),
            });
        }
        let map = ImportSourceMap::empty();
        let documents = [ProjectedDocument {
            generated: source,
            import_map: &map,
            mapping: None,
            tsx: false,
        }];
        let result = assemble_diagnostics(
            &AuthoredSource::vue(source),
            &documents,
            finished,
            AssemblyPolicy {
                report_unused: case["reportUnused"]
                    .as_bool()
                    .ok_or_else(|| invalid("reportUnused"))?,
            },
        );
        rows.push(json!({
            "id":case["id"],
            "originalInput":case,
            "publicDiagnosticPacket":result.into_iter().map(packet).collect::<Vec<_>>(),
            "markupObservations":markup_observations(template),
        }));
    }
    let output = json!({
        "schema":"vize.canon.template-directive-public-packets",
        "version":1,
        "scope":input["scope"],
        "rows":rows,
    });
    serde_json::to_writer(std::io::stdout(), &output).map_err(io::Error::other)
}
