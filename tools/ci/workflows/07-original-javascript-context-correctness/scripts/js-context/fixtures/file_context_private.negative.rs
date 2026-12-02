use vize_l1_to_l2::{native_file::{NativeSfc, NativeScriptObservation}, original_script_context::AdmittedJavaScriptContext};
use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
fn forge<'p, 'a>(native: NativeSfc<'p, 'a>, selected: &'p NativeScriptObservation<'a>,
    declarations: AdmittedScriptDeclarations<'p, 'a>, unit: &'p vize_l2::file::ScriptUnit)
    -> AdmittedJavaScriptContext<'p, 'a> {
    AdmittedJavaScriptContext { native, selected, declarations, unit }
}
