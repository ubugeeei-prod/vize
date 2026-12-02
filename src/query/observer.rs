//! Genuine public observer replay. This is never selected in measured requests.
use serde_json::{Value, json};
use vize_l0::pass::observer::RecordedRemark;
use vize_l0::pass::{
    AnalysisEvent, FailEvent, PassDesc, PassEvent, PassObserver, Pipeline, Remark,
};
#[derive(Default)]
pub struct Work {
    pub groups: usize,
    pub events: Vec<Value>,
    pub remarks: Vec<RecordedRemark>,
}
fn desc(value: PassDesc) -> Value {
    json!({"name":value.name,"kind":value.kind.as_str(),"fusability":value.fusability.as_str(),"preserved_bits":value.preserved.to_bits().to_string()})
}
fn pipeline(value: &Pipeline) -> Value {
    json!({"stage":value.stage,"passes":value.passes.iter().map(|pass|desc(*pass)).collect::<Vec<_>>()})
}
fn event(value: &PassEvent<'_>) -> Value {
    json!({"pipeline":pipeline(value.pipeline),"pass_index":value.pass_index,"group_index":value.group_index,"group":{"start":value.group.start,"len":value.group.len,"preserved_bits":value.group.preserved.to_bits().to_string(),"is_barrier":value.group.is_barrier},"desc":desc(value.desc()),"is_group_entry":value.is_group_entry(),"is_group_exit":value.is_group_exit(),"group_members":value.group_members().iter().map(|pass|desc(*pass)).collect::<Vec<_>>()})
}
impl Work {
    pub fn wire(&self) -> Value {
        json!({"provenance":"separate genuine PassObserver replay outside measured windows","groups":self.groups,"events":self.events,"remarks":super::wire::remarks(&self.remarks)})
    }
}
impl PassObserver for Work {
    const REMARKS: bool = true;
    fn before_pipeline(&mut self, p: &Pipeline) {
        self.events
            .push(json!({"hook":"before_pipeline","pipeline":pipeline(p)}));
    }
    fn after_pipeline(&mut self, p: &Pipeline) {
        self.events
            .push(json!({"hook":"after_pipeline","pipeline":pipeline(p)}));
    }
    fn before_pass(&mut self, e: &PassEvent<'_>) {
        self.groups += usize::from(e.is_group_entry());
        self.events
            .push(json!({"hook":"before_pass","event":event(e)}));
    }
    fn after_pass(&mut self, e: &PassEvent<'_>) {
        self.events
            .push(json!({"hook":"after_pass","event":event(e)}));
    }
    fn before_analysis(&mut self, e: &AnalysisEvent<'_>) {
        self.events.push(json!({"hook":"before_analysis","pipeline":pipeline(e.pipeline),"name":e.name,"required_by":e.required_by}));
    }
    fn after_analysis(&mut self, e: &AnalysisEvent<'_>) {
        self.events.push(json!({"hook":"after_analysis","pipeline":pipeline(e.pipeline),"name":e.name,"required_by":e.required_by}));
    }
    fn on_fail(&mut self, e: &FailEvent<'_>) {
        self.events.push(json!({"hook":"on_fail","pipeline":pipeline(e.pipeline),"pass_index":e.pass_index,"reason":e.reason}));
    }
    fn on_remark(&mut self, e: &PassEvent<'_>, r: &Remark<'_>) {
        self.remarks.push(RecordedRemark::of(e, r));
    }
}
