use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::AdmittedJavaScriptContext};
fn escape<'a>(owner: NativeSfcObservation<'a>) -> AdmittedJavaScriptContext<'a, 'a> {
    AdmittedJavaScriptContext::from_observation(&owner).unwrap()
}
