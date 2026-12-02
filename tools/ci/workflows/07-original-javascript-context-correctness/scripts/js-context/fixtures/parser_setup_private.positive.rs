use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::{OriginalJavaScriptSetup, OriginalJavaScriptSetupError}};
pub fn borrow<'p, 'a>(owner: &'p NativeSfcObservation<'a>) -> Result<OriginalJavaScriptSetup<'p, 'a>, OriginalJavaScriptSetupError> {
    OriginalJavaScriptSetup::from_observation(owner)
}
