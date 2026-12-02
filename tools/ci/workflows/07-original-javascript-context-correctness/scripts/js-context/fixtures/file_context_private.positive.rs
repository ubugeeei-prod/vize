use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::{AdmittedJavaScriptContext, NativeScriptContextError}};
pub fn borrow<'p, 'a>(owner: &'p NativeSfcObservation<'a>) -> Result<AdmittedJavaScriptContext<'p, 'a>, NativeScriptContextError> {
    AdmittedJavaScriptContext::from_observation(owner)
}
