//! Lossless public product fields; called after every measured window.
use serde_json::{Value, json};
use vize_incremental::template::TemplateReport;
use vize_l0::pass::observer::{RecordedRemark, RemarkArgValue};
use vize_l0::{
    Span,
    diag::{Diagnostic, PartKind, Witness, WitnessKey},
};
use vize_l2::{analysis::template_complexity::ComplexityAnalysis, provenance::ProvenanceRecord};
use vize_patina::LintDiagnostic;

pub fn span(value: Span) -> Value {
    json!({"start": value.start, "end": value.end})
}
fn key(value: &WitnessKey) -> Value {
    match value {
        WitnessKey::Artifact => json!({"kind":"artifact"}),
        WitnessKey::Node(id) => json!({"kind":"node", "id":id.index()}),
        WitnessKey::Index(index) => json!({"kind":"index", "index":index}),
        WitnessKey::Name(name) => json!({"kind":"name", "name":name.as_str()}),
    }
}
pub fn diagnostic(value: &Diagnostic) -> Value {
    let witness = match value.witness() {
        None => Value::Null,
        Some(Witness::Proven(chain)) => {
            json!({"kind":"proven", "links":chain.links().iter().map(|link| json!({"group":link.group.index(),"span":span(link.span),"key":key(&link.key)})).collect::<Vec<_>>()})
        }
        Some(Witness::LegacyExempt(exemption)) => {
            json!({"kind":"legacy-exempt","producer":exemption.producer(),"code":exemption.code()})
        }
    };
    json!({"severity":value.severity().as_str(),"stage":value.stage.as_str(),"span":span(value.span),"message":value.message.as_str(),"parts":value.parts.iter().map(|part| json!({"kind":match part.kind {PartKind::Primary=>"primary",PartKind::Secondary=>"secondary",PartKind::Help=>"help",PartKind::Suggestion=>"suggestion"},"span":span(part.span),"message":part.message.as_str()})).collect::<Vec<_>>(),"witness":witness})
}
pub fn diagnostics(values: &[Diagnostic]) -> Value {
    Value::Array(values.iter().map(diagnostic).collect())
}
pub fn complexity(value: &ComplexityAnalysis) -> Value {
    json!({"cyclomatic":value.cyclomatic,"cognitive":value.cognitive,"unknown":value.unknown,"max_nesting":value.max_nesting,"contributions":value.contributions.iter().map(|row| json!({"op":row.op.map(|id|id.index()),"kind":row.kind.as_str(),"span":span(row.span),"nesting":row.nesting,"cyclomatic":row.cyclomatic,"cognitive":row.cognitive})).collect::<Vec<_>>()})
}
pub fn report(value: &TemplateReport) -> Value {
    json!({"opening":span(value.opening),"content":span(value.content),"complexity":complexity(&value.complexity),"diagnostics":diagnostics(&value.diagnostics)})
}
pub fn provenance(values: &[ProvenanceRecord]) -> Value {
    Value::Array(values.iter().map(|row|json!({"rule":row.rule.as_str(),"node":row.node.map(|id|id.index()),"before":row.before.as_str(),"after":row.after.as_str(),"span":span(row.span)})).collect())
}
pub fn remarks(values: &[RecordedRemark]) -> Value {
    Value::Array(values.iter().map(|row|json!({"stage":row.stage.as_str(),"pass":row.pass.as_str(),"kind":row.kind.as_str(),"name":row.name.as_str(),"span":span(row.span),"args":row.args.iter().map(|arg|json!({"key":arg.key.as_str(),"value":match &arg.value {RemarkArgValue::Str(value)=>json!({"kind":"str","value":value.as_str()}),RemarkArgValue::Int(value)=>json!({"kind":"int","value":value}),RemarkArgValue::Bool(value)=>json!({"kind":"bool","value":value})}})).collect::<Vec<_>>()})).collect())
}
pub fn lint(value: &LintDiagnostic) -> Value {
    json!({"rule_name":value.rule_name,"severity":match value.severity {vize_patina::Severity::Error=>"error",vize_patina::Severity::Warning=>"warning"},"message":value.message.as_str(),"start":value.start,"end":value.end,"help":value.help.as_deref(),"labels":value.labels.iter().map(|label|json!({"message":label.message.as_str(),"start":label.start,"end":label.end})).collect::<Vec<_>>(),"fix":value.fix.as_ref().map(|fix|json!({"message":fix.message.as_str(),"edits":fix.edits.iter().map(|edit|json!({"start":edit.start,"end":edit.end,"new_text":edit.new_text.as_str()})).collect::<Vec<_>>()}))})
}
pub fn lints(values: &[LintDiagnostic]) -> Value {
    Value::Array(values.iter().map(lint).collect())
}
